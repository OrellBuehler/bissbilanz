package com.bissbilanz.android.outbox

import com.bissbilanz.api.ApiException
import io.mockk.verify
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.async
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.advanceTimeBy
import java.io.IOException
import kotlin.test.AfterTest
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

@OptIn(ExperimentalCoroutinesApi::class)
class OutboxTest {
    private val dispatcher = UnconfinedTestDispatcher()
    private val synced = mutableListOf<Long>()
    private var syncs: suspend () -> Unit = {}
    private val kit =
        TestOutbox(dispatcher, syncFirst = {
            synced += it
            syncs()
        })
    private val outbox = kit.outbox
    private val sender = FakeSender()

    /** Takes meals, by their description, and refuses what the server answers with a 4xx. */
    private class FakeSender : OutboxSender {
        val sent = mutableListOf<Pair<String, String>>()
        val photos = mutableListOf<List<ByteArray>>()
        val late = mutableListOf<String>()
        var answer: suspend (String) -> Unit = {}

        override fun sends(payload: OutboxPayload) = payload is AiMealPayload

        override suspend fun send(
            item: OutboxItem,
            photos: List<DevicePhoto>,
            keep: suspend (OutboxPayload) -> Unit,
        ): () -> Unit {
            val payload = item.payload as AiMealPayload
            sent += payload.description!! to item.key
            this.photos += photos.map { it.jpeg }
            answer(payload.description!!)
            return {}
        }

        override fun refusalOf(
            payload: OutboxPayload,
            error: Exception,
            last: Boolean,
        ): OutboxRefusal? {
            val status = (error as? ApiException)?.statusCode
            return if (!error.isOutage() && (last || status in 400..499)) OutboxRefusal("http_$status") else null
        }

        override fun refusedLate(item: OutboxItem) {
            late += (item.payload as AiMealPayload).description!!
        }
    }

    @AfterTest
    fun tearDown() = kit.close()

    private fun start() {
        outbox.handle(sender)
        outbox.start()
    }

    private fun meal(
        name: String,
        vararg photos: String,
    ) = AiMealPayload("2026-11-19", name, null, null, photos.toList())

    private fun submit(
        name: String,
        lane: String = "meals",
    ) = outbox.submit(lane, meal(name), id = name)

    private fun sent() = sender.sent.map { it.first }

    private fun phases() = outbox.items.value.associate { it.id to it.phase }

    private fun fail(vararg names: String) {
        sender.answer = { if (it in names) throw IOException("no route") }
    }

    @Test
    fun anItemGoesOutAfterTheSyncQueueAndLeavesNothingBehind() =
        kit.test {
            start()
            submit("soup")

            assertEquals(listOf("soup"), sent())
            assertEquals(listOf(5_000L), synced)
            assertEquals(emptyList(), outbox.items.value)
            assertEquals(
                emptyList(),
                kit.folder
                    .list()
                    .orEmpty()
                    .toList(),
            )
            assertEquals(1, kit.pendingAnnounced)
        }

    @Test
    fun itemsOfOneLaneGoInOrderAndOtherLanesDoNotWait() =
        kit.test {
            start()
            fail("soup")
            submit("soup")
            submit("salad")
            submit("bread", lane = "other")

            assertEquals(listOf("soup", "bread"), sent())
            assertEquals(mapOf("soup" to OutboxPhase.WAITING, "salad" to OutboxPhase.WAITING), phases())

            sender.answer = {}
            advanceTimeBy(5_001)

            assertEquals(listOf("soup", "bread", "soup", "salad"), sent())
        }

    @Test
    fun anOutageIsNeverTheItemsFaultHoweverLongItLasts() =
        kit.test {
            start()
            sender.answer = { throw ApiException("down", 503) }
            submit("soup")
            advanceTimeBy(24 * 3_600_000L)

            assertTrue(sent().size > 100)
            assertEquals(
                1,
                sender.sent
                    .map { it.second }
                    .toSet()
                    .size,
            )
            assertEquals(OutboxPhase.WAITING, phases()["soup"])
            verify(exactly = 0) { kit.errorReporter.captureException(any()) }
        }

