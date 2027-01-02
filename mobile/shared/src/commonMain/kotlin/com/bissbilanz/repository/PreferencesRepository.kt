package com.bissbilanz.repository

import app.cash.sqldelight.coroutines.asFlow
import app.cash.sqldelight.coroutines.mapToOneOrNull
import com.bissbilanz.api.BissbilanzApi
import com.bissbilanz.api.generated.model.ChatCapability
import com.bissbilanz.api.generated.model.ClaudeCapability
import com.bissbilanz.api.generated.model.Preferences
import com.bissbilanz.api.generated.model.PreferencesUpdate
import com.bissbilanz.cache.BissbilanzDatabase
import com.bissbilanz.chat.ChatBlock
import com.bissbilanz.chat.ChatProblems
import com.bissbilanz.foodpackage.EXTENDED_NUTRIENT_KEYS
import com.bissbilanz.mode.AppModeManager
import com.bissbilanz.storage.KeyValueStore
import com.bissbilanz.sync.SyncOperation
import com.bissbilanz.sync.SyncQueue
import com.bissbilanz.userdata.UserDataDatabase
import com.bissbilanz.util.PreferencesField
import com.bissbilanz.util.aiUnlock
import com.bissbilanz.util.decodeOrNull
import com.bissbilanz.util.decodePreferencesOrNull
import com.bissbilanz.util.jsonKeys
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.IO
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.withContext
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlin.time.Clock

