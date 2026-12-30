package com.bissbilanz.android.ui.viewmodels

import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.sync.AccountDowngradeController
import com.bissbilanz.android.sync.RefreshManager
import com.bissbilanz.android.training.WorkoutStore
import com.bissbilanz.api.BissbilanzApi
import com.bissbilanz.api.generated.model.PreferencesUpdate
import com.bissbilanz.auth.AuthManager
import com.bissbilanz.cache.LocalDataWiper
import com.bissbilanz.chat.ChatApproval
import com.bissbilanz.migration.AccountDowngrader
import com.bissbilanz.mode.AppMode
import com.bissbilanz.mode.AppModeManager
import com.bissbilanz.repository.GoalsRepository
import com.bissbilanz.repository.PreferencesRepository
import com.bissbilanz.storage.KeyValueStore
import com.bissbilanz.sync.SyncManager
import com.bissbilanz.util.PreferencesField
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.coVerifyOrder
import io.mockk.every
import io.mockk.mockk
import io.mockk.verify
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import kotlin.test.AfterTest
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

@OptIn(ExperimentalCoroutinesApi::class)
class SettingsViewModelTest {
    private class InMemoryKeyValueStore : KeyValueStore {
        private val values = mutableMapOf<String, String>()

        override fun save(
            key: String,
            value: String,
        ) {
            values[key] = value
        }

        override fun load(key: String): String? = values[key]

        override fun delete(key: String) {
            values.remove(key)
        }
    }

    private val testDispatcher = UnconfinedTestDispatcher()
    private lateinit var authManager: AuthManager
    private lateinit var goalsRepo: GoalsRepository
    private lateinit var prefsRepo: PreferencesRepository
    private lateinit var api: BissbilanzApi
    private lateinit var refreshManager: RefreshManager
    private lateinit var errorReporter: ErrorReporter
    private lateinit var appModeManager: AppModeManager
    private lateinit var localDataWiper: LocalDataWiper
    private lateinit var accountDowngrader: AccountDowngrader
    private lateinit var syncManager: SyncManager
    private lateinit var workoutStore: WorkoutStore

    @BeforeTest
    fun setup() {
        Dispatchers.setMain(testDispatcher)
        authManager = mockk(relaxed = true)
        api = mockk(relaxed = true)
        refreshManager = mockk(relaxed = true)
        errorReporter = mockk(relaxed = true)
        appModeManager = AppModeManager(InMemoryKeyValueStore())
        localDataWiper = mockk(relaxed = true)
        accountDowngrader = mockk(relaxed = true)
        syncManager =
            mockk(relaxed = true) {
                coEvery { withSyncPaused(any()) } coAnswers { firstArg<suspend () -> Unit>().invoke() }
            }
        workoutStore = mockk(relaxed = true) { coEvery { handOver(any()) } returns true }
        goalsRepo =
            mockk(relaxed = true) {
                every { goals() } returns MutableStateFlow(null)
            }
        prefsRepo =
            mockk(relaxed = true) {
                every { preferences() } returns MutableStateFlow(null)
            }
    }

    @AfterTest
    fun tearDown() {
        Dispatchers.resetMain()
    }

    private fun createViewModel() =
        SettingsViewModel(
            authManager,
            goalsRepo,
            prefsRepo,
            api,
            refreshManager,
            errorReporter,
            appModeManager,
            localDataWiper,
            syncManager,
            AccountDowngradeController(
                accountDowngrader = accountDowngrader,
                syncManager = syncManager,
                errorReporter = errorReporter,
                scope = CoroutineScope(testDispatcher),
                mcpConnectionStore = mockk(relaxed = true),
                preferencesRepository = mockk(relaxed = true),
                movedFromServer = mockk(relaxed = true),
                serverConfig = mockk(relaxed = true),
            ),
            workoutStore,
        )

    @Test
    fun modeFlowExposesAppModeManagerMode() =
        runTest {
            appModeManager.setMode(AppMode.LOCAL)

            val viewModel = createViewModel()

            assertEquals(AppMode.LOCAL, viewModel.mode.value)
        }

    @Test
    fun loadDataFetchesMealTypesWhenSynced() =
        runTest {
            appModeManager.setMode(AppMode.SYNCED)

            createViewModel()

            coVerify(atLeast = 1) { api.getMealTypes() }
        }

    @Test
    fun loadDataSurvivesOfflineRefreshes() =
        runTest {
            appModeManager.setMode(AppMode.SYNCED)
            coEvery { goalsRepo.refresh() } throws java.io.IOException("offline")
            coEvery { prefsRepo.refresh() } throws java.io.IOException("offline")

            createViewModel()

            coVerify(exactly = 2) { errorReporter.captureException(any()) }
            coVerify(atLeast = 1) { api.getMealTypes() }
        }

    @Test
    fun loadDataSkipsMealTypesInLocalMode() =
        runTest {
            appModeManager.setMode(AppMode.LOCAL)

            createViewModel()

            coVerify(exactly = 0) { api.getMealTypes() }
        }

    /**
     * "Not set" is a clear, not "leave it alone". `PreferencesUpdate` encodes both as
     * null and the shared Json omits nulls, so without the explicit clear the picker
     * moved and then snapped back to the old value on the next visit.
     */
    @Test
    fun choosingNotSetForBiologicalSexAnnouncesAnExplicitClear() =
        runTest {
            val viewModel = createViewModel()

            viewModel.updateBiologicalSex(null)

            coVerify {
                prefsRepo.updatePreferences(any(), setOf(PreferencesField.BIOLOGICAL_SEX))
            }
        }

