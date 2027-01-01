package com.bissbilanz.android

import android.app.Application
import android.content.res.Configuration
import androidx.work.WorkManager
import coil3.ImageLoader
import coil3.PlatformContext
import coil3.SingletonImageLoader
import coil3.network.okhttp.OkHttpNetworkFetcherFactory
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.aitasks.AiTaskDiaryRefresher
import com.bissbilanz.android.aitasks.AiTaskNotificationPreferences
import com.bissbilanz.android.aitasks.AiTaskNotifier
import com.bissbilanz.android.aitasks.AiTaskOutbox
import com.bissbilanz.android.aitasks.AiTaskPollWorker
import com.bissbilanz.android.aitasks.AiTaskReplyAlerts
import com.bissbilanz.android.aitasks.McpConnectionStore
import com.bissbilanz.android.appfunctions.AppFunctionsAccess
import com.bissbilanz.android.bulk.BulkUploadPreferences
import com.bissbilanz.android.bulk.BulkUploadWorker
import com.bissbilanz.android.chat.ChatDataRefresher
import com.bissbilanz.android.chat.ChatOutbox
import com.bissbilanz.android.chat.ChatRunWatcher
import com.bissbilanz.android.fasting.FastingManager
import com.bissbilanz.android.health.HealthExporter
import com.bissbilanz.android.health.HealthImportLedger
import com.bissbilanz.android.health.HealthImportWorker
import com.bissbilanz.android.images.ApiHostAuthInterceptor
import com.bissbilanz.android.images.LocalImageStore
import com.bissbilanz.android.images.LocalImageSweeper
import com.bissbilanz.android.outbox.Outbox
import com.bissbilanz.android.reminders.RescheduleGeneralRemindersWorker
import com.bissbilanz.android.reminders.RescheduleRemindersWorker
import com.bissbilanz.android.sync.RefreshManager
import com.bissbilanz.android.tips.TipStore
import com.bissbilanz.android.training.WorkoutStore
import com.bissbilanz.android.wear.WearStatePublisher
import com.bissbilanz.android.widget.FavoritesWidget
import com.bissbilanz.android.widget.FavoritesWidgetWorker
import com.bissbilanz.android.widget.FoodShortcutPublisher
import com.bissbilanz.android.widget.QuickAddWidget
import com.bissbilanz.android.widget.QuickWeightWidget
import com.bissbilanz.android.widget.WidgetFoodImages
import com.bissbilanz.android.widget.WidgetRefresher
import com.bissbilanz.android.widget.WidgetRolloverWorker
import com.bissbilanz.api.UnauthorizedException
import com.bissbilanz.auth.AuthManager
import com.bissbilanz.auth.AuthState
import com.bissbilanz.cache.LocalDataWiper
import com.bissbilanz.cache.SnapshotStore
import com.bissbilanz.di.sharedModule
import com.bissbilanz.foodpackage.BulkFoodUploader
import com.bissbilanz.foodpackage.BulkUploadStore
import com.bissbilanz.foodpackage.PackageImageStore
import com.bissbilanz.mode.AppMode
import com.bissbilanz.mode.AppModeManager
import com.bissbilanz.recap.RecapArchive
import com.bissbilanz.repository.*
import com.bissbilanz.repository.FoodRepository
import com.bissbilanz.server.ServerConfig
import com.bissbilanz.sync.SyncManager
import com.bissbilanz.util.Failures
import io.sentry.android.core.SentryAndroid
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import kotlinx.datetime.TimeZone
import kotlinx.datetime.todayIn
import okhttp3.OkHttpClient
import org.koin.android.ext.android.get
import org.koin.android.ext.koin.androidContext
import org.koin.core.context.startKoin
import java.io.IOException
import kotlin.time.Clock