class PreferencesRepository(
    private val api: BissbilanzApi,
    private val db: UserDataDatabase,
    private val cacheDb: BissbilanzDatabase,
    private val syncQueue: SyncQueue,
    private val json: Json,
    private val appModeManager: AppModeManager,
    private val storage: KeyValueStore,
) {
    fun preferences(): Flow<Preferences?> =
        db.userDataDatabaseQueries
            .selectPreferences()
            .asFlow()
            .mapToOneOrNull(Dispatchers.IO)
            .map { cached ->
                cached?.let {
                    json.decodePreferencesOrNull(it.jsonData) ?: run {
                        withContext(Dispatchers.IO) { db.userDataDatabaseQueries.deletePreferences() }
                        null
                    }
                }
            }

    private val _claudeCapability = MutableStateFlow(remembered<ClaudeCapability>(KEY_CLAUDE_CAPABILITY))

    /**
     * Whether server-side Claude can run for this account. Only the preferences GET
     * carries it; the last answer is kept, so that a meal can be sent off without the
     * server. Null means unknown and is treated as unavailable.
     */
    val claudeCapability: StateFlow<ClaudeCapability?> = _claudeCapability.asStateFlow()

    private val _chatCapability =
        MutableStateFlow(remembered<ChatCapability>(KEY_CHAT_CAPABILITY)?.takeUnless { ChatProblems.block(it) in PASSING_BLOCKS })

    /**
     * Whether the assistant chat takes a message now. The preferences GET carries it, and so do
     * the chat's own responses ([updateChatCapability]). The last answer is kept, except that a
     * budget was spent, which may be over; null means unknown.
     */
    val chatCapability: StateFlow<ChatCapability?> = _chatCapability.asStateFlow()

    private val aiUnlockPending = MutableStateFlow(storage.load(KEY_AI_UNLOCK_PENDING) != null)

    /** Whether Today says that the assistant was enabled for this account (see [aiUnlock]). */
    val aiUnlocked: Flow<Boolean> =
        combine(aiUnlockPending, _chatCapability) { pending, capability -> aiUnlock(pending, capability).visible }

    /** The note was put away, or the chat opened with access. */
    fun settleAiUnlock() = keepAiUnlockPending(false)

    private fun keepAiUnlockPending(pending: Boolean) {
        if (aiUnlockPending.value == pending) return
        aiUnlockPending.value = pending
        if (pending) storage.save(KEY_AI_UNLOCK_PENDING, "true") else storage.delete(KEY_AI_UNLOCK_PENDING)
    }

    private fun adoptChatCapability(capability: ChatCapability) {
        keepAiUnlockPending(aiUnlock(aiUnlockPending.value, capability).pending)
        _chatCapability.value = capability
        storage.save(KEY_CHAT_CAPABILITY, json.encodeToString(capability))
    }

    private inline fun <reified T> remembered(key: String): T? =
        if (appModeManager.isLocal) null else storage.load(key)?.let { json.decodeOrNull<T>(it) }

    private fun adoptCapabilities(claude: ClaudeCapability?) {
        _claudeCapability.value = claude
        if (claude == null) storage.delete(KEY_CLAUDE_CAPABILITY) else storage.save(KEY_CLAUDE_CAPABILITY, json.encodeToString(claude))
        claude?.chat?.let(::adoptChatCapability)
    }

    /**
     * [generation] is [accountGeneration] from before the request that carried [capability]: an
     * answer that lands after a sign-out or account switch belongs to the previous account.
     */
    fun updateChatCapability(
        capability: ChatCapability,
        generation: Int,
    ) {
        if (appModeManager.isLocal || generation != accountGeneration) return
        adoptChatCapability(capability)
    }

    var accountGeneration = 0
        private set

    /**
     * Called on sign-out and account switches so one account's capability never shows for
     * the next. A refresh already in flight belongs to the previous account and is dropped
     * when it lands.
     */
    fun clearClaudeCapability() {
        accountGeneration++
        _claudeCapability.value = null
        _chatCapability.value = null
        storage.delete(KEY_CLAUDE_CAPABILITY)
        storage.delete(KEY_CHAT_CAPABILITY)
        keepAiUnlockPending(false)
    }

    suspend fun refresh() {
        if (appModeManager.isLocal) {
            _claudeCapability.value = null
            _chatCapability.value = null
            return
        }
        val generation = accountGeneration
        val response = api.getPreferencesResponse()
        if (generation != accountGeneration) return
        adoptCapabilities(response.claude)
        // Edits still waiting to upload are newer than what the server holds: they are replayed
        // on top of it, so a pending edit of one setting does not hold back the server's others.
        val pending = pendingUpdates()
        val merged = pending.fold(response.preferences) { prefs, (update, cleared) -> applyUpdate(prefs, update, cleared) }
        withContext(Dispatchers.IO) { cachePreferences(merged) }
    }

    private suspend fun pendingUpdates(): List<Pair<PreferencesUpdate, Set<PreferencesField>>> =
        syncQueue
            .all()
            .filter { it.failedAt == null }
            .mapNotNull { it.operation as? SyncOperation.UpdatePreferences }
            .map { op ->
                json.decodeFromString<PreferencesUpdate>(op.body) to
                    op.clearedKeys.mapNotNull { key -> PreferencesField.entries.firstOrNull { it.jsonKey == key } }.toSet()
            }

    /**
     * Reports the device's IANA timezone to the server so server-side analytics/MCP
     * bucket days/hours in the user's local tz. Only updates when it differs from the
     * stored value (loop guard); compares against the authoritative server value.
     */
    suspend fun reportTimeZone(deviceTimeZone: String) {
        if (appModeManager.isLocal) return
        val generation = accountGeneration
        val response = api.getPreferencesResponse()
        if (generation != accountGeneration) return
        adoptCapabilities(response.claude)
        val current = response.preferences
        if (current.timeZone == deviceTimeZone) return
        updatePreferences(PreferencesUpdate(timeZone = deviceTimeZone))
    }

    /**
     * [cleared] names the settings the user reset to "not set". [PreferencesUpdate]
     * encodes both "unchanged" and "cleared" as null, so without it choosing the empty
     * option is silently dropped on the wire and in the cache. See
     * `com.bissbilanz.util.PartialUpdate`.
     */
    suspend fun updatePreferences(
        update: PreferencesUpdate,
        cleared: Set<PreferencesField> = emptySet(),
    ): Preferences {
        val cached = db.userDataDatabaseQueries.selectPreferences().executeAsOneOrNull()
        val current =
            cached?.let {
                json.decodePreferencesOrNull(it.jsonData) ?: run {
                    withContext(Dispatchers.IO) { db.userDataDatabaseQueries.deletePreferences() }
                    null
                }
            } ?: Preferences(
                showChartWidget = true,
                showFavoritesWidget = true,
                showSupplementsWidget = true,
                showWeightWidget = true,
                showMealBreakdownWidget = true,
                showTopFoodsWidget = true,
                showSleepWidget = true,
                showFastingWidget = true,
                showDayPropertiesWidget = true,
                showWaterWidget = true,
                showActivityWidget = true,
                showNotesWidget = true,
                showRecipeSuggestionsWidget = true,
                widgetOrder = emptyList(),
                mealOrder = emptyList(),
                startPage = "dashboard",
                favoriteTapAction = "instant",
                favoriteMealAssignmentMode = "time_based",
                favoriteMealTimeframes = emptyList(),
                visibleNutrients = EXTENDED_NUTRIENT_KEYS,
                waterGoalMl = 2000,
                locale = null,
                timeZone = "UTC",
                activityGoalAdjustment = false,
                activityCreditPercent = 50,
                aiTaskProcessor = Preferences.AiTaskProcessor.assistant,
                aiTaskAutoLog = false,
            )
        val updated = applyUpdate(current, update, cleared)
        withContext(Dispatchers.IO) { cachePreferences(updated) }
        syncQueue.enqueue(SyncOperation.UpdatePreferences(json.encodeToString(update), cleared.jsonKeys()))
        return updated
    }

    private fun cachePreferences(prefs: Preferences) {
        db.userDataDatabaseQueries.insertPreferences(
            jsonData = json.encodeToString(prefs),
        )
        // SyncMeta lives in the cache database; written after the user-data write.
        cacheDb.bissbilanzDatabaseQueries.upsertSyncMeta(
            entityType = "preferences",
            lastSyncedAt = Clock.System.now().toString(),
        )
    }

    private fun applyUpdate(
        current: Preferences,
        update: PreferencesUpdate,
        cleared: Set<PreferencesField>,
    ): Preferences =
        current.copy(
            showChartWidget = update.showChartWidget ?: current.showChartWidget,
            showFavoritesWidget = update.showFavoritesWidget ?: current.showFavoritesWidget,
            showSupplementsWidget = update.showSupplementsWidget ?: current.showSupplementsWidget,
            showWeightWidget = update.showWeightWidget ?: current.showWeightWidget,
            showMealBreakdownWidget = update.showMealBreakdownWidget ?: current.showMealBreakdownWidget,
            showTopFoodsWidget = update.showTopFoodsWidget ?: current.showTopFoodsWidget,
            showSleepWidget = update.showSleepWidget ?: current.showSleepWidget,
            showFastingWidget = update.showFastingWidget ?: current.showFastingWidget,
            showDayPropertiesWidget = update.showDayPropertiesWidget ?: current.showDayPropertiesWidget,
            showWaterWidget = update.showWaterWidget ?: update.showDayPropertiesWidget ?: current.showWaterWidget,
            showActivityWidget = update.showActivityWidget ?: update.showDayPropertiesWidget ?: current.showActivityWidget,
            showNotesWidget = update.showNotesWidget ?: update.showDayPropertiesWidget ?: current.showNotesWidget,
            showRecipeSuggestionsWidget = update.showRecipeSuggestionsWidget ?: current.showRecipeSuggestionsWidget,
            showRatingPromptWidget = update.showRatingPromptWidget ?: current.showRatingPromptWidget,
            widgetOrder = update.widgetOrder?.map { it.value } ?: current.widgetOrder,
            mealOrder = update.mealOrder ?: current.mealOrder,
            startPage = update.startPage?.value ?: current.startPage,
            favoriteTapAction = update.favoriteTapAction?.value ?: current.favoriteTapAction,
            favoriteMealAssignmentMode = update.favoriteMealAssignmentMode?.value ?: current.favoriteMealAssignmentMode,
            favoriteMealTimeframes = current.favoriteMealTimeframes,
            visibleNutrients = update.visibleNutrients ?: current.visibleNutrients,
            locale = update.locale?.value ?: current.locale,
            timeZone = update.timeZone ?: current.timeZone,
            waterGoalMl = update.waterGoalMl ?: current.waterGoalMl,
            activityGoalAdjustment = update.activityGoalAdjustment ?: current.activityGoalAdjustment,
            activityCreditPercent = update.activityCreditPercent ?: current.activityCreditPercent,
            todayHeroFigure = update.todayHeroFigure?.value ?: current.todayHeroFigure,
            nutrientReferenceSet = update.nutrientReferenceSet?.value ?: current.nutrientReferenceSet,
            customNutrientReferences =
                if (PreferencesField.CUSTOM_NUTRIENT_REFERENCES in cleared) {
                    null
                } else {
                    update.customNutrientReferences ?: current.customNutrientReferences
                },
            aiTaskProcessor =
                update.aiTaskProcessor?.let {
                    when (it) {
                        PreferencesUpdate.AiTaskProcessor.assistant -> Preferences.AiTaskProcessor.assistant
                        PreferencesUpdate.AiTaskProcessor.device -> Preferences.AiTaskProcessor.device
                        PreferencesUpdate.AiTaskProcessor.claude -> Preferences.AiTaskProcessor.assistant
                    }
                } ?: current.aiTaskProcessor,
            aiTaskProcessorKind = update.aiTaskProcessor?.value ?: current.aiTaskProcessorKind,
            aiTaskAutoLog = update.aiTaskAutoLog ?: current.aiTaskAutoLog,
            chatAutoApproveAll = update.chatAutoApproveAll ?: current.chatAutoApproveAll,
            chatAutoApproveDiaryDeletes = update.chatAutoApproveDiaryDeletes ?: current.chatAutoApproveDiaryDeletes,
            chatAutoApproveLibraryDeletes = update.chatAutoApproveLibraryDeletes ?: current.chatAutoApproveLibraryDeletes,
            chatAutoApproveLibraryChanges = update.chatAutoApproveLibraryChanges ?: current.chatAutoApproveLibraryChanges,
            chatAutoApproveBulkChanges = update.chatAutoApproveBulkChanges ?: current.chatAutoApproveBulkChanges,
            chatAutoApprovePreferences = update.chatAutoApprovePreferences ?: current.chatAutoApprovePreferences,
            biologicalSex =
                if (PreferencesField.BIOLOGICAL_SEX in cleared) {
                    null
                } else {
                    update.biologicalSex?.let {
                        when (it) {
                            PreferencesUpdate.BiologicalSex.male -> Preferences.BiologicalSex.male
                            PreferencesUpdate.BiologicalSex.female -> Preferences.BiologicalSex.female
                        }
                    } ?: current.biologicalSex
                },
            trainingEnabled = update.trainingEnabled ?: current.trainingEnabled,
            showTrainingWidget = update.showTrainingWidget ?: current.showTrainingWidget,
            effortPrompt = update.effortPrompt?.value ?: current.effortPrompt,
            effortScale = update.effortScale?.value ?: current.effortScale,
            hiddenMuscles = update.hiddenMuscles ?: current.hiddenMuscles,
            trainingNotes = update.trainingNotes?.map { it.value } ?: current.trainingNotes,
            maxHeartRate = update.maxHeartRate ?: current.maxHeartRate,
            maxHeartRateSource = update.maxHeartRateSource?.value ?: current.maxHeartRateSource,
        )

    private companion object {
        const val KEY_AI_UNLOCK_PENDING = "ai_unlock_pending"
        const val KEY_CLAUDE_CAPABILITY = "claude_capability"
        const val KEY_CHAT_CAPABILITY = "chat_capability"
        val PASSING_BLOCKS = setOf(ChatBlock.USER_BUDGET, ChatBlock.GLOBAL_BUDGET)
    }
}
