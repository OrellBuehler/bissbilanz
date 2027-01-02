package com.bissbilanz.repository

import com.bissbilanz.analytics.nutrientReferenceSet
import com.bissbilanz.api.BissbilanzApi
import com.bissbilanz.api.generated.model.ChatCapability
import com.bissbilanz.api.generated.model.ClaudeCapability
import com.bissbilanz.api.generated.model.Preferences
import com.bissbilanz.api.generated.model.PreferencesResponse
import com.bissbilanz.api.generated.model.PreferencesUpdate
import com.bissbilanz.cache.BissbilanzDatabase
import com.bissbilanz.chat.ChatApproval
import com.bissbilanz.chat.ChatApprovals
import com.bissbilanz.foodpackage.EXTENDED_NUTRIENT_KEYS
import com.bissbilanz.sync.SyncOperation
import com.bissbilanz.sync.SyncQueue
import com.bissbilanz.test.FakeKeyValueStore
import com.bissbilanz.test.TestFixtures
import com.bissbilanz.test.appModeManager
import com.bissbilanz.test.inMemoryCacheDatabase
import com.bissbilanz.test.inMemoryUserDataDatabase
import com.bissbilanz.userdata.UserDataDatabase
import com.bissbilanz.util.PreferencesField
import com.bissbilanz.util.decodeOrNull
import io.mockk.coEvery
import io.mockk.mockk
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * Resetting a preference to "not set" is a clear. [PreferencesUpdate] encodes both
 * "unchanged" and "cleared" as null and the shared Json omits nulls, so it has to be
 * announced separately — otherwise the cache keeps the old value and the picker snaps
 * back on the next visit.
 */
class PreferencesRepositoryTest {
    private lateinit var api: BissbilanzApi
    private lateinit var db: UserDataDatabase
    private lateinit var cacheDb: BissbilanzDatabase
    private lateinit var syncQueue: SyncQueue
    private lateinit var repository: PreferencesRepository
    private val storage = FakeKeyValueStore()
    private val json = Json { ignoreUnknownKeys = true }

    @BeforeTest
    fun setup() {
        api = mockk()
        db = inMemoryUserDataDatabase()
        cacheDb = inMemoryCacheDatabase()
        val appMode = appModeManager()
        syncQueue = SyncQueue(cacheDb, json, appMode)
        repository = PreferencesRepository(api, db, cacheDb, syncQueue, json, appMode, storage)
    }

    /** The cached preferences row, read synchronously so the test never waits on a flow. */
    private fun cached(): Preferences? =
        db.userDataDatabaseQueries
            .selectPreferences()
            .executeAsOneOrNull()
            ?.let { json.decodeOrNull<Preferences>(it.jsonData) }

    @Test
    fun clearingBiologicalSexNullsTheCacheAndQueuesTheKey() =
        runTest {
            repository.updatePreferences(PreferencesUpdate(biologicalSex = PreferencesUpdate.BiologicalSex.male))
            assertEquals(Preferences.BiologicalSex.male, cached()?.biologicalSex)

            val updated =
                repository.updatePreferences(
                    PreferencesUpdate(),
                    cleared = setOf(PreferencesField.BIOLOGICAL_SEX),
                )

            assertNull(updated.biologicalSex)
            assertNull(cached()?.biologicalSex)
            val op = syncQueue.drain().last().operation as SyncOperation.UpdatePreferences
            assertEquals(listOf("biologicalSex"), op.clearedKeys)
        }

    @Test
    fun aFreshDeviceCreditsHalfOfTheWorkoutCalories() =
        runTest {
            val updated = repository.updatePreferences(PreferencesUpdate(activityGoalAdjustment = true))

            assertEquals(50, updated.activityCreditPercent)
            assertEquals(50, cached()?.activityCreditPercent)
        }

    @Test
    fun aStoredFullCreditStaysThroughOtherUpdates() =
        runTest {
            repository.updatePreferences(PreferencesUpdate(activityGoalAdjustment = true, activityCreditPercent = 100))

            val updated = repository.updatePreferences(PreferencesUpdate(timeZone = "Europe/Zurich"))

            assertEquals(100, updated.activityCreditPercent)
            assertEquals(100, cached()?.activityCreditPercent)
        }

