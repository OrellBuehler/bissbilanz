package com.bissbilanz.android.ui.viewmodels

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.R
import com.bissbilanz.android.sync.AccountDowngradeController
import com.bissbilanz.android.sync.RefreshManager
import com.bissbilanz.android.training.WorkoutStore
import com.bissbilanz.api.BissbilanzApi
import com.bissbilanz.api.generated.model.ChatCapability
import com.bissbilanz.api.generated.model.ClaudeCapability
import com.bissbilanz.api.generated.model.Preferences
import com.bissbilanz.auth.AuthManager
import com.bissbilanz.cache.LocalDataWiper
import com.bissbilanz.chat.ChatApproval
import com.bissbilanz.chat.ChatApprovals
import com.bissbilanz.mode.AppMode
import com.bissbilanz.mode.AppModeManager
import com.bissbilanz.model.Goals
import com.bissbilanz.model.MealType
import com.bissbilanz.model.MealTypeCreate
import com.bissbilanz.model.PreferencesUpdate
import com.bissbilanz.repository.GoalsRepository
import com.bissbilanz.repository.PreferencesRepository
import com.bissbilanz.sync.SyncManager
import com.bissbilanz.util.PreferencesField
import kotlinx.coroutines.Job
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import kotlin.time.Duration.Companion.seconds
import com.bissbilanz.api.generated.model.PreferencesUpdate as GenPreferencesUpdate