    @Test
    fun theWaitBetweenTwoAttemptsGrowsToAMinuteUnlessTheServerNamesOne() =
        kit.test {
            assertEquals(listOf(5_000L, 10_000L, 20_000L, 40_000L, 60_000L, 60_000L), (1..6).map(Outbox::backoffMs))
            start()
            sender.answer = { throw ApiException("busy", 429, retryAfterSeconds = 300) }
            submit("soup")
            advanceTimeBy(299_000)
            assertEquals(1, sent().size)

            advanceTimeBy(1_001)
            assertEquals(2, sent().size)
        }

    @Test
    fun withoutAConnectionNothingIsTriedAndEverythingGoesOutWhenItIsBack() =
        kit.test {
            start()
            kit.online.value = false
            submit("soup")
            submit("salad")
            advanceTimeBy(600_000)
            assertEquals(emptyList(), sent())
            assertTrue(phases().values.all { it == OutboxPhase.WAITING })

            kit.online.value = true

            assertEquals(listOf("soup", "salad"), sent())
            assertEquals(listOf(60_000L, 60_000L), synced)
        }

    @Test
    fun whatWaitsSurvivesTheEndOfTheAppPhotosAndKeyIncluded() =
        kit.test {
            start()
            kit.online.value = false
            outbox.submit(
                "meals",
                meal("soup", "p1", "p2"),
                listOf(1, 2).map { DevicePhoto("p$it", byteArrayOf(it.toByte())) },
                id = "soup",
            )
            submit("salad")
            kit.stop()

            val next = TestOutbox(dispatcher, folder = kit.folder)
            next.outbox.handle(sender)
            next.outbox.start()

            assertEquals(listOf("soup" to "soup", "salad" to "salad"), sender.sent)
            assertEquals(listOf<Byte>(1, 2), sender.photos.first().map { it.single() })
            assertEquals(1, next.pendingAnnounced)
            assertEquals(
                emptyList(),
                kit.folder
                    .list()
                    .orEmpty()
                    .toList(),
            )
            next.close()
        }

    @Test
    fun aFileNobodyCanReadHoldsNothingBack() =
        kit.test {
            kit.folder.resolve("broken.json").writeText("{")
            start()
            submit("soup")

            assertEquals(listOf("soup"), sent())
        }

    @Test
    fun aRefusedItemStaysForTheUserAndTheNextOnesGoOn() =
        kit.test {
            start()
            sender.answer = { if (it == "soup") throw ApiException("no", 400) }
            submit("soup")
            submit("salad")

            assertEquals(mapOf("soup" to OutboxPhase.REFUSED), phases())
            assertEquals(OutboxRefusal("http_400"), outbox.find("soup")?.refusal)
            assertEquals(listOf("soup"), sender.late)
            verify(exactly = 1) { kit.errorReporter.captureException(any()) }

            sender.answer = {}
            outbox.retry("soup")

            assertEquals(emptyMap(), phases())
            val keys = sender.sent.filter { it.first == "soup" }.map { it.second }
            assertNotEquals(keys[0], keys[1])
        }

    @Test
    fun aServerThatKeepsFailingWhileItIsUpBlamesTheItemAfterFiveAttempts() =
        kit.test {
            start()
            sender.answer = { throw ApiException("boom", 500) }
            submit("soup")
            advanceTimeBy(74_000)
            assertEquals(4, sent().size)
            assertEquals(OutboxPhase.WAITING, phases()["soup"])

            advanceTimeBy(1_001)

            assertEquals(OutboxPhase.REFUSED, phases()["soup"])
            verify(exactly = 1) { kit.errorReporter.captureException(any()) }
        }

    @Test
    fun aServerThatFailsEverythingBlamesNothing() =
        kit.test {
            kit.serverUp = false
            start()
            sender.answer = { throw ApiException("boom", 500) }
            submit("soup")
            advanceTimeBy(600_000)

            assertEquals(OutboxPhase.WAITING, phases()["soup"])
        }

    @Test
    fun anItemTakenBackOnItsWayIsForgotten() =
        kit.test {
            start()
            val answer = CompletableDeferred<Unit>()
            sender.answer = { answer.await() }
            submit("soup")
            assertEquals(OutboxPhase.SENDING, phases()["soup"])

            outbox.remove(listOf("soup"))
            answer.completeExceptionally(ApiException("no", 400))

            assertEquals(emptyMap(), phases())
            assertEquals(emptyList(), sender.late)
            assertEquals(
                emptyList(),
                kit.folder
                    .list()
                    .orEmpty()
                    .toList(),
            )
        }