    @Test
    fun anUpdateWithoutClearsKeepsBiologicalSex() =
        runTest {
            repository.updatePreferences(PreferencesUpdate(biologicalSex = PreferencesUpdate.BiologicalSex.female))

            val updated = repository.updatePreferences(PreferencesUpdate(timeZone = "Europe/Zurich"))

            assertEquals(Preferences.BiologicalSex.female, updated.biologicalSex)
            assertEquals("Europe/Zurich", updated.timeZone)
            assertEquals(Preferences.BiologicalSex.female, cached()?.biologicalSex)
        }

    @Test
    fun choosingTheTodayFigureCachesItAndQueuesOnlyThatKey() =
        runTest {
            val updated = repository.updatePreferences(PreferencesUpdate(todayHeroFigure = PreferencesUpdate.TodayHeroFigure.eaten))

            assertEquals("eaten", updated.todayHeroFigure)
            assertEquals("eaten", cached()?.todayHeroFigure)
            val op = syncQueue.drain().last().operation as SyncOperation.UpdatePreferences
            assertEquals("""{"todayHeroFigure":"eaten"}""", op.body)
            assertEquals(emptyList(), op.clearedKeys)
        }

    @Test
    fun anUnrelatedUpdateKeepsTheTodayFigureAndDoesNotSendIt() =
        runTest {
            repository.updatePreferences(PreferencesUpdate(todayHeroFigure = PreferencesUpdate.TodayHeroFigure.budget))

            val updated = repository.updatePreferences(PreferencesUpdate(timeZone = "Europe/Zurich"))

            assertEquals("budget", updated.todayHeroFigure)
            assertEquals("budget", cached()?.todayHeroFigure)
            val op = syncQueue.drain().last().operation as SyncOperation.UpdatePreferences
            assertEquals("""{"timeZone":"Europe/Zurich"}""", op.body)
        }

    @Test
    fun switchingTheTodayFigureBackToRemainingSendsItExplicitly() =
        runTest {
            repository.updatePreferences(PreferencesUpdate(todayHeroFigure = PreferencesUpdate.TodayHeroFigure.eaten))

            val updated = repository.updatePreferences(PreferencesUpdate(todayHeroFigure = PreferencesUpdate.TodayHeroFigure.remaining))

            assertEquals("remaining", updated.todayHeroFigure)
            assertEquals("remaining", cached()?.todayHeroFigure)
            val op = syncQueue.drain().last().operation as SyncOperation.UpdatePreferences
            assertEquals("""{"todayHeroFigure":"remaining"}""", op.body)
        }

    @Test
    fun switchingOffTheRatingQuestionIsCachedQueuedAloneAndKeptByOtherUpdates() =
        runTest {
            val updated = repository.updatePreferences(PreferencesUpdate(showRatingPromptWidget = false))

            assertEquals(false, updated.showRatingPromptWidget)
            val op = syncQueue.drain().last().operation as SyncOperation.UpdatePreferences
            assertEquals("""{"showRatingPromptWidget":false}""", op.body)

            repository.updatePreferences(PreferencesUpdate(timeZone = "Europe/Zurich"))

            assertEquals(false, cached()?.showRatingPromptWidget)
        }

    @Test
    fun aChatApprovalIsCachedQueuedAloneAndKeptByOtherUpdates() =
        runTest {
            ChatApproval.entries.forEach { approval ->
                repository.updatePreferences(ChatApprovals.update(approval, true))
                val op = syncQueue.drain().last().operation as SyncOperation.UpdatePreferences
                assertEquals(ChatApprovals.update(approval, true), Json.decodeFromString(op.body))

                val updated = repository.updatePreferences(PreferencesUpdate(timeZone = "Europe/Zurich"))

                assertTrue(ChatApprovals.isOn(approval, updated), approval.name)
                assertTrue(ChatApprovals.isOn(approval, assertNotNull(cached())), approval.name)
            }
        }

