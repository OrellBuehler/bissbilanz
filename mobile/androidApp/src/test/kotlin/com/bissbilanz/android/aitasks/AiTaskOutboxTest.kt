package com.bissbilanz.android.aitasks

import com.bissbilanz.android.outbox.OutboxAlerts
import com.bissbilanz.android.outbox.OutboxPhase
import com.bissbilanz.android.outbox.OutboxResult
import com.bissbilanz.android.outbox.TestOutbox
import com.bissbilanz.api.ApiException
import com.bissbilanz.api.generated.model.AiTask
import com.bissbilanz.api.generated.model.AiTaskCreate
import com.bissbilanz.api.generated.model.AiTaskUpdate
import com.bissbilanz.repository.AiTaskRepository
import com.bissbilanz.repository.EntryRepository
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import io.mockk.verify
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.advanceTimeBy
import java.util.TimeZone
import kotlin.test.AfterTest
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

@OptIn(ExperimentalCoroutinesApi::class)
class AiTaskOutboxTest {
    private val dispatcher = UnconfinedTestDispatcher()
    private val kit = TestOutbox(dispatcher)
    private val tasks = MutableStateFlow<List<AiTask>>(emptyList())
    private val repo: AiTaskRepository = mockk(relaxed = true) { every { this@mockk.tasks } returns this@AiTaskOutboxTest.tasks }
    private val entryRepo: EntryRepository = mockk(relaxed = true)
    private val replyAlerts: AiTaskReplyAlerts = mockk(relaxed = true)
    private val alerts: OutboxAlerts = mockk(relaxed = true)
    private val outbox = AiTaskOutbox(kit.outbox, repo, entryRepo, replyAlerts, alerts, kit.errorReporter, kit.scope, kit::now)
    private val created = mutableListOf<Pair<AiTaskCreate, String>>()
    private val zone = TimeZone.getDefault()

    @BeforeTest
    fun setup() {
        TimeZone.setDefault(TimeZone.getTimeZone("UTC"))
        coEvery { repo.create(any(), any()) } answers {
            created += firstArg<AiTaskCreate>() to secondArg<String>()
            replyTask
        }
        coEvery { repo.uploadPhotos(any()) } answers { firstArg<List<Pair<String, ByteArray>>>().map { "/uploads/${it.first}" } }
        kit.outbox.start()
    }

    @AfterTest
    fun tearDown() {
        kit.close()
        TimeZone.setDefault(zone)
    }

    private fun sendMeal(
        date: String = "2026-11-19",
        eatenAt: String? = null,
    ) = outbox.sendMeal(date, "Soup", "Lunch", eatenAt, listOf(byteArrayOf(1), byteArrayOf(2)))

    @Test
    fun aMealGoesOutWithItsPhotosAndSaysSo() =
        kit.test {
            assertTrue(sendMeal())

            val (task, _) = created.single()
            assertEquals("Soup", task.description)
            assertEquals(listOf("/uploads/photo_0.jpg", "/uploads/photo_1.jpg"), task.photoUrls)
            assertEquals(AiTaskCreate.Source.android, task.source)
            assertNull(task.eatenAt)
        }

    @Test
    fun aMealWrittenOfflineKeepsTheMomentItWasWrittenForItsOwnDay() =
        kit.test {
            kit.online.value = false
            assertFalse(sendMeal())
            sendMeal(date = "2026-11-18")
            sendMeal(eatenAt = "2026-11-19T07:30:00Z")
            assertEquals(List(3) { OutboxPhase.WAITING }, outbox.meals.first().map { it.phase })
            advanceTimeBy(3 * 3_600_000L)
            kit.online.value = true

            assertEquals(listOf("2026-11-19T12:00:00Z", null, "2026-11-19T07:30:00Z"), created.map { it.first.eatenAt })
            assertEquals(3, created.map { it.second }.toSet().size)
        }

    @Test
    fun aMealTheServerRefusesStaysAndTellsTheUser() =
        kit.test {
            coEvery { repo.create(any(), any()) } throws ApiException("bad photo", 400)
            sendMeal()

            val meal = outbox.meals.first().single()
            assertEquals(OutboxPhase.REFUSED, meal.phase)
            verify(exactly = 1) { alerts.mealRefused("Soup") }

            outbox.discard(meal.id)
            assertEquals(emptyList(), outbox.meals.first())
        }

    @Test
    fun aTaskShowsTheEditsThatWaitOnTopOfEachOther() =
        kit.test {
            tasks.value = listOf(replyTask)
            kit.online.value = false
            outbox.edit("t1", AiTaskUpdate(description = "3 eggs"), emptyList(), emptyList(), emptyList())
            outbox.edit("t1", AiTaskUpdate(date = "2026-10-11"), listOf("mealType"), emptyList(), emptyList())

            val shown = outbox.tasks.first().single()
            assertEquals("3 eggs", shown.description)
            assertEquals("2026-10-11", shown.date)
            assertNull(shown.mealType)
            assertEquals(setOf("t1"), outbox.changed.first())

            outbox.dismiss("t1")
            assertEquals(
                AiTask.Status.dismissed,
                outbox.tasks
                    .first()
                    .single()
                    .status,
            )
        }

    @Test
    fun aSecondEditKeepsThePhotosOfOneThatStillWaits() =
        kit.test {
            val urls = mutableListOf<List<String>?>()
            coEvery { repo.update(any(), any(), any(), any()) } answers {
                urls += secondArg<AiTaskUpdate>().photoUrls
                replyTask
            }
            tasks.value = listOf(replyTask)
            kit.online.value = false
            outbox.edit("t1", AiTaskUpdate(), emptyList(), listOf("/uploads/old.webp"), listOf(byteArrayOf(1)))
            outbox.edit("t1", AiTaskUpdate(), emptyList(), listOf("/uploads/old.webp"), listOf(byteArrayOf(2)))
            kit.online.value = true

            assertEquals(
                listOf(
                    listOf("/uploads/old.webp", "/uploads/photo_0.jpg"),
                    listOf("/uploads/old.webp", "/uploads/photo_0.jpg", "/uploads/photo_1.jpg"),
                ),
                urls.toList(),
            )
        }

    @Test
    fun aConflictWhileTheUserWatchesReadsTheListAgain() =
        kit.test {
            coEvery { repo.acceptProposal("t1", any(), any()) } throws ApiException("gone", 409)

            val (result, refusal) = outbox.accept("t1", listOf("i1"))

            assertEquals(OutboxResult.REFUSED, result)
            assertEquals(AiTaskOutbox.CONFLICT, refusal?.code)
            coVerify(exactly = 1) { repo.refresh() }
            verify(exactly = 0) { alerts.taskChangeRefused() }
        }

    @Test
    fun aReplyOnItsWayIsNotTakenBack() =
        kit.test {
            kit.online.value = false
            outbox.reply("t1", "It was 3 eggs")
            val id =
                outbox.replies
                    .first()
                    .getValue("t1")
                    .id

            assertTrue(outbox.takeBack(id))
            assertFalse(outbox.takeBack(id))
            assertEquals(emptyMap(), outbox.replies.first())
        }
}
