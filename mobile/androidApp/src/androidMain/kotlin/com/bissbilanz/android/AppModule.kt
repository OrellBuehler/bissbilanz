package com.bissbilanz.android

import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.aitasks.AiTaskDiaryRefresher
import com.bissbilanz.android.aitasks.AiTaskNotificationPreferences
import com.bissbilanz.android.aitasks.AiTaskOutbox
import com.bissbilanz.android.aitasks.AiTaskReplyAlerts
import com.bissbilanz.android.aitasks.McpConnectionStore
import com.bissbilanz.android.appfunctions.AppFunctionsAccess
import com.bissbilanz.android.appfunctions.BissbilanzAppFunctions
import com.bissbilanz.android.appfunctions.hasDiary
import com.bissbilanz.android.bulk.BulkImportScheduler
import com.bissbilanz.android.bulk.BulkUploadController
import com.bissbilanz.android.bulk.BulkUploadPreferences
import com.bissbilanz.android.bulk.PreferencesBulkImportCheckpoints
import com.bissbilanz.android.chat.ChatDataRefresher
import com.bissbilanz.android.chat.ChatOutbox
import com.bissbilanz.android.chat.ChatPreferences
import com.bissbilanz.android.chat.ChatRunWatcher
import com.bissbilanz.android.chat.ViewedDiaryDay
import com.bissbilanz.android.fasting.FastingManager
import com.bissbilanz.android.fasting.FastingSessionStore
import com.bissbilanz.android.health.HealthConnectService
import com.bissbilanz.android.health.HealthExporter
import com.bissbilanz.android.health.HealthImportLedger
import com.bissbilanz.android.health.HealthImporter
import com.bissbilanz.android.health.HealthNutritionReader
import com.bissbilanz.android.health.HealthSyncPreferences
import com.bissbilanz.android.images.AndroidPackageImageStore
import com.bissbilanz.android.images.FoodImageResolver
import com.bissbilanz.android.images.FoodImageUploader
import com.bissbilanz.android.images.LocalImageSweeper
import com.bissbilanz.android.mealplan.FillMealTypes
import com.bissbilanz.android.mealplan.FillRulesStore
import com.bissbilanz.android.outbox.FileSnapshotStore
import com.bissbilanz.android.outbox.Outbox
import com.bissbilanz.android.outbox.OutboxAlerts
import com.bissbilanz.android.outbox.OutboxNotifier
import com.bissbilanz.android.outbox.OutboxStore
import com.bissbilanz.android.outbox.OutboxWorker
import com.bissbilanz.android.outbox.adoptLegacyMeals
import com.bissbilanz.android.ratings.RatingPromptStore
import com.bissbilanz.android.recap.FileRecapArchive
import com.bissbilanz.android.reminders.ReminderPreferences
import com.bissbilanz.android.reminders.SupplementReminderPreferences
import com.bissbilanz.android.sync.AccountDowngradeController
import com.bissbilanz.android.sync.AndroidLocalPhotoReader
import com.bissbilanz.android.sync.AndroidPhotoLocalizer
import com.bissbilanz.android.sync.RefreshManager
import com.bissbilanz.android.tips.TipStore
import com.bissbilanz.android.training.TrainingAssets
import com.bissbilanz.android.training.WorkoutAlerts
import com.bissbilanz.android.training.WorkoutDraftFile
import com.bissbilanz.android.training.WorkoutStore
import com.bissbilanz.android.ui.AppLanguage
import com.bissbilanz.android.ui.ContentLanguage
import com.bissbilanz.android.ui.viewmodels.AddFoodViewModel
import com.bissbilanz.android.ui.viewmodels.AiTasksViewModel
import com.bissbilanz.android.ui.viewmodels.BalanceViewModel
import com.bissbilanz.android.ui.viewmodels.ChatViewModel
import com.bissbilanz.android.ui.viewmodels.CreateListViewModel
import com.bissbilanz.android.ui.viewmodels.DashboardViewModel
import com.bissbilanz.android.ui.viewmodels.DashboardWidgetsViewModel
import com.bissbilanz.android.ui.viewmodels.DayLogViewModel
import com.bissbilanz.android.ui.viewmodels.EnhanceFoodsViewModel
import com.bissbilanz.android.ui.viewmodels.FavoritesViewModel
import com.bissbilanz.android.ui.viewmodels.FillViewModel
import com.bissbilanz.android.ui.viewmodels.FoodDuplicatesViewModel
import com.bissbilanz.android.ui.viewmodels.FoodPackageViewModel
import com.bissbilanz.android.ui.viewmodels.FoodSearchViewModel
import com.bissbilanz.android.ui.viewmodels.InsightsViewModel
import com.bissbilanz.android.ui.viewmodels.MealPlanViewModel
import com.bissbilanz.android.ui.viewmodels.MigrationViewModel
import com.bissbilanz.android.ui.viewmodels.PlanningViewModel
import com.bissbilanz.android.ui.viewmodels.RatingPromptViewModel
import com.bissbilanz.android.ui.viewmodels.RecapViewModel
import com.bissbilanz.android.ui.viewmodels.RecipeSuggestionsViewModel
import com.bissbilanz.android.ui.viewmodels.RemindersViewModel
import com.bissbilanz.android.ui.viewmodels.ServerViewModel
import com.bissbilanz.android.ui.viewmodels.SettingsViewModel
import com.bissbilanz.android.ui.viewmodels.ShoppingViewModel
import com.bissbilanz.android.ui.viewmodels.SleepViewModel
import com.bissbilanz.android.ui.viewmodels.TrainingViewModel
import com.bissbilanz.android.ui.viewmodels.WeightViewModel
import com.bissbilanz.android.wear.WearStatePublisher
import com.bissbilanz.android.widget.AssistantFoodLogger
import com.bissbilanz.android.widget.widgetsSignedIn
import com.bissbilanz.api.sanitizeClientVersion
import com.bissbilanz.auth.AuthManager
import com.bissbilanz.auth.SecureStorage
import com.bissbilanz.auth.jwtSubject
import com.bissbilanz.cache.DatabaseDriverFactory
import com.bissbilanz.cache.SnapshotStore
import com.bissbilanz.chat.ChatChangeScope
import com.bissbilanz.chat.ChatDomain
import com.bissbilanz.chat.ChatRefreshPlan
import com.bissbilanz.foodpackage.AndroidBulkPackageReader
import com.bissbilanz.foodpackage.AndroidFoodPackageArchive
import com.bissbilanz.foodpackage.BulkFoodUploader
import com.bissbilanz.foodpackage.BulkImportCheckpoints
import com.bissbilanz.foodpackage.BulkPackageImporter
import com.bissbilanz.foodpackage.BulkPackageReader
import com.bissbilanz.foodpackage.BulkUploadStore
import com.bissbilanz.foodpackage.FoodPackageArchive
import com.bissbilanz.foodpackage.LocalFoodPackageService
import com.bissbilanz.foodpackage.PackageImageStore
import com.bissbilanz.migration.AccountDowngrader
import com.bissbilanz.migration.LocalDataMigrator
import com.bissbilanz.mode.AppModeManager
import com.bissbilanz.recap.RecapArchive
import com.bissbilanz.recap.RecapFast
import com.bissbilanz.recap.RecapFasts
import com.bissbilanz.repository.*
import com.bissbilanz.server.ServerChecker
import com.bissbilanz.server.ServerConfig
import com.bissbilanz.server.ServerHealth
import com.bissbilanz.storage.PlainStorage
import com.bissbilanz.sync.ConnectivityProvider
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import org.koin.android.ext.koin.androidContext
import org.koin.core.module.dsl.viewModel
import org.koin.core.module.dsl.viewModelOf
import org.koin.core.qualifier.named
import org.koin.dsl.module
import java.io.File