    @Test
    fun choosingAConcreteBiologicalSexClearsNothing() =
        runTest {
            val viewModel = createViewModel()

            viewModel.updateBiologicalSex(PreferencesUpdate.BiologicalSex.female)

            coVerify { prefsRepo.updatePreferences(any(), emptySet()) }
        }

    @Test
    fun choosingTheTodayFigureSendsOnlyThatField() =
        runTest {
            val viewModel = createViewModel()

            viewModel.updateTodayHeroFigure(PreferencesUpdate.TodayHeroFigure.budget)

            coVerify {
                prefsRepo.updatePreferences(
                    PreferencesUpdate(todayHeroFigure = PreferencesUpdate.TodayHeroFigure.budget),
                    emptySet(),
                )
            }
        }

    @Test
    fun aChatApprovalSendsOnlyThatField() =
        runTest {
            val viewModel = createViewModel()

            viewModel.setChatApproval(ChatApproval.LIBRARY_CHANGES, true)

            coVerify(exactly = 1) { prefsRepo.updatePreferences(PreferencesUpdate(chatAutoApproveLibraryChanges = true), emptySet()) }
        }

    @Test
    fun choosingAReferenceSetSendsOnlyThatField() =
        runTest {
            val viewModel = createViewModel()

            viewModel.updateNutrientReferenceSet(PreferencesUpdate.NutrientReferenceSet.ch)

            coVerify {
                prefsRepo.updatePreferences(
                    PreferencesUpdate(nutrientReferenceSet = PreferencesUpdate.NutrientReferenceSet.ch),
                    emptySet(),
                )
            }
        }

    @Test
    fun savingCustomReferencesSendsTheWholeMap() =
        runTest {
            val viewModel = createViewModel()

            assertTrue(viewModel.saveCustomNutrientReferences(mapOf("vitaminD" to 20.0)))

            coVerify {
                prefsRepo.updatePreferences(PreferencesUpdate(customNutrientReferences = mapOf("vitaminD" to 20.0)), emptySet())
            }
        }

    @Test
    fun savingNoCustomReferencesClearsThem() =
        runTest {
            val viewModel = createViewModel()

            assertTrue(viewModel.saveCustomNutrientReferences(null))

            coVerify {
                prefsRepo.updatePreferences(PreferencesUpdate(), setOf(PreferencesField.CUSTOM_NUTRIENT_REFERENCES))
            }
        }

    @Test
    fun aFailedCustomReferencesSaveIsReportedAndAnsweredWithFalse() =
        runTest {
            val failure = IllegalStateException("disk full")
            coEvery { prefsRepo.updatePreferences(any(), any()) } throws failure
            val viewModel = createViewModel()

            assertFalse(viewModel.saveCustomNutrientReferences(mapOf("vitaminD" to 20.0)))

            verify { errorReporter.captureException(failure) }
            assertNull(viewModel.snackbarMessage.value)
        }

    @Test
    fun theCustomEditorWaitsForThePreferencesToLoad() =
        runTest {
            val loaded = CompletableDeferred<Unit>()
            coEvery { prefsRepo.refresh() } coAnswers { loaded.await() }
            val viewModel = createViewModel()

            val waiting = launch { viewModel.awaitPreferencesRefresh() }
            runCurrent()
            assertFalse(waiting.isCompleted)
            loaded.complete(Unit)
            waiting.join()

            assertTrue(waiting.isCompleted)
        }

    @Test
    fun theCustomEditorOpensWhenThePreferencesCannotLoad() =
        runTest {
            coEvery { prefsRepo.refresh() } throws java.io.IOException("offline")
            val viewModel = createViewModel()

            viewModel.awaitPreferencesRefresh()

            verify { errorReporter.captureException(any<java.io.IOException>()) }
        }

    @Test
    fun logoutClearsAuthAndMode() =
        runTest {
            appModeManager.setMode(AppMode.SYNCED)

            val viewModel = createViewModel()
            viewModel.logout()

            verify(exactly = 1) { authManager.logout() }
            assertNull(appModeManager.mode.value)
        }

    @Test
    fun logoutWipesLocalDataBeforeClearingAuth() =
        runTest {
            appModeManager.setMode(AppMode.SYNCED)

            val viewModel = createViewModel()
            viewModel.logout()

            // The wipe must complete before the auth state flips (and the UI leaves).
            coVerifyOrder {
                localDataWiper.wipeAll()
                authManager.logout()
            }
            assertNull(appModeManager.mode.value)
        }

    @Test
    fun logoutAsksBeforeItDropsAWorkoutTheServerDoesNotHave() =
        runTest {
            appModeManager.setMode(AppMode.SYNCED)
            coEvery { workoutStore.handOver(any()) } coAnswers {
                firstArg<suspend () -> Unit>().invoke()
                false
            }

            val viewModel = createViewModel()
            viewModel.logout()

            coVerify(exactly = 1) { syncManager.syncPendingQueue() }
            assertTrue(viewModel.unsentWorkout.value)
            assertFalse(viewModel.signingOut.value)
            coVerify(exactly = 0) { localDataWiper.wipeAll() }
            verify(exactly = 0) { authManager.logout() }

            viewModel.logout(discardWorkout = true)

            assertFalse(viewModel.unsentWorkout.value)
            coVerify(exactly = 1) { localDataWiper.wipeAll() }
            verify(exactly = 1) { authManager.logout() }
        }

    @Test
    fun logoutStillClearsAuthWhenTheWipeFails() =
        runTest {
            appModeManager.setMode(AppMode.SYNCED)
            coEvery { localDataWiper.wipeAll() } throws RuntimeException("disk error")

            val viewModel = createViewModel()
            viewModel.logout()

            verify(exactly = 1) { authManager.logout() }
            assertNull(appModeManager.mode.value)
        }
}