    @Test
    fun refreshCachesTheServersTodayFigure() =
        runTest {
            coEvery { api.getPreferencesResponse() } returns
                PreferencesResponse(TestFixtures.preferences().copy(todayHeroFigure = "budget"))

            repository.refresh()

            assertEquals("budget", cached()?.todayHeroFigure)
        }

    @Test
    fun theTrainingSettingsAreCachedAndKeptByUnrelatedUpdates() =
        runTest {
            repository.updatePreferences(
                PreferencesUpdate(
                    trainingEnabled = true,
                    showTrainingWidget = true,
                    effortPrompt = PreferencesUpdate.EffortPrompt.every,
                    effortScale = PreferencesUpdate.EffortScale.rpe,
                    hiddenMuscles = listOf("neck"),
                    trainingNotes = listOf(PreferencesUpdate.TrainingNotes.low_food),
                ),
            )

            repository.updatePreferences(PreferencesUpdate(timeZone = "Europe/Zurich"))

            val cached = cached()
            assertEquals(true, cached?.trainingEnabled)
            assertEquals(true, cached?.showTrainingWidget)
            assertEquals("every", cached?.effortPrompt)
            assertEquals("rpe", cached?.effortScale)
            assertEquals(listOf("neck"), cached?.hiddenMuscles)
            assertEquals(listOf("low_food"), cached?.trainingNotes)
        }

    @Test
    fun choosingAReferenceSetCachesItAndQueuesOnlyThatKey() =
        runTest {
            val updated =
                repository.updatePreferences(PreferencesUpdate(nutrientReferenceSet = PreferencesUpdate.NutrientReferenceSet.ch))

            assertEquals("ch", updated.nutrientReferenceSet)
            assertEquals("ch", cached()?.nutrientReferenceSet)
            val op = syncQueue.drain().last().operation as SyncOperation.UpdatePreferences
            assertEquals("""{"nutrientReferenceSet":"ch"}""", op.body)
            assertEquals(emptyList(), op.clearedKeys)
        }

    @Test
    fun savingCustomReferencesCachesTheMapAndQueuesIt() =
        runTest {
            val updated =
                repository.updatePreferences(PreferencesUpdate(customNutrientReferences = mapOf("vitaminD" to 20.0, "iron" to 14.5)))

            assertEquals(mapOf("vitaminD" to 20.0, "iron" to 14.5), updated.customNutrientReferences)
            assertEquals(mapOf("vitaminD" to 20.0, "iron" to 14.5), cached()?.customNutrientReferences)
            val op = syncQueue.drain().last().operation as SyncOperation.UpdatePreferences
            assertEquals("""{"customNutrientReferences":{"vitaminD":20.0,"iron":14.5}}""", op.body)
        }

    @Test
    fun clearingCustomReferencesNullsTheCacheAndQueuesTheKey() =
        runTest {
            repository.updatePreferences(PreferencesUpdate(customNutrientReferences = mapOf("vitaminD" to 20.0)))

            val updated = repository.updatePreferences(PreferencesUpdate(), cleared = setOf(PreferencesField.CUSTOM_NUTRIENT_REFERENCES))

            assertNull(updated.customNutrientReferences)
            assertNull(cached()?.customNutrientReferences)
            val op = syncQueue.drain().last().operation as SyncOperation.UpdatePreferences
            assertEquals(listOf("customNutrientReferences"), op.clearedKeys)
        }

    @Test
    fun anUnrelatedUpdateKeepsTheReferenceSetAndCustomValuesAndDoesNotSendThem() =
        runTest {
            repository.updatePreferences(
                PreferencesUpdate(
                    nutrientReferenceSet = PreferencesUpdate.NutrientReferenceSet.custom,
                    customNutrientReferences = mapOf("calcium" to 950.0),
                ),
            )

            val updated = repository.updatePreferences(PreferencesUpdate(timeZone = "Europe/Zurich"))

            assertEquals("custom", updated.nutrientReferenceSet)
            assertEquals(mapOf("calcium" to 950.0), updated.customNutrientReferences)
            assertEquals("custom", cached()?.nutrientReferenceSet)
            assertEquals(mapOf("calcium" to 950.0), cached()?.customNutrientReferences)
            val op = syncQueue.drain().last().operation as SyncOperation.UpdatePreferences
            assertEquals("""{"timeZone":"Europe/Zurich"}""", op.body)
        }