    @Test
    fun whoeverWaitsForAnAnswerGetsItAndNobodyElseIsTold() =
        kit.test {
            start()
            assertEquals(OutboxResult.SENT to null, outbox.submitAndAwait("meals", meal("soup")))

            sender.answer = { throw ApiException("no", 409) }
            assertEquals(OutboxResult.REFUSED to OutboxRefusal("http_409"), outbox.submitAndAwait("meals", meal("salad")))
            assertEquals(emptyList(), outbox.items.value)
            assertEquals(emptyList(), sender.late)
            verify(exactly = 0) { kit.errorReporter.captureException(any()) }
        }

    @Test
    fun anAnswerThatTakesTooLongIsTreatedAsWaitingAndARefusalIsToldLater() =
        kit.test {
            start()
            val answer = CompletableDeferred<Unit>()
            sender.answer = { answer.await() }
            val result = async { outbox.submitAndAwait("meals", meal("soup")) }
            advanceTimeBy(Outbox.ANSWER_LIMIT_MS + 1)
            assertEquals(OutboxResult.WAITING to null, result.await())
            assertFalse(
                outbox.items.value
                    .single()
                    .awaited,
            )

            answer.completeExceptionally(ApiException("no", 409))

            assertEquals(listOf("soup"), sender.late)
        }

    @Test
    fun theWorkerHearsWhetherAnythingIsLeft() =
        kit.test {
            start()
            fail("soup")
            submit("soup")
            assertFalse(outbox.sendEverything())

            sender.answer = {}
            assertTrue(outbox.sendEverything())
            assertEquals(3, sent().size)
        }

    @Test
    fun signingOutForgetsEverythingAndStopsWhatIsOnItsWay() =
        kit.test {
            start()
            val sync = CompletableDeferred<Unit>()
            syncs = { sync.await() }
            outbox.submit("meals", meal("soup", "p1"), listOf(DevicePhoto("p1", byteArrayOf(1))), id = "soup")

            outbox.clear()
            sync.complete(Unit)

            assertEquals(emptyList(), sent())
            assertEquals(emptyList(), outbox.items.value)
            assertFalse(kit.folder.exists())
            syncs = {}
            submit("salad")
            assertEquals(listOf("salad"), sent())
        }

    @Test
    fun aPhotoReadBackOutlivesItsItem() =
        kit.test {
            kit.store.writePhoto("p1", byteArrayOf(7))
            kit.store.write(OutboxItem("soup", "meals", 1, meal("soup", "p1")))
            kit.online.value = false
            start()
            val photo = outbox.photosOf(outbox.find("soup")!!.payload).single()
            assertContentEquals(byteArrayOf(7), photo.jpeg)

            photo.detach()
            outbox.remove(listOf("soup"))

            assertFalse(kit.store.photo("p1").exists())
            assertContentEquals(byteArrayOf(7), photo.jpeg)
        }

    @Test
    fun somethingSubmittedBeforeTheStoredItemsAreReadGoesBehindThem() =
        kit.test {
            kit.store.write(OutboxItem("soup", "meals", 1, meal("soup")))
            outbox.handle(sender)
            submit("salad")
            assertEquals(emptyList(), sent())

            outbox.start()

            assertEquals(listOf("soup", "salad"), sent())
        }

    @Test
    fun aLoopThroughAnOutageEndsWithItAndTriesAtOnceWhenTheConnectionIsBack() =
        kit.test {
            var attempts = 0
            kit.online.value = false
            val loop = launch(dispatcher) { retryThroughOutage(kit.online, { attempts < 3 }) { attempts++ } }
            advanceTimeBy(9_999)
            assertEquals(0, attempts)
            advanceTimeBy(2)
            assertEquals(1, attempts)

            kit.online.value = true
            assertEquals(2, attempts)
            advanceTimeBy(40_001)

            assertEquals(3, attempts)
            assertTrue(loop.isCompleted)
            assertNull(outbox.find("nothing"))
        }
}