/** The app's own singletons and view models, started next to `sharedModule`; the JVM screenshot tests start the same graph. */
internal val appModule =
    module {
        single {
            ServerConfig(
                defaultUrl = BuildConfig.BASE_URL,
                storage = get<PlainStorage>(),
                allowHttp = BuildConfig.DEBUG,
                tokensStored = { get<AuthManager>().hasStoredTokens() },
            )
        }
        single(named("clientPlatform")) { "android" }
        single(named("clientVersion")) { sanitizeClientVersion(BuildConfig.VERSION_NAME) }
        single { SecureStorage(androidContext()) }
        single { PlainStorage(androidContext()) }
        single { DatabaseDriverFactory(androidContext()) }
        single { ConnectivityProvider(androidContext()) }
        single { ContentLanguage { AppLanguage.contentLanguage(androidContext()) } }
        single<ErrorReporter> { SentryErrorReporter() }
        // Outlives every screen: the account downgrade must not be
        // cancelled halfway through by the user leaving Settings.
        single { CoroutineScope(SupervisorJob() + Dispatchers.Default) }
        single<LocalDataMigrator.LocalPhotoReader> { AndroidLocalPhotoReader(androidContext()) }
        single { FoodImageResolver(androidContext(), get(), get<ServerConfig>()) }
        single { LocalImageSweeper(androidContext(), get(), get(), get(), get()) }
        single { FoodImageUploader(androidContext(), get(), get(), get()) }
        single<FoodPackageArchive> { AndroidFoodPackageArchive() }
        single<PackageImageStore> { AndroidPackageImageStore(androidContext()) }
        single { LocalFoodPackageService(db = get(), json = get(), archive = get(), images = get()) }
        single<BulkPackageReader> { AndroidBulkPackageReader() }
        single { BulkPackageImporter(db = get(), json = get(), reader = get(), images = get()) }
        single { BulkUploadStore(get()) }
        single { BulkUploadPreferences(androidContext()) }
        single {
            val authManager = get<AuthManager>()
            BulkFoodUploader(
                api = get(),
                db = get(),
                json = get(),
                images = get(),
                store = get(),
                errorReporter = get(),
                currentUserId = { jwtSubject(authManager.getAccessToken()) },
            )
        }
        single { BulkImportScheduler(androidContext(), get()) }
        single<BulkImportCheckpoints> { PreferencesBulkImportCheckpoints(androidContext()) }
        single { BulkUploadController(androidContext(), get(), get(), get(), get()) }
        single { RefreshManager(get(), get(), get(), get(), get(), get(), get(), get(), get(), get(), get(), get(), get()) }
        single {
            AccountDowngrader(
                api = get(),
                db = get(),
                cacheDb = get(),
                syncQueue = get(),
                authManager = get(),
                appModeManager = get(),
                json = get(),
                photoLocalizer = AndroidPhotoLocalizer(androidContext(), get()),
            )
        }
        single {
            AccountDowngradeController(
                accountDowngrader = get(),
                syncManager = get(),
                errorReporter = get(),
                scope = get(),
                mcpConnectionStore = get(),
                preferencesRepository = get(),
                movedFromServer = get(),
                serverConfig = get(),
            )
        }
        single { FastingSessionStore(androidContext(), get()) }
        single { FastingManager(androidContext(), get(), get(), get(), get(), get(), get(), get()) }
        single { TrainingAssets(androidContext()) }
        single { WorkoutDraftFile(File(androidContext().filesDir, "training"), get(), get()) }
        single { WorkoutAlerts(androidContext()) }
        single {
            WorkoutStore(
                file = get(),
                repository = get(),
                assets = get(),
                errorReporter = get(),
                scope = get(),
                onChange = get<WorkoutAlerts>()::follow,
            )
        }
        single<RecapFasts> {
            val store: FastingSessionStore = get()
            RecapFasts {
                store.loadHistory().mapNotNull { fast ->
                    fast.endedAt?.let { RecapFast(fast.startedAt.toString(), it.toString()) }
                }
            }
        }
        single<RecapArchive> { FileRecapArchive(File(androidContext().filesDir, "recaps"), get()) }
        single { HealthConnectService(androidContext()) }
        single { HealthSyncPreferences(androidContext()) }
        single { TipStore(androidContext()) }
        single { RatingPromptStore(androidContext()) }
        single { SupplementReminderPreferences(androidContext()) }
        single { ReminderPreferences(androidContext()) }
        single { AiTaskNotificationPreferences(androidContext()) }
        single { AiTaskReplyAlerts(androidContext(), get()) }
        single { AiTaskDiaryRefresher(get(), get(), get()) }
        single<SnapshotStore> { FileSnapshotStore(File(androidContext().filesDir, "snapshots")) }
        single {
            val files = androidContext().filesDir
            Outbox(
                store =
                    OutboxStore(File(files, "outbox")) {
                        adoptLegacyMeals(File(files, "ai_task_uploads"), AiTaskOutbox.LANE)
                    },
                isOnline = get<ConnectivityProvider>().isOnline,
                syncFirst = { get<ChatDataRefresher>().flushLocalChanges(it) },
                serverAnswers = { get<ServerChecker>().health(get<ServerConfig>().current) is ServerHealth.Healthy },
                errorReporter = get(),
                scope = get(),
                onPending = { OutboxWorker.enqueue(androidContext()) },
            )
        }
        single<OutboxAlerts> { OutboxNotifier(androidContext(), get()) }
        single {
            AiTaskOutbox(
                outbox = get(),
                repo = get(),
                entryRepo = get(),
                replyAlerts = get(),
                alerts = get(),
                errorReporter = get(),
                scope = get(),
            )
        }
        single { McpConnectionStore(androidContext()) }
        single { HealthImportLedger(androidContext()) }
        single { HealthImporter(get(), get(), get(), get(), get(), get(), get()) }
        single { HealthNutritionReader(get(), get(), get()) }
        single { HealthExporter(androidContext(), get(), get(), get(), get(), get(), get(), get(), get()) }
        single { WearStatePublisher(androidContext(), get(), get(), get(), get(), get(), get(), get()) }
        single { AssistantFoodLogger(get(), get(), get()) }
        single {
            AppFunctionsAccess(
                androidContext(),
                get(),
                get(),
                hasDiary = hasDiary(get<AuthManager>().authState, get<AppModeManager>().mode),
            )
        }
        single {
            val access = get<AppFunctionsAccess>()
            BissbilanzAppFunctions(
                entryRepository = get(),
                foodRepository = get(),
                recipeRepository = get(),
                weightRepository = get(),
                goalsRepository = get(),
                preferencesRepository = get(),
                fastingManager = get(),
                errorReporter = get(),
                enabled = { access.preferences.enabled },
                // As for the widgets: a diary exists once the user signed in or chose Local mode.
                signedIn = ::widgetsSignedIn,
                // Today reads the day's water and activity once; the assistant chat's signal reloads it.
                onDayPropertiesChanged = { date ->
                    get<ChatDataRefresher>().request(
                        ChatRefreshPlan(mapOf(ChatDomain.DAY_PROPERTIES to ChatChangeScope(dates = setOf(date)))),
                        viewedDate = null,
                    )
                },
            )
        }
        single { ViewedDiaryDay() }
        single { ChatPreferences(androidContext()) }
        single {
            ChatDataRefresher(
                entryRepo = get(),
                foodRepo = get(),
                recipeRepo = get(),
                goalsRepo = get(),
                weightRepo = get(),
                sleepRepo = get(),
                supplementRepo = get(),
                prefsRepo = get(),
                reminderRepo = get(),
                mealPlanRepo = get(),
                shoppingRepo = get(),
                fastingManager = get(),
                syncManager = get(),
                syncQueue = get(),
                errorReporter = get(),
                scope = get(),
            )
        }
        single {
            ChatOutbox(
                outbox = get(),
                chatRepo = get(),
                aiTaskRepo = get(),
                watcher = get(),
                alerts = get(),
                errorReporter = get(),
                scope = get(),
            )
        }
        single { ChatRunWatcher(chatRepo = get(), refresher = get(), viewedDay = get(), errorReporter = get(), scope = get()) }

        single { FillRulesStore(androidContext()) }
        single { FillMealTypes(get(), get(), get(), get()) }
        viewModel { MealPlanViewModel(get(), get(), get(), get(), get(), get()) }
        viewModel { BalanceViewModel(get(), get(), get(), get(), get(), get()) }
        viewModel { FillViewModel(get(), get(), get(), get(), get(), get(), get(), get(), get()) }
        viewModelOf(::PlanningViewModel)
        viewModelOf(::ShoppingViewModel)
        viewModelOf(::CreateListViewModel)
        viewModelOf(::AiTasksViewModel)
        viewModelOf(::ChatViewModel)
        viewModelOf(::DashboardViewModel)
        viewModelOf(::DashboardWidgetsViewModel)
        viewModelOf(::DayLogViewModel)
        viewModelOf(::InsightsViewModel)
        viewModelOf(::FoodSearchViewModel)
        viewModelOf(::FavoritesViewModel)
        viewModelOf(::FoodDuplicatesViewModel)
        viewModelOf(::EnhanceFoodsViewModel)
        viewModelOf(::FoodPackageViewModel)
        viewModelOf(::RecipeSuggestionsViewModel)
        viewModelOf(::WeightViewModel)
        viewModelOf(::SleepViewModel)
        viewModelOf(::RemindersViewModel)
        viewModelOf(::SettingsViewModel)
        viewModelOf(::ServerViewModel)
        viewModel { AddFoodViewModel(get(), get(), get(), get(), get(), get(), get()) }
        viewModelOf(::RatingPromptViewModel)
        viewModelOf(::TrainingViewModel)
        viewModelOf(::RecapViewModel)
        viewModelOf(::MigrationViewModel)
    }