    @Test
    fun switchingSetsKeepsTheCustomValues() =
        runTest {
            repository.updatePreferences(
                PreferencesUpdate(
                    nutrientReferenceSet = PreferencesUpdate.NutrientReferenceSet.custom,
                    customNutrientReferences = mapOf("calcium" to 950.0),
                ),
            )

            val updated = repository.updatePreferences(PreferencesUpdate(nutrientReferenceSet = PreferencesUpdate.NutrientReferenceSet.us))

            assertEquals("us", updated.nutrientReferenceSet)
            assertEquals(mapOf("calcium" to 950.0), cached()?.customNutrientReferences)
        }

    @Test
    fun refreshCachesTheServersReferenceSetAndCustomValues() =
        runTest {
            coEvery { api.getPreferencesResponse() } returns
                PreferencesResponse(
                    TestFixtures.preferences().copy(nutrientReferenceSet = "custom", customNutrientReferences = mapOf("iodine" to 200.0)),
                )

            repository.refresh()

            assertEquals("custom", cached()?.nutrientReferenceSet)
            assertEquals(mapOf("iodine" to 200.0), cached()?.customNutrientReferences)
        }

    @Test
    fun aCachedReferenceSetThisBuildDoesNotKnowIsKeptAndReadsAsUs() =
        runTest {
            db.userDataDatabaseQueries.insertPreferences(
                json.encodeToString(TestFixtures.preferences().copy(nutrientReferenceSet = "CH", customNutrientReferences = null)),
            )

            val prefs = repository.preferences().first()

            assertEquals("CH", prefs?.nutrientReferenceSet)
            assertEquals("us", nutrientReferenceSet(prefs?.nutrientReferenceSet))
        }

    @Test
    fun anUpdateOfTheLegacyDayPropertiesFlagAppliesToAllThreeSplitFlags() =
        runTest {
            val updated = repository.updatePreferences(PreferencesUpdate(showDayPropertiesWidget = false))

            assertEquals(false, updated.showWaterWidget)
            assertEquals(false, updated.showActivityWidget)
            assertEquals(false, updated.showNotesWidget)
        }

    @Test
    fun aSplitFlagUpdateLeavesTheOtherTwoAlone() =
        runTest {
            val updated = repository.updatePreferences(PreferencesUpdate(showWaterWidget = false))

            assertEquals(false, updated.showWaterWidget)
            assertEquals(true, updated.showActivityWidget)
            assertEquals(true, updated.showNotesWidget)
        }

    @Test
    fun aCachedRowPredatingTheSplitFlagsInheritsTheLegacyFlagInsteadOfBeingDropped() =
        runTest {
            repository.updatePreferences(PreferencesUpdate(showDayPropertiesWidget = false))
            val legacy =
                Json
                    .parseToJsonElement(
                        db.userDataDatabaseQueries
                            .selectPreferences()
                            .executeAsOne()
                            .jsonData,
                    ).jsonObject
                    .filterKeys { it !in setOf("showWaterWidget", "showActivityWidget", "showNotesWidget") }
            db.userDataDatabaseQueries.insertPreferences(JsonObject(legacy).toString())

            val updated = repository.updatePreferences(PreferencesUpdate(timeZone = "Europe/Zurich"))

            assertEquals("Europe/Zurich", updated.timeZone)
            assertEquals(false, updated.showWaterWidget)
            assertEquals(false, updated.showActivityWidget)
            assertEquals(false, updated.showNotesWidget)
        }

    @Test
    fun choosingClaudeKeepsTheLegacyFieldOnAssistantAndStoresTheKind() =
        runTest {
            val updated =
                repository.updatePreferences(PreferencesUpdate(aiTaskProcessor = PreferencesUpdate.AiTaskProcessor.claude))

            assertEquals(Preferences.AiTaskProcessor.assistant, updated.aiTaskProcessor)
            assertEquals("claude", updated.aiTaskProcessorKind)
            assertEquals("claude", cached()?.aiTaskProcessorKind)
            val op = syncQueue.drain().last().operation as SyncOperation.UpdatePreferences
            assertEquals("""{"aiTaskProcessor":"claude"}""", op.body)
        }