class BissbilanzApplication :
    Application(),
    SingletonImageLoader.Factory {
    override fun onCreate() {
        super.onCreate()
        lastLocales = resources.configuration.locales.toLanguageTags()
        lastNightMode = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK

        if (BuildConfig.SENTRY_DSN.isNotBlank()) {
            SentryAndroid.init(this) { options ->
                options.dsn = BuildConfig.SENTRY_DSN
                options.isAnrEnabled = true
                options.isAttachScreenshot = true
                options.isAttachViewHierarchy = true
                options.tracesSampleRate = 0.2
                options.environment = if (BuildConfig.DEBUG) "development" else "production"
                options.setBeforeSend { event, _ ->
                    val throwable = event.throwable
                    val dropped = throwable != null && (throwable.isAuthOrTransient() || throwable.isCoroutineCancellation())
                    if (dropped) null else event
                }
            }
        }

        startKoin {
            androidContext(this@BissbilanzApplication)
            modules(appModule, sharedModule)
        }
        Failures.reporter = get()
        MlKitInit.initialize(this)

        if (BuildConfig.TEST_AUTH_TOKEN.isNotEmpty() && isInstrumentedTest()) {
            val koinForAuth =
                org.koin.java.KoinJavaComponent
                    .getKoin()
            koinForAuth.get<AuthManager>().injectTestToken(BuildConfig.TEST_AUTH_TOKEN)
        }

        // Start sync manager to auto-sync queued writes when connectivity is restored
        val koin =
            org.koin.java.KoinJavaComponent
                .getKoin()

        // Load the persisted app mode before any sync can start, so Local mode is
        // respected from the first connectivity event onwards.
        koin.get<AppModeManager>().initialize()

        val healthExporter = koin.get<HealthExporter>()
        val today = { Clock.System.todayIn(TimeZone.currentSystemDefault()).toString() }

        val wearPublisher = koin.get<WearStatePublisher>()

        // The repositories await their change hooks, and the user's delete or save
        // waits with them. Widgets, Health Connect and the watch follow the local
        // write in the background instead.
        val hookScope = koin.get<CoroutineScope>()
        val hookErrors = koin.get<ErrorReporter>()
        val inBackground: (suspend () -> Unit) -> (suspend () -> Unit) = { block ->
            {
                hookScope.launch {
                    try {
                        block()
                    } catch (e: Exception) {
                        if (e is CancellationException) throw e
                        hookErrors.captureException(e)
                    }
                }
            }
        }

        koin.get<EntryRepository>().onEntryChanged = { days ->
            inBackground {
                refreshDayWidgets()
                days.forEach { healthExporter.exportNutrition(it) }
                wearPublisher.publish()
            }()
        }
        // Counts real food logs (not edits or deletes) toward the usage-gated tips —
        // e.g. nudging a frequent logger toward favorites once they have earned it.
        val tipStore = koin.get<TipStore>()
        koin.get<EntryRepository>().onEntryCreated = {
            tipStore.incrementFoodLogged()
        }
        // Entries logged elsewhere (web, MCP, iOS) arrive via refresh, not
        // onEntryChanged — export the refreshed day so Health Connect follows.
        // In the background, since it may have to ask the server for a recipe first.
        koin.get<EntryRepository>().onEntriesRefreshed = { date ->
            inBackground { healthExporter.exportNutrition(date) }()
            // The widgets only draw today; a refresh of another day leaves them as they are.
            if (date == today()) refreshDayWidgets()
        }
        // Activity calories saved on the day, here or by another device, move its goal
        // when activity goal adjustment is on: the day widgets and the watch draw that goal.
        koin.get<EntryRepository>().onDayPropertiesChanged = { date ->
            if (date == today()) {
                inBackground {
                    refreshGoalWidgets()
                    wearPublisher.publish()
                }()
            }
        }
        koin.get<EntryRepository>().onWaterChanged = { date -> inBackground { healthExporter.exportWater(date) }() }
        // Images live on the file system, so a deleted row leaves its copy behind
        // unless something removes it — and for a Local-mode `file://` image that
        // copy is the only one there is.
        val evictImage: suspend (String) -> Unit = { url ->
            LocalImageStore.evict(this@BissbilanzApplication, url)
        }
        koin.get<FoodRepository>().onImageOrphaned = evictImage
        koin.get<RecipeRepository>().onImageOrphaned = evictImage
        val mcpConnectionStore = koin.get<McpConnectionStore>()
        koin.get<LocalDataWiper>().onWiped = {
            BulkUploadWorker.cancel(this@BissbilanzApplication)
            koin.get<BulkUploadPreferences>().setPaused(false)
            LocalImageStore.clear(this@BissbilanzApplication)
            mcpConnectionStore.clear()
            koin.get<PreferencesRepository>().clearClaudeCapability()
            // First, so nothing of this account goes out or is stored while the rest is cleared.
            koin.get<Outbox>().clear()
            koin.get<ChatRepository>().clear()
            koin.get<AiTaskRepository>().clear()
            koin.get<ChatOutbox>().clear()
            koin.get<ChatRunWatcher>().clear()
            koin.get<ChatDataRefresher>().clear()
            koin.get<SnapshotStore>().clear()
            // Shortcuts and thumbnails were drawn from the data just wiped. The widgets
            // redraw once the logout drops the token (see the signed-in observer below).
            FoodShortcutPublisher.clear(this@BissbilanzApplication)
            WidgetFoodImages.clear(this@BissbilanzApplication)
            // The fasts live in their own store; a running one left behind would come back
            // as a notification after the next boot and upload to whoever signs in next.
            koin.get<FastingManager>().wipe()
            koin.get<WorkoutStore>().wipe()
            koin.get<RecapArchive>().clear()
            koin.get<HealthImportLedger>().clear()
        }
        // A diary entry that points at a food still waiting for its bulk upload sends that food first.
        koin.get<SyncManager>().bulkFoodGate = koin.get<BulkFoodUploader>()
        koin.get<SyncManager>().photoStore = koin.get<PackageImageStore>()

        koin.get<FoodRepository>().onFoodChanged =
            inBackground {
                FavoritesWidgetWorker.enqueue(this@BissbilanzApplication)
                // A renamed or deleted food changes what the quick-add rows and the
                // Assistant's food shortcuts say, so both are republished from here too.
                QuickAddWidget.updateAllWidgets(this@BissbilanzApplication)
                FoodShortcutPublisher.publish(this@BissbilanzApplication)
                // Favourites drive the watch's quick-log list.
                wearPublisher.publish()
            }
        // A food edit rewrites the entries that log it: the days it touched go to Health
        // Connect, and today's figures to the widgets and the watch, as after an entry edit.
        koin.get<FoodRepository>().onEntriesRewritten = { dates ->
            inBackground {
                dates.forEach { healthExporter.exportNutrition(it) }
                if (today() in dates) {
                    refreshDayWidgets()
                    wearPublisher.publish()
                }
            }()
        }
        // Weights logged elsewhere (web, MCP, iOS) arrive via refresh, not onWeightChanged:
        // same consumers, or Health Connect, the widget and the watch all keep showing the
        // last weight entered on this device.
        val publishWeight: suspend (Set<String>) -> Unit = { edited ->
            inBackground {
                QuickWeightWidget.updateAllWidgets(this@BissbilanzApplication)
                healthExporter.exportWeights(edited)
                wearPublisher.publish()
            }()
        }
        koin.get<WeightRepository>().onWeightChanged = publishWeight
        koin.get<WeightRepository>().onWeightRefreshed = publishWeight
        koin.get<SleepRepository>().onSleepChanged = { edited ->
            inBackground { healthExporter.exportSleep(edited) }()
        }

        // Goals and sleep reach the watch through their cached flows: observing those keeps
        // the watch's rings measured against the current goal and its Sleep tab on last
        // night, instead of both waiting for the next food log. The day widgets measure
        // against the same goal.
        val wearScope = koin.get<CoroutineScope>()
        wearScope.launch {
            koin
                .get<GoalsRepository>()
                .goals()
                .distinctUntilChanged()
                .drop(1)
                .collect {
                    wearPublisher.publish()
                    refreshGoalWidgets()
                }
        }
        // Preferences decide the activity goal adjustment the day widgets and the watch
        // apply, and whether a quick-log tile logs straight away or opens the app to ask
        // for a meal.
        wearScope.launch {
            koin
                .get<PreferencesRepository>()
                .preferences()
                .distinctUntilChanged()
                .drop(1)
                .collect {
                    refreshGoalWidgets()
                    FavoritesWidget.updateAllWidgets(this@BissbilanzApplication)
                    QuickAddWidget.updateAllWidgets(this@BissbilanzApplication)
                    wearPublisher.publish()
                }
        }
        // Signing out, signing in and picking Local mode all change whether the widgets
        // may show data at all.
        wearScope.launch {
            combine(koin.get<AuthManager>().authState, koin.get<AppModeManager>().mode) { auth, mode ->
                mode == AppMode.LOCAL || auth !is AuthState.Unauthenticated
            }.distinctUntilChanged()
                .drop(1)
                .collect { WidgetRefresher.refreshAll(this@BissbilanzApplication) }
        }
        WidgetRolloverWorker.schedule(this)
        wearScope.launch {
            koin
                .get<SleepRepository>()
                .entries()
                .map { entries -> entries.maxByOrNull { it.entryDate } }
                .distinctUntilChanged()
                .drop(1)
                .collect { wearPublisher.publish() }
        }

        // Any supplement change can move an alarm: the schedule, the reminder times and
        // the active flag all live on the supplement. This one hook covers create,
        // update, delete and the server refresh (which caches row by row) — the worker's
        // unique work collapses the resulting burst into a single reschedule.
        koin.get<SupplementRepository>().onSupplementsChanged = {
            RescheduleRemindersWorker.enqueue(this@BissbilanzApplication)
        }
        // Same reasoning as the supplement hook above, for general logging reminders.
        koin.get<ReminderRepository>().onRemindersChanged = {
            RescheduleGeneralRemindersWorker.enqueue(this@BissbilanzApplication)
        }
        // Alarms do not survive a reboot, an app update, or an OEM task-killer, so arm
        // them from a known-good state on every start.
        RescheduleRemindersWorker.enqueue(this)
        RescheduleGeneralRemindersWorker.enqueue(this)

        // The assistant dismissing a task is the one AI task outcome the user has to
        // hear about — the meal never got logged. Acknowledgement happens when the list
        // is opened, not when a notification is posted, so repeat suppression is local.
        val aiTaskNotificationPrefs = koin.get<AiTaskNotificationPreferences>()
        koin.get<AiTaskRepository>().onUnreadDismissals = { unread, knownIds ->
            val fresh = aiTaskNotificationPrefs.unnotified(unread.map { it.id })
            val shown =
                fresh.isNotEmpty() &&
                    AiTaskNotifier.showDismissed(
                        this@BissbilanzApplication,
                        unread.filter { it.id in fresh },
                    )
            // Only ids we actually put on screen, and pruned against every id the
            // server returned — pruning against just the unread ones would drop an
            // id a concurrent refresh had already recorded, re-alerting the user.
            aiTaskNotificationPrefs.markNotified(if (shown) fresh else emptyList(), knownIds)
        }
        val replyAlerts = koin.get<AiTaskReplyAlerts>()
        koin.get<AiTaskRepository>().onUnreadReplies = { replyAlerts.announce(it) }
        val diaryRefresher = koin.get<AiTaskDiaryRefresher>()
        koin.get<AiTaskRepository>().onChangedReplies = { diaryRefresher.refresh(it) }
        // Nothing else pulls AI tasks while the app is closed — there is no push
        // channel, and the only other periodic work exists solely for the widgets.
        AiTaskPollWorker.enqueue(this)
        HealthImportWorker.update(this, koin.get())

        val refreshManager = koin.get<RefreshManager>()
        // A conflict means the local row lost to a newer change; pull the server state
        // so the screen stops showing the value that was dropped.
        koin.get<SyncManager>().onConflictResolved = { refreshManager.refreshAll() }
        koin.get<SyncManager>().startNetworkListener {
            refreshManager.refreshAll()
            refreshDayWidgets()
            QuickWeightWidget.updateAllWidgets(this@BissbilanzApplication)
            FavoritesWidgetWorker.enqueue(this@BissbilanzApplication)
        }

        // Chat messages, meals, replies and changes to AI tasks that wait for the server. Both
        // senders have to exist before the outbox starts.
        koin.get<ChatOutbox>()
        koin.get<AiTaskOutbox>()
        koin.get<Outbox>().start()
        // Meals have gone through the outbox since; the class these jobs name is gone.
        WorkManager.getInstance(this).cancelAllWorkByTag("ai_task_upload")

        // Nothing else publishes the launcher/Assistant shortcuts while the app is
        // closed unless the quick-add widget is on a home screen, so seed them once
        // per launch from whatever the cache already holds.
        koin.get<CoroutineScope>().launch {
            FoodShortcutPublisher.publish(this@BissbilanzApplication)
        }

        // Foods imported in bulk that never finished uploading (the app was killed, the phone
        // restarted) continue where they stopped.
        koin.get<CoroutineScope>().launch(Dispatchers.IO) {
            BulkUploadWorker.resumeIfNeeded(
                this@BissbilanzApplication,
                koin.get<BulkUploadStore>(),
                koin.get<BulkUploadPreferences>(),
                koin.get<AppModeManager>(),
            )
        }

        // Nothing else cleans up photos that only exist on the device; start-up is the one moment
        // no form is open, so an abandoned photo can be dropped safely.
        koin.get<CoroutineScope>().launch {
            koin.get<LocalImageSweeper>().sweep()
        }

        // Enables the App Functions while the switch is on and a diary exists, and follows both.
        koin.get<AppFunctionsAccess>().start()
    }

    private var lastLocales = ""
    private var lastNightMode = 0

    /**
     * The widgets draw their labels and ring/placeholder bitmaps once, so a language
     * change (also the in-app picker on API 33+, which reconfigures the process) or a
     * switch between light and dark has to redraw them.
     */
    override fun onConfigurationChanged(newConfig: Configuration) {
        super.onConfigurationChanged(newConfig)
        val locales = newConfig.locales.toLanguageTags()
        val nightMode = newConfig.uiMode and Configuration.UI_MODE_NIGHT_MASK
        if (locales == lastLocales && nightMode == lastNightMode) return
        lastLocales = locales
        lastNightMode = nightMode
        // Through the worker, so it collapses with the LOCALE_CHANGED broadcast that
        // follows a system language change.
        WidgetRolloverWorker.runNow(this)
    }

    private suspend fun refreshGoalWidgets() = WidgetRefresher.refreshGoalWidgets(this)

    /**
     * Every home-screen surface that renders today's log, plus the Assistant shortcuts
     * that rank foods by how often they were logged.
     */
    private suspend fun refreshDayWidgets() {
        WidgetRefresher.refreshDayWidgets(this)
        FoodShortcutPublisher.publish(this)
    }

    /**
     * Coil loads both our own `/uploads/` images and public Open Food Facts
     * product photos. The token is attached by host, never blanket — see
     * [ApiHostAuthInterceptor].
     */
    override fun newImageLoader(context: PlatformContext): ImageLoader {
        val koin =
            org.koin.java.KoinJavaComponent
                .getKoin()
        val authManager = koin.get<AuthManager>()
        val serverConfig = koin.get<ServerConfig>()
        return ImageLoader
            .Builder(context)
            .components {
                add(
                    OkHttpNetworkFetcherFactory(
                        callFactory = {
                            OkHttpClient
                                .Builder()
                                .addInterceptor(
                                    ApiHostAuthInterceptor({ serverConfig.current }) { authManager.getAccessToken() },
                                ).build()
                        },
                    ),
                )
            }.build()
    }

    // A class-presence probe: the ClassNotFoundException is the expected "no".
    private fun isInstrumentedTest(): Boolean = runCatching { Class.forName("androidx.test.InstrumentationRegistry") }.isSuccess
}

private fun Throwable.isAuthOrTransient(): Boolean {
    var current: Throwable? = this
    while (current != null) {
        if (current is UnauthorizedException) return true
        if (current is IOException) return true
        current = current.cause
    }
    return false
}