class SettingsViewModel(
    private val authManager: AuthManager,
    private val goalsRepo: GoalsRepository,
    private val prefsRepo: PreferencesRepository,
    private val api: BissbilanzApi,
    private val refreshManager: RefreshManager,
    private val errorReporter: ErrorReporter,
    private val appModeManager: AppModeManager,
    private val localDataWiper: LocalDataWiper,
    private val syncManager: SyncManager,
    private val downgradeController: AccountDowngradeController,
    private val workoutStore: WorkoutStore,
) : ViewModel() {
    val mode: StateFlow<AppMode?> = appModeManager.mode

    val goals: StateFlow<Goals?> =
        goalsRepo
            .goals()
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), null)

    val prefs: StateFlow<Preferences?> =
        prefsRepo
            .preferences()
            .stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), null)

    val claudeCapability: StateFlow<ClaudeCapability?> = prefsRepo.claudeCapability
    val chatCapability: StateFlow<ChatCapability?> = prefsRepo.chatCapability

    private val _customMealTypes = MutableStateFlow<List<MealType>>(emptyList())
    val customMealTypes: StateFlow<List<MealType>> = _customMealTypes.asStateFlow()

    /**
     * Localized snackbar messages, as string resources the screen resolves — a
     * ViewModel has no Context, and the app-language override only reaches an activity
     * context below API 33, so resolving here would leak the system locale.
     */
    private val _snackbarMessage = MutableStateFlow<UiMessage?>(null)
    val snackbarMessage: StateFlow<UiMessage?> = _snackbarMessage.asStateFlow()

    private var preferencesRefresh: Job? = null

    init {
        loadData()
    }

    fun loadData() {
        // Offline or a dead session: keep showing the cached goals and preferences.
        preferencesRefresh = viewModelScope.launch { refreshCatching { prefsRepo.refresh() } }
        viewModelScope.launch {
            refreshCatching { goalsRepo.refresh() }
            // Custom meal types are server-only; the management UI is hidden in Local mode.
            if (!appModeManager.isLocal) {
                try {
                    val response = api.getMealTypes()
                    _customMealTypes.value = response.mealTypes
                } catch (e: Exception) {
                    if (e is kotlinx.coroutines.CancellationException) throw e
                    errorReporter.captureException(e)
                }
            }
        }
    }

    private suspend fun refreshCatching(block: suspend () -> Unit) {
        try {
            block()
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            errorReporter.captureException(e)
        }
    }

    suspend fun refreshAll() {
        refreshManager.refreshAll()
    }

    fun setGoals(goals: Goals) {
        viewModelScope.launch {
            try {
                goalsRepo.setGoals(goals)
                _snackbarMessage.value = UiMessage(R.string.settings_goals_updated)
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                errorReporter.captureException(e)
                _snackbarMessage.value = UiMessage(R.string.settings_goals_update_failed)
            }
        }
    }

    fun updatePreference(update: PreferencesUpdate) {
        viewModelScope.launch {
            try {
                prefsRepo.updatePreferences(update)
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                errorReporter.captureException(e)
                _snackbarMessage.value = UiMessage(R.string.settings_preference_update_failed)
            }
        }
    }

    fun updateFavoriteMealAssignmentMode(mode: GenPreferencesUpdate.FavoriteMealAssignmentMode) {
        viewModelScope.launch {
            try {
                prefsRepo.updatePreferences(PreferencesUpdate(favoriteMealAssignmentMode = mode))
                _snackbarMessage.value = UiMessage(R.string.settings_meal_assignment_updated)
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                errorReporter.captureException(e)
                _snackbarMessage.value = UiMessage(R.string.settings_preference_update_failed)
            }
        }
    }

    /**
     * A `null` [value] is the "Not set" option. It is announced as an explicit clear so
     * it survives the wire and the local cache — `PreferencesUpdate` encodes both
     * "unchanged" and "cleared" as null, and the shared Json omits nulls.
     */
    fun updateBiologicalSex(value: GenPreferencesUpdate.BiologicalSex?) {
        viewModelScope.launch {
            try {
                prefsRepo.updatePreferences(
                    PreferencesUpdate(biologicalSex = value),
                    cleared = if (value == null) setOf(PreferencesField.BIOLOGICAL_SEX) else emptySet(),
                )
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                errorReporter.captureException(e)
                _snackbarMessage.value = UiMessage(R.string.settings_preference_update_failed)
            }
        }
    }

    fun updateTodayHeroFigure(value: GenPreferencesUpdate.TodayHeroFigure) = updatePreference(PreferencesUpdate(todayHeroFigure = value))

    fun updateTrainingEnabled(enabled: Boolean) = updatePreference(PreferencesUpdate(trainingEnabled = enabled))

    fun updateTrainingWidget(shown: Boolean) = updatePreference(PreferencesUpdate(showTrainingWidget = shown))

    fun updateEffortPrompt(value: GenPreferencesUpdate.EffortPrompt) = updatePreference(PreferencesUpdate(effortPrompt = value))

    fun updateEffortScale(value: GenPreferencesUpdate.EffortScale) = updatePreference(PreferencesUpdate(effortScale = value))

    fun updateNutrientReferenceSet(value: GenPreferencesUpdate.NutrientReferenceSet) =
        updatePreference(PreferencesUpdate(nutrientReferenceSet = value))

    suspend fun awaitPreferencesRefresh() {
        preferencesRefresh?.join()
    }

    suspend fun saveCustomNutrientReferences(values: Map<String, Double>?): Boolean =
        viewModelScope
            .async {
                try {
                    prefsRepo.updatePreferences(
                        PreferencesUpdate(customNutrientReferences = values),
                        cleared = if (values == null) setOf(PreferencesField.CUSTOM_NUTRIENT_REFERENCES) else emptySet(),
                    )
                    true
                } catch (e: Exception) {
                    if (e is kotlinx.coroutines.CancellationException) throw e
                    errorReporter.captureException(e)
                    false
                }
            }.await()

    fun updateWaterGoal(ml: Int) {
        viewModelScope.launch {
            try {
                prefsRepo.updatePreferences(PreferencesUpdate(waterGoalMl = ml))
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                errorReporter.captureException(e)
                _snackbarMessage.value = UiMessage(R.string.settings_preference_update_failed)
            }
        }
    }

    fun updateActivityGoalAdjustment(enabled: Boolean) {
        viewModelScope.launch {
            try {
                prefsRepo.updatePreferences(PreferencesUpdate(activityGoalAdjustment = enabled))
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                errorReporter.captureException(e)
                _snackbarMessage.value = UiMessage(R.string.settings_preference_update_failed)
            }
        }
    }

    fun updateActivityCreditPercent(percent: Int) {
        viewModelScope.launch {
            try {
                prefsRepo.updatePreferences(PreferencesUpdate(activityCreditPercent = percent.coerceIn(0, 100)))
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                errorReporter.captureException(e)
                _snackbarMessage.value = UiMessage(R.string.settings_preference_update_failed)
            }
        }
    }

    fun updateAiTaskProcessor(value: GenPreferencesUpdate.AiTaskProcessor) {
        viewModelScope.launch {
            try {
                prefsRepo.updatePreferences(PreferencesUpdate(aiTaskProcessor = value))
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                errorReporter.captureException(e)
                _snackbarMessage.value = UiMessage(R.string.settings_preference_update_failed)
            }
        }
    }

    fun updateAiTaskAutoLog(enabled: Boolean) {
        viewModelScope.launch {
            try {
                prefsRepo.updatePreferences(PreferencesUpdate(aiTaskAutoLog = enabled))
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                errorReporter.captureException(e)
                _snackbarMessage.value = UiMessage(R.string.settings_preference_update_failed)
            }
        }
    }

    fun setChatApproval(
        approval: ChatApproval,
        on: Boolean,
    ) = updatePreference(ChatApprovals.update(approval, on))

    fun updateVisibleNutrients(nutrients: List<String>) {
        viewModelScope.launch {
            try {
                prefsRepo.updatePreferences(PreferencesUpdate(visibleNutrients = nutrients))
                _snackbarMessage.value = UiMessage(R.string.settings_nutrients_updated)
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                errorReporter.captureException(e)
                _snackbarMessage.value = UiMessage(R.string.settings_nutrients_update_failed)
            }
        }
    }

    fun addMealType(name: String) {
        viewModelScope.launch {
            try {
                api.createMealType(MealTypeCreate(name = name, sortOrder = _customMealTypes.value.size))
                val response = api.getMealTypes()
                _customMealTypes.value = response.mealTypes
                _snackbarMessage.value = UiMessage(R.string.settings_meal_type_added)
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                errorReporter.captureException(e)
                _snackbarMessage.value = UiMessage(R.string.settings_meal_type_add_failed)
            }
        }
    }

    private val _signingOut = MutableStateFlow(false)
    val signingOut: StateFlow<Boolean> = _signingOut.asStateFlow()

    /** Signing out stopped because the sets of the running workout are on this device only. */
    private val _unsentWorkout = MutableStateFlow(false)
    val unsentWorkout: StateFlow<Boolean> = _unsentWorkout.asStateFlow()

    fun keepWorkout() {
        _unsentWorkout.value = false
    }

    private suspend fun handOverWorkout(): Boolean =
        try {
            workoutStore.handOver {
                // On its own: a drain that is cut off by the time limit would keep its lock.
                val drain =
                    viewModelScope.launch {
                        syncManager.withSyncPaused { }
                        syncManager.syncPendingQueue()
                    }
                withTimeoutOrNull(HAND_OVER_LIMIT) { drain.join() }
            }
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            errorReporter.captureException(e)
            false
        }

    fun logout(discardWorkout: Boolean = false) {
        if (_signingOut.value) return
        _signingOut.value = true
        _unsentWorkout.value = false
        viewModelScope.launch {
            if (!discardWorkout && !handOverWorkout()) {
                _unsentWorkout.value = true
                _signingOut.value = false
                return@launch
            }
            // Deliberate logout: wipe the local store, sync queue and sync markers
            // BEFORE flipping the auth state. Leftover rows would leak into the next
            // account that signs in on this device (or be re-uploaded as "local data").
            try {
                syncManager.withSyncPaused { localDataWiper.wipeAll() }
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                errorReporter.captureException(e)
            } finally {
                prefsRepo.clearClaudeCapability()
            }
            authManager.logout()
            // Reset the mode so the next start shows the login screen with the mode choice again.
            appModeManager.clear()
            _signingOut.value = false
        }
    }

    private val _exportingData = MutableStateFlow(false)
    val exportingData: StateFlow<Boolean> = _exportingData.asStateFlow()

    private val _exportedFile = MutableStateFlow<java.io.File?>(null)
    val exportedFile: StateFlow<java.io.File?> = _exportedFile.asStateFlow()

    fun exportData(cacheDir: java.io.File) {
        if (_exportingData.value) return
        viewModelScope.launch {
            _exportingData.value = true
            try {
                val bytes = api.exportAccountData()
                val file =
                    kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
                        val dir = java.io.File(cacheDir, "exports").apply { mkdirs() }
                        val date =
                            java.time.LocalDate
                                .now()
                                .toString()
                        java.io.File(dir, "bissbilanz-export-$date.zip").apply { writeBytes(bytes) }
                    }
                _exportedFile.value = file
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                errorReporter.captureException(e)
                _snackbarMessage.value = UiMessage(R.string.settings_export_failed)
            } finally {
                _exportingData.value = false
            }
        }
    }

    fun clearExportedFile() {
        _exportedFile.value = null
    }

    // Owned by the application-scoped controller: the downgrade must outlive
    // this screen, and its state must too.
    val downgradeState: StateFlow<AccountDowngradeController.State> = downgradeController.state

    val runPurpose: StateFlow<AccountDowngradeController.Purpose> = downgradeController.purpose

    fun downgradeToLocal() = downgradeController.start()

    fun moveToAnotherServer(deleteOldAccount: Boolean) = downgradeController.startMove(deleteOldAccount)

    fun resetDowngrade() = downgradeController.reset()

    fun deleteAccount() {
        viewModelScope.launch {
            try {
                api.deleteAccount()
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                errorReporter.captureException(e)
                _snackbarMessage.value = UiMessage(R.string.settings_delete_account_failed)
                return@launch
            }
            // Same teardown as logout: wipe local data before flipping auth state.
            try {
                syncManager.withSyncPaused { localDataWiper.wipeAll() }
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                errorReporter.captureException(e)
            } finally {
                prefsRepo.clearClaudeCapability()
            }
            authManager.logout()
            appModeManager.clear()
        }
    }

    fun clearSnackbar() {
        _snackbarMessage.value = null
    }

    private companion object {
        /** Signing out waits this long for the running workout to reach the server. */
        val HAND_OVER_LIMIT = 10.seconds
    }
}