    @Test
    fun switchingFromClaudeBackToTheAssistantReplacesTheKind() =
        runTest {
            repository.updatePreferences(PreferencesUpdate(aiTaskProcessor = PreferencesUpdate.AiTaskProcessor.claude))

            val updated =
                repository.updatePreferences(PreferencesUpdate(aiTaskProcessor = PreferencesUpdate.AiTaskProcessor.assistant))

            assertEquals(Preferences.AiTaskProcessor.assistant, updated.aiTaskProcessor)
            assertEquals("assistant", updated.aiTaskProcessorKind)
            assertEquals("assistant", cached()?.aiTaskProcessorKind)
        }

    @Test
    fun anUnrelatedUpdateKeepsTheStoredKind() =
        runTest {
            repository.updatePreferences(PreferencesUpdate(aiTaskProcessor = PreferencesUpdate.AiTaskProcessor.claude))

            val updated = repository.updatePreferences(PreferencesUpdate(timeZone = "Europe/Zurich"))

            assertEquals("claude", updated.aiTaskProcessorKind)
        }

    @Test
    fun aCachedRowFromBeforeTheKindExistedStillDecodes() =
        runTest {
            repository.updatePreferences(PreferencesUpdate(timeZone = "Europe/Zurich"))
            val legacy =
                Json
                    .parseToJsonElement(
                        db.userDataDatabaseQueries
                            .selectPreferences()
                            .executeAsOne()
                            .jsonData,
                    ).jsonObject
                    .filterKeys { it != "aiTaskProcessorKind" }
            db.userDataDatabaseQueries.insertPreferences(JsonObject(legacy).toString())

            assertNull(cached()?.aiTaskProcessorKind)
            assertEquals("Europe/Zurich", cached()?.timeZone)
        }

    @Test
    fun refreshKeepsTheCapabilityFromTheLatestGet() =
        runTest {
            val prefs = TestFixtures.preferences(processorKind = "claude")
            coEvery { api.getPreferencesResponse() } returns
                PreferencesResponse(prefs, ClaudeCapability(available = true, remainingBudgetUsd = 8.31))

            repository.refresh()

            assertEquals(ClaudeCapability(available = true, remainingBudgetUsd = 8.31), repository.claudeCapability.value)
            assertEquals("claude", cached()?.aiTaskProcessorKind)

            coEvery { api.getPreferencesResponse() } returns PreferencesResponse(prefs, ClaudeCapability(available = false))
            repository.refresh()

            assertEquals(ClaudeCapability(available = false), repository.claudeCapability.value)
        }

    @Test
    fun clearingTheCapabilityForgetsTheLastAccount() =
        runTest {
            coEvery { api.getPreferencesResponse() } returns
                PreferencesResponse(TestFixtures.preferences(), ClaudeCapability(available = true))
            repository.refresh()

            repository.clearClaudeCapability()

            assertNull(repository.claudeCapability.value)
        }

    @Test
    fun aChatCapabilityFromBeforeASignOutIsDropped() {
        val before = repository.accountGeneration
        repository.updateChatCapability(ChatCapability(available = true), before)
        assertEquals(true, repository.chatCapability.value?.available)

        repository.clearClaudeCapability()
        repository.updateChatCapability(ChatCapability(available = true), before)

        assertNull(repository.chatCapability.value)
        repository.updateChatCapability(ChatCapability(false, "no_access"), repository.accountGeneration)
        assertEquals("no_access", repository.chatCapability.value?.blockedReason)
    }

    private suspend fun refreshWith(chat: ChatCapability?) {
        coEvery { api.getPreferencesResponse() } returns
            PreferencesResponse(TestFixtures.preferences(), ClaudeCapability(available = false, chat = chat))
        repository.refresh()
    }

    @Test
    fun accessAfterNoneIsAnnouncedUntilItIsSettled() =
        runTest {
            refreshWith(ChatCapability(false, "no_access"))
            assertEquals(false, repository.aiUnlocked.first())

            refreshWith(ChatCapability(available = true))
            assertEquals(true, repository.aiUnlocked.first())

            repository.settleAiUnlock()
            assertEquals(false, repository.aiUnlocked.first())
            refreshWith(ChatCapability(available = true))
            assertEquals(false, repository.aiUnlocked.first())
        }

    @Test
    fun missingAccessIsRememberedAcrossARestart() =
        runTest {
            refreshWith(ChatCapability(false, "no_access"))

            repository = PreferencesRepository(api, db, cacheDb, syncQueue, json, appModeManager(), storage)
            refreshWith(null)
            assertEquals(false, repository.aiUnlocked.first())
            refreshWith(ChatCapability(available = true))

            assertEquals(true, repository.aiUnlocked.first())
        }

    @Test
    fun theNextAccountDoesNotInheritTheAnnouncement() =
        runTest {
            refreshWith(ChatCapability(false, "no_access"))

            repository.clearClaudeCapability()
            refreshWith(ChatCapability(available = true))

            assertEquals(false, repository.aiUnlocked.first())
            assertNull(storage.values["ai_unlock_pending"])
        }

    @Test
    fun aRefreshInFlightDuringASignOutIsDropped() =
        runTest {
            coEvery { api.getPreferencesResponse() } coAnswers {
                repository.clearClaudeCapability()
                PreferencesResponse(
                    TestFixtures.preferences(processorKind = "claude"),
                    ClaudeCapability(available = true),
                )
            }

            repository.refresh()

            assertNull(repository.claudeCapability.value)
            assertNull(cached())
        }

    @Test
    fun aServerWithoutTheCapabilityLeavesItUnknown() =
        runTest {
            coEvery { api.getPreferencesResponse() } returns PreferencesResponse(TestFixtures.preferences())

            repository.refresh()

            assertNull(repository.claudeCapability.value)
        }

    @Test
    fun aFailedRefreshKeepsTheLastCapability() =
        runTest {
            coEvery { api.getPreferencesResponse() } returns
                PreferencesResponse(TestFixtures.preferences(), ClaudeCapability(available = true))
            repository.refresh()
            coEvery { api.getPreferencesResponse() } throws RuntimeException("offline")

            assertFailsWith<RuntimeException> { repository.refresh() }

            assertEquals(ClaudeCapability(available = true), repository.claudeCapability.value)
        }

    @Test
    fun refreshKeepsAQueuedLocalEdit() =
        runTest {
            repository.updatePreferences(PreferencesUpdate(timeZone = "Europe/Zurich"))
            coEvery { api.getPreferencesResponse() } returns
                PreferencesResponse(TestFixtures.preferences().copy(timeZone = "UTC"), ClaudeCapability(available = true))

            repository.refresh()

            assertEquals("Europe/Zurich", cached()?.timeZone)
            assertEquals(ClaudeCapability(available = true), repository.claudeCapability.value)
        }

    @Test
    fun refreshAppliesServerPreferencesOnceTheQueueIsEmpty() =
        runTest {
            repository.updatePreferences(PreferencesUpdate(timeZone = "Europe/Zurich"))
            syncQueue.clear()
            coEvery { api.getPreferencesResponse() } returns
                PreferencesResponse(TestFixtures.preferences().copy(timeZone = "UTC"))

            repository.refresh()

            assertEquals("UTC", cached()?.timeZone)
        }

    private fun serverWithCustomValues(custom: Map<String, Double>) {
        coEvery { api.getPreferencesResponse() } returns
            PreferencesResponse(
                TestFixtures.preferences().copy(nutrientReferenceSet = "ch", customNutrientReferences = custom, timeZone = "Europe/Zurich"),
            )
    }

    @Test
    fun refreshDeliversTheServersCustomValuesWhileAChosenSetWaitsToUpload() =
        runTest {
            db.userDataDatabaseQueries.insertPreferences(json.encodeToString(TestFixtures.preferences()))
            repository.updatePreferences(PreferencesUpdate(nutrientReferenceSet = PreferencesUpdate.NutrientReferenceSet.custom))
            serverWithCustomValues(mapOf("vitaminD" to 20.0, "iron" to 16.0))

            repository.refresh()

            assertEquals("custom", cached()?.nutrientReferenceSet)
            assertEquals(mapOf("vitaminD" to 20.0, "iron" to 16.0), cached()?.customNutrientReferences)
            assertEquals("Europe/Zurich", cached()?.timeZone)
        }

    @Test
    fun refreshKeepsQueuedCustomValuesOverTheServers() =
        runTest {
            repository.updatePreferences(PreferencesUpdate(customNutrientReferences = mapOf("zinc" to 12.0)))
            serverWithCustomValues(mapOf("vitaminD" to 20.0))

            repository.refresh()

            assertEquals(mapOf("zinc" to 12.0), cached()?.customNutrientReferences)
            assertEquals("ch", cached()?.nutrientReferenceSet)
        }

    @Test
    fun refreshKeepsAQueuedClearOfTheCustomValues() =
        runTest {
            repository.updatePreferences(PreferencesUpdate(), cleared = setOf(PreferencesField.CUSTOM_NUTRIENT_REFERENCES))
            serverWithCustomValues(mapOf("vitaminD" to 20.0))

            repository.refresh()

            assertNull(cached()?.customNutrientReferences)
        }

    @Test
    fun refreshReplaysQueuedEditsInTheOrderTheyWereMade() =
        runTest {
            repository.updatePreferences(PreferencesUpdate(nutrientReferenceSet = PreferencesUpdate.NutrientReferenceSet.custom))
            repository.updatePreferences(PreferencesUpdate(nutrientReferenceSet = PreferencesUpdate.NutrientReferenceSet.us))
            serverWithCustomValues(mapOf("vitaminD" to 20.0))

            repository.refresh()

            assertEquals("us", cached()?.nutrientReferenceSet)
        }

    @Test
    fun aCustomValueAddedAfterTheUpgradeKeepsTheOnesSetOnTheWeb() =
        runTest {
            db.userDataDatabaseQueries.insertPreferences(json.encodeToString(TestFixtures.preferences()))
            repository.updatePreferences(PreferencesUpdate(nutrientReferenceSet = PreferencesUpdate.NutrientReferenceSet.custom))
            serverWithCustomValues(mapOf("vitaminD" to 20.0, "iron" to 16.0))
            repository.refresh()

            val seeded =
                repository
                    .preferences()
                    .first()
                    ?.customNutrientReferences
                    .orEmpty()
            repository.updatePreferences(PreferencesUpdate(customNutrientReferences = seeded + ("zinc" to 12.0)))

            val op = syncQueue.drain().last().operation as SyncOperation.UpdatePreferences
            assertEquals("""{"customNutrientReferences":{"vitaminD":20.0,"iron":16.0,"zinc":12.0}}""", op.body)
        }

    @Test
    fun firstUpdateWithoutCachedPreferencesShowsEveryNutrient() =
        runTest {
            val updated = repository.updatePreferences(PreferencesUpdate(waterGoalMl = 2500))

            assertEquals(EXTENDED_NUTRIENT_KEYS, updated.visibleNutrients)
            assertEquals(EXTENDED_NUTRIENT_KEYS, cached()?.visibleNutrients)
        }

    private fun reopened() = PreferencesRepository(api, db, cacheDb, syncQueue, json, appModeManager(), storage)

    @Test
    fun whatTheAccountMayDoIsKnownAgainAfterARestartWithoutTheServer() =
        runTest {
            refreshWith(ChatCapability(available = true, queue = true))

            assertEquals(true, reopened().chatCapability.value?.queue)
            assertEquals(false, reopened().claudeCapability.value?.available)

            repository.clearClaudeCapability()
            assertNull(reopened().chatCapability.value)
            assertNull(reopened().claudeCapability.value)
        }

    @Test
    fun aSpentBudgetIsNotRememberedAsItMayBeOver() =
        runTest {
            refreshWith(ChatCapability(false, "user_budget_exhausted"))
            assertEquals("user_budget_exhausted", repository.chatCapability.value?.blockedReason)

            assertNull(reopened().chatCapability.value)
            refreshWith(ChatCapability(false, "no_access"))
            assertEquals("no_access", reopened().chatCapability.value?.blockedReason)
        }
}
