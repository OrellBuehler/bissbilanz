import AppIntents
import SwiftData
import SwiftUI
import TipKit
import UserNotifications

/// Top-level destination shown at the app root, resolved from auth state and app mode.
enum RootDestination {
    case login
    case app
    case migration
}

/// Pure routing decision: which root destination to show for the given
/// `authState` and `mode`.
///
/// - Local mode is fully anonymous, so an unauthenticated user still sees the app.
/// - A successful login while in Local mode means the local data must be
///   migrated to the account first, so the migration screen is shown.
/// - The login screen only shows when no mode was chosen yet — a fresh install
///   or after an explicit sign-out (which clears the mode). A Synced user whose
///   session dies stays in the app (all data is local) and is prompted to sign
///   in again from there.
func resolveRootDestination(authState: AuthState, mode: AppMode?) -> RootDestination {
    switch authState {
    case .authenticated, .refreshing:
        mode == .local ? .migration : .app
    case .expired:
        .app
    case .unauthenticated:
        mode == nil ? .login : .app
    }
}

@main
struct BissbilanzApp: App {
    @Environment(\.scenePhase) private var scenePhase
    @State private var updateGate: UpdateRequiredGate
    @State private var authManager: AuthManager
    @State private var api: BissbilanzAPI
    @State private var appModeManager: AppModeManager
    @State private var connectivityMonitor: ConnectivityMonitor
    @State private var syncManager: SyncManager
    @State private var bulkUploadManager: BulkUploadManager
    @State private var migrator: LocalDataMigrator
    @State private var entryRepository: EntryRepository
    @State private var foodRepository: FoodRepository
    @State private var foodEnrichment: FoodEnrichmentController
    @State private var recipeRepository: RecipeRepository
    @State private var mealPlanRepository: MealPlanRepository
    @State private var shoppingRepository: ShoppingRepository
    @State private var weightRepository: WeightRepository
    @State private var sleepRepository: SleepRepository
    @State private var trainingRepository: TrainingRepository
    @State private var workoutStore: WorkoutStore
    @State private var workoutAlerts: WorkoutAlerts
    @State private var supplementRepository: SupplementRepository
    @State private var reminderRepository: ReminderRepository
    @State private var goalsRepository: GoalsRepository
    @State private var preferencesRepository: PreferencesRepository
    @State private var deepLinkRouter: DeepLinkRouter
    @State private var foodPackageInbox: FoodPackageInbox
    @State private var mealEstimator: MealEstimator
    @State private var foodLabeler: FoodLabeler
    @State private var foodLabelSweep: FoodLabelSweepController
    @State private var fastingManager: FastingTimerManager
    @State private var foodImageLoader: FoodImageLoader
    @State private var outbox: Outbox
    @State private var aiTaskStore: AiTaskStore
    @State private var mcpConnectionStatus: McpConnectionStatus
    @State private var aiTaskProcessor: AiTaskProcessor
    @State private var chatStore: ChatStore
    @State private var recapStore: RecapStore
    @State private var widgetPushRegistrar: WidgetPushRegistrar
    @State private var serverVersionMonitor: ServerVersionMonitor
    private let modelContainer: ModelContainer
    /// Set when the on-disk store could not be opened in Local mode. The app then
    /// shows `StoreUnavailableView` instead of running against the empty in-memory
    /// stand-in in `modelContainer`.
    private let storeUnavailable: LocalStore.StoreUnavailable?
    /// Read-only day/week totals for the Siri data-query intents and the
    /// Spotlight day index. Not part of the SwiftUI environment — the views
    /// read the repositories directly.
    private let nutritionReader: NutritionReader
    /// The same for weight and sleep — the body-metrics half of the Siri data
    /// queries and their Spotlight index.
    private let bodyReader: BodyReader

    /// True when this process is being driven by any test host:
    /// `BissbilanzTests` (unit tests, hosted in this same app process) or
    /// `BissbilanzIntentsUITests` (AppIntentsTesting, which launches this app
    /// out-of-process and drives its registered intents through the real App
    /// Intents infrastructure). Mirrors the two-signal check in
    /// WidgetSnapshotWriter+App.swift; only the environment variable actually
    /// fires for the out-of-process case, since the XCTest bundle is never
    /// injected into the launched app there.
    private static let isRunningTests =
        ProcessInfo.processInfo.environment["XCTestConfigurationFilePath"] != nil
            || NSClassFromString("XCTestCase") != nil

    /// True for a Debug build launched by the store screenshot workflow: the
    /// app then runs on an in-memory store filled with invented demo data.
    /// See `StoreScreenshotSeed`.
    #if DEBUG
    private static let isStoreScreenshotRun = StoreScreenshotSeed.isRequested
    /// A Debug build launched by the workflow UI tests; see `UITestLaunch`.
    private static let isUITestRun = UITestLaunch.isRequested
    #else
    private static let isStoreScreenshotRun = false
    private static let isUITestRun = false
    #endif

    /// Set when the Settings "Show tips" switch is turned back on; read and
    /// cleared here on the next launch, before `Tips.configure`, so every
    /// tip's dismissed/shown state resets. Tips only re-appear after a
    /// restart because `Tips.resetDatastore()` must run before
    /// `Tips.configure` — TipKit forbids calling it afterwards.
    static let resetTipsOnLaunchKey = "resetTipsOnLaunch"

    init() {
        // Start crash reporting before anything else can fail.
        ErrorReporter.start()
        #if DEBUG
        UITestLaunch.resetDefaults()
        #endif

        // Ledger chrome for the UIKit bars and controls, before any is built.
        MainActor.assumeIsolated {
            LedgerAppearance.install()
            #if DEBUG
            UITestLaunch.applyAnimations()
            #endif
        }

        if UserDefaults.standard.bool(forKey: Self.resetTipsOnLaunchKey) {
            try? Tips.resetDatastore()
            UserDefaults.standard.removeObject(forKey: Self.resetTipsOnLaunchKey)
        }
        // Never configured in a store screenshot or UI test run, so no tip covers a screen.
        if !Self.isStoreScreenshotRun, !Self.isUITestRun {
            try? Tips.configure([.displayFrequency(.daily)])
        }
        TipSettings.isEnabled = UserDefaults.standard.object(forKey: TipSettings.enabledKey) as? Bool ?? true

        // One instance shared by `AuthManager` and `BissbilanzAPI` — both build
        // requests to the server directly, so either can trip this and the
        // blocking screen below reacts the same way regardless of which one
        // caught the 426 first.
        let gate = UpdateRequiredGate()
        let auth = AuthManager(updateGate: gate)
        let api = BissbilanzAPI(authManager: auth, updateGate: gate)
        let appMode = AppModeManager()
        #if DEBUG
        UITestLaunch.prepare(appMode: appMode)
        #endif
        let connectivity = ConnectivityMonitor()
        connectivity.start()

        // CloudKit mirroring runs only in Local (anonymous) mode — Synced mode
        // already syncs through the backend (see LocalStore). The mode is read
        // once at launch, so toggling it takes effect on the next launch.
        //
        // Under any test host (unit tests, or AppIntentsTesting's UI-testing
        // bundle launching this app out-of-process — see
        // BissbilanzIntentsUITests) this app process still runs its normal
        // `init`, since intents resolve their dependencies from
        // AppDependencyManager, populated here. An in-memory, un-mirrored
        // store keeps those runs hermetic instead of reading/writing the
        // simulator's real on-disk App Group store.
        let container: ModelContainer
        if Self.isRunningTests || Self.isStoreScreenshotRun || Self.isUITestRun {
            storeUnavailable = nil
            do {
                container = try LocalStore.makeContainer(inMemory: true)
            } catch {
                // Matches LocalStore.makeContainerWithFallback's own last-resort
                // behaviour: an in-memory SwiftData container failing to build
                // is not a recoverable state.
                fatalError("Failed to create in-memory test container: \(error)")
            }
        } else {
            let opened = LocalStore.openStore(
                cloudKitEnabled: appMode.isLocal,
                onError: { error, context in ErrorReporter.captureStoreOpen(error, context: context) }
            )
            container = opened.container
            storeUnavailable = opened.unavailable
        }
        modelContainer = container
        #if DEBUG
        if Self.isStoreScreenshotRun {
            do {
                try StoreScreenshotSeed.seed(container: container)
            } catch {
                fatalError("Failed to seed the store screenshot data: \(error)")
            }
        }
        if Self.isUITestRun {
            do {
                try UITestLaunch.seed(container: container)
            } catch {
                fatalError("Failed to seed the UI test foods: \(error)")
            }
        }
        #endif
        let context = container.mainContext

        let sync = SyncManager(context: context, api: api, appMode: appMode, connectivity: connectivity)
        // The background upload of a big package import. The sync queue holds back an operation
        // that refers to an imported food the server has not got yet, and retries once the
        // upload has delivered another batch.
        let bulkUploads = BulkUploadManager(
            container: container,
            api: api,
            appMode: appMode,
            connectivity: connectivity,
            currentUserId: { auth.userId }
        )
        sync.isAwaitingBulkUpload = { [weak bulkUploads] foodId in
            bulkUploads?.isAwaitingUpload(foodId: foodId) ?? false
        }
        bulkUploads.onProgress = { [weak sync] in
            sync?.scheduleDrain()
        }

        _updateGate = State(wrappedValue: gate)
        _authManager = State(wrappedValue: auth)
        _api = State(wrappedValue: api)
        _appModeManager = State(wrappedValue: appMode)
        _connectivityMonitor = State(wrappedValue: connectivity)
        _syncManager = State(wrappedValue: sync)
        _bulkUploadManager = State(wrappedValue: bulkUploads)
        let localMigrator = LocalDataMigrator(context: context, api: api, appMode: appMode, syncManager: sync)
        _migrator = State(wrappedValue: localMigrator)
        // Constructed before the repositories below so they can hold a direct
        // reference and cancel today's reminder on a log, the same way
        // `SupplementRepository.logSupplement` calls `cancelToday` itself.
        let reminderRepo = ReminderRepository(context: context, api: api, appMode: appMode, syncManager: sync)
        _reminderRepository = State(wrappedValue: reminderRepo)
        let entryRepo = EntryRepository(
            context: context, api: api, appMode: appMode, syncManager: sync, reminderRepository: reminderRepo
        )
        let foodRepo = FoodRepository(context: context, api: api, appMode: appMode, syncManager: sync)
        foodRepo.onEntriesRewritten = { days in
            entryRepo.entriesChanged(days)
        }
        let recipeRepo = RecipeRepository(context: context, api: api, appMode: appMode, syncManager: sync)
        entryRepo.loadRecipe = { id in
            try? await recipeRepo.refreshRecipe(id: id)
            return recipeRepo.recipe(id: id)?.ingredients != nil
        }
        let weightRepo = WeightRepository(
            context: context, api: api, appMode: appMode, syncManager: sync, reminderRepository: reminderRepo
        )
        let sleepRepo = SleepRepository(
            context: context, api: api, appMode: appMode, syncManager: sync, reminderRepository: reminderRepo
        )
        _entryRepository = State(wrappedValue: entryRepo)
        _foodRepository = State(wrappedValue: foodRepo)
        _foodEnrichment = State(wrappedValue: FoodEnrichmentController(
            api: api,
            appMode: appMode,
            connectivity: connectivity,
            syncManager: sync,
            foodRepository: foodRepo,
            container: container
        ))
        _recipeRepository = State(wrappedValue: recipeRepo)
        let mealPlanRepo = MealPlanRepository(context: context, api: api, appMode: appMode, syncManager: sync)
        _mealPlanRepository = State(wrappedValue: mealPlanRepo)
        let shoppingRepo = ShoppingRepository(context: context, api: api, appMode: appMode, syncManager: sync)
        _shoppingRepository = State(wrappedValue: shoppingRepo)
        _weightRepository = State(wrappedValue: weightRepo)
        _sleepRepository = State(wrappedValue: sleepRepo)
        let trainingRepo = TrainingRepository(
            context: context, api: api, appMode: appMode, syncManager: sync, weightRepository: weightRepo
        )
        let alerts = WorkoutAlerts()
        let workouts = WorkoutStore(repository: trainingRepo) { alerts.follow($0) }
        _trainingRepository = State(wrappedValue: trainingRepo)
        _workoutStore = State(wrappedValue: workouts)
        _workoutAlerts = State(wrappedValue: alerts)
        let supplementRepo = SupplementRepository(
            context: context, api: api, appMode: appMode, syncManager: sync
        )
        _supplementRepository = State(wrappedValue: supplementRepo)
        let goalsRepo = GoalsRepository(context: context, api: api, appMode: appMode, syncManager: sync)
        _goalsRepository = State(wrappedValue: goalsRepo)
        let preferencesRepo = PreferencesRepository(
            context: context, api: api, appMode: appMode, syncManager: sync
        )
        _preferencesRepository = State(wrappedValue: preferencesRepo)
        localMigrator.onLocalDataWiped = {
            workouts.wipe()
            trainingRepo.reset()
            preferencesRepo.reloadTraining()
        }
        let mealEstimatorInstance = MealEstimator(foodRepository: foodRepo)
        _mealEstimator = State(wrappedValue: mealEstimatorInstance)
        let labeler = FoodLabeler(foodRepository: foodRepo)
        _foodLabeler = State(wrappedValue: labeler)
        let imageLoader = FoodImageLoader(api: api)
        _foodImageLoader = State(wrappedValue: imageLoader)
        _foodLabelSweep = State(wrappedValue: FoodLabelSweepController(
            foodRepository: foodRepo,
            recipeRepository: recipeRepo,
            foodLabeler: labeler,
            foodImageLoader: imageLoader
        ))
        // The widget extension renders favorites off `LocalImageStore` and
        // never fetches, so the app puts the bytes there for it after every
        // snapshot publish (see WidgetSnapshotWriter+App).
        WidgetSnapshotWriter.warmFavoriteImages = { urls in
            await imageLoader.warmCache(for: urls)
        }
        // What the user sends to the assistant waits here while the server
        // cannot be reached. The sync queue goes first, so the assistant sees
        // the diary the user wrote about.
        let sending = Outbox(api: api, appMode: appMode, connectivity: connectivity)
        sending.prepareToSend = {
            await sync.drainPendingQueue()
            while sync.isSyncing, !Task.isCancelled {
                try? await Task.sleep(for: .milliseconds(100))
            }
        }
        _outbox = State(wrappedValue: sending)
        let snapshots = SnapshotStore()
        let aiTasks = AiTaskStore(api: api, appMode: appMode, outbox: sending, snapshots: snapshots)
        _aiTaskStore = State(wrappedValue: aiTasks)
        _mcpConnectionStatus = State(wrappedValue: McpConnectionStatus(api: api, appMode: appMode))
        let processor = AiTaskProcessor(
            api: api,
            appMode: appMode,
            preferencesRepository: preferencesRepo,
            mealEstimator: mealEstimatorInstance,
            foodRepository: foodRepo,
            entryRepository: entryRepo,
            syncManager: sync,
            aiTaskStore: aiTasks
        )
        _aiTaskProcessor = State(wrappedValue: processor)
        // One hook covers every trigger the plan calls for: app foreground and
        // the background refresh pull both already call `aiTaskStore.refresh()`
        // (see BackgroundRefresher.pull and runDeferredActivationWork below),
        // and so does opening AiTasksView itself.
        aiTasks.onRefreshed = {
            await processor.processPendingTasks()
        }
        // An answer of Claude that changed a meal's entries re-pulls that day.
        aiTasks.onEntriesChanged = { date in
            try await entryRepo.refresh(date: date)
        }

        // The assistant chat. What it changed is pulled again through the
        // repositories, and visible screens re-read on the notification.
        let fastingTimer = FastingTimerManager(entryRepository: entryRepo, syncManager: sync, api: api)
        let chat = ChatStore(
            api: api, appMode: appMode, preferences: preferencesRepo, outbox: sending, snapshots: snapshots
        )
        let chatRefresher = ChatDataRefresher(
            entryRepository: entryRepo,
            foodRepository: foodRepo,
            recipeRepository: recipeRepo,
            goalsRepository: goalsRepo,
            weightRepository: weightRepo,
            sleepRepository: sleepRepo,
            supplementRepository: supplementRepo,
            reminderRepository: reminderRepo,
            preferencesRepository: preferencesRepo,
            fastingManager: fastingTimer,
            mealPlanRepository: mealPlanRepo,
            shoppingRepository: shoppingRepo
        )
        chat.refreshData = { plan, isCurrent in
            await chatRefresher.run(plan, isCurrent: isCurrent)
        }
        _chatStore = State(wrappedValue: chat)
        _recapStore = State(wrappedValue: RecapStore(container: container, api: api, appMode: appMode))

        // The widgets' own server credential and WidgetKit push token. Off in
        // every test and screenshot run: those have no account and no keychain.
        let widgetPush = WidgetPushRegistrar(
            api: api,
            authManager: auth,
            appMode: appMode,
            enabled: !(Self.isRunningTests || Self.isStoreScreenshotRun || Self.isUITestRun)
        )
        auth.onSignOut = { accessToken in
            _ = widgetPush.signedOut(accessToken: accessToken)
        }
        auth.onSignIn = { widgetPush.signedIn() }
        _widgetPushRegistrar = State(wrappedValue: widgetPush)
        _serverVersionMonitor = State(wrappedValue: ServerVersionMonitor())

        let router = DeepLinkRouter()
        #if DEBUG
        if Self.isStoreScreenshotRun {
            router.pending = StoreScreenshotSeed.launchLink
        }
        #endif
        _deepLinkRouter = State(wrappedValue: router)
        _foodPackageInbox = State(wrappedValue: FoodPackageInbox())
        _fastingManager = State(wrappedValue: fastingTimer)

        // App Intents (Siri / Spotlight / Shortcuts) run in a separate launch of
        // the app — outside the SwiftUI environment the views use — so resolve
        // their dependencies through AppDependencyManager. Registered here in
        // init so they exist even when the system background-launches us purely
        // to service an intent. EntryWriter wraps the same repositories/context
        // the UI uses, so an intent log shares the offline-first sync path.
        let entryWriter = EntryWriter(
            entryRepository: entryRepo,
            foodRepository: foodRepo,
            recipeRepository: recipeRepo,
            syncManager: sync
        )
        AppDependencyManager.shared.add(dependency: entryWriter)
        AppDependencyManager.shared.add(dependency: router)
        // The read half: day/week totals for the data-query intents
        // (GetDailyStatusIntent, GetWeeklyStatsIntent) and for rebuilding a
        // day's Spotlight entry after a write.
        let reader = NutritionReader(
            entryRepository: entryRepo,
            goalsRepository: goalsRepo,
            preferencesRepository: preferencesRepo
        )
        nutritionReader = reader
        AppDependencyManager.shared.add(dependency: reader)
        IntentDonations.onDayChanged = { dates in
            reader.reindexDays(dates)
        }
        // The body-metrics half: weight/sleep entries for GetWeightIntent and
        // GetSleepIntent, and for rebuilding an entry's Spotlight record after
        // a write. Keyed by entry id rather than by day, because that is what
        // the weight/sleep repositories know about their own writes.
        let body = BodyReader(weightRepository: weightRepo, sleepRepository: sleepRepo)
        bodyReader = body
        AppDependencyManager.shared.add(dependency: body)
        IntentDonations.onWeightChanged = { ids in
            body.reindexWeights(ids)
        }
        IntentDonations.onSleepChanged = { ids in
            body.reindexSleeps(ids)
        }
        IntentDonations.isEnabled = true

        #if DEBUG
        // Test-only surface for BissbilanzIntentsUITests (AppIntentsTesting):
        // resets/reseeds the in-memory store above and reads back the sync
        // queue, so an out-of-process intent test can verify a write without
        // any app code to import. See IntentTestFixtures/TestOnlyIntents.
        //
        // Passes `container` (Sendable), not `context` (not Sendable, and
        // also captured by escaping closures further down this
        // initializer) — see the comment on IntentTestFixtures.init.
        AppDependencyManager.shared.add(dependency: IntentTestFixtures(
            container: container,
            appMode: appMode,
            connectivity: connectivity,
            syncManager: sync
        ))
        #endif

        // Apple Watch link (Phase 1). The watch relays "log this" commands here;
        // the phone performs the real write through the same repository the UI
        // uses, then replies with the refreshed snapshot. Replies are built on a
        // background context: the watch asks on every foreground, and the
        // watch-state scans on the main context are the hang BISSBILANZ-39.
        PhoneWatchConnectivity.shared.onLogRequest = { request in
            let food = request.foodId.flatMap { foodRepo.food(id: $0) }
            let recipe = request.recipeId.flatMap { recipeRepo.recipe(id: $0) }
            _ = try await entryRepo.createEntry(request.entryCreate, food: food, recipe: recipe)
            return await WidgetSnapshotWriter.build(container: container).snapshot
        }
        // Weight/sleep logs from the watch run through the same offline-first
        // repositories the UI uses; the reply carries the refreshed WatchState
        // so the watch's glance updates immediately.
        PhoneWatchConnectivity.shared.onWeightLog = { request in
            _ = try await weightRepo.createEntry(
                WeightCreate(weightKg: request.weightKg, entryDate: request.date)
            )
            return await WidgetSnapshotWriter.build(container: container).watchState
        }
        PhoneWatchConnectivity.shared.onSleepLog = { request in
            // An older watch build let the crown reach zero minutes, which the
            // server rejects on upload. Refused here so the watch says the log
            // failed, instead of a local entry that can never sync.
            guard (1 ... 1440).contains(request.durationMinutes) else {
                throw WatchRequestError.invalidSleepDuration(request.durationMinutes)
            }
            // Quality is the app's 1–10 scale on both ends; clamped so a value
            // from an older watch build (or a corrupted payload) can't become a
            // local entry the server will reject on upload.
            _ = try await sleepRepo.createEntry(
                SleepCreate(
                    durationMinutes: request.durationMinutes,
                    quality: min(max(request.quality, 1), 10),
                    entryDate: request.date
                )
            )
            return await WidgetSnapshotWriter.build(container: container).watchState
        }
        // The watch asks for state on launch and on every foreground: nothing
        // else prompts a push, so a watch that was out of range for the last
        // one would otherwise show stale data until the phone next wrote.
        PhoneWatchConnectivity.shared.onStateRequest = {
            await WidgetSnapshotWriter.build(container: container).watchState
        }
        // `activate()` is deliberately NOT called here: WCSession activation is
        // not needed before the first frame, and everything in this init runs
        // before `body` is first evaluated. It happens on the first activation
        // instead (see the `.active` branch below); the handlers above are set
        // now, so any message arriving right after activation is served. A
        // background launch never activates the scene, so there
        // `PhoneWatchConnectivity.sendState` activates it before it sends.

        // A conflict means the local row lost to a newer change; pull the server
        // state so the screen stops showing the value that was dropped. Same set
        // BackgroundRefresher pulls, minus its queue drain — this runs from inside
        // the drain and would only no-op against the reentrancy guard.
        sync.onConflictResolved = { conflictDates in
            // Refresh every day a conflicted operation touched, not just today:
            // the banner tells the user their change was superseded while the
            // screen would otherwise keep showing the superseded value.
            for date in conflictDates.union([DateFormatting.today]) {
                try? await entryRepo.refresh(date: date)
            }
            try? await goalsRepo.refresh()
            try? await weightRepo.refresh()
            try? await sleepRepo.refresh()
            try? await foodRepo.refreshFavorites()
            try? await reminderRepo.refresh()
            if trainingRepo.sessions != nil {
                // Without a connection the store alone says what a dropped change leaves.
                await trainingRepo.load()
                try? await trainingRepo.refresh()
            }
            for monday in Set(conflictDates.union([DateFormatting.today]).map { MealPlanRepository.weekStart($0) }) {
                try? await mealPlanRepo.refresh(from: monday, to: MealPlanRepository.shifted(monday, by: 6))
            }
            try? await shoppingRepo.refresh()
        }
        sync.onMealPlanSynced = { dates in
            for monday in Set(dates.map { MealPlanRepository.weekStart($0) }) {
                try? await mealPlanRepo.refresh(from: monday, to: MealPlanRepository.shifted(monday, by: 6))
            }
        }

        // A dropped createEntry named a foodId the server no longer has (see
        // BISSBILANZ-33), or `FoodRepository.mergeFoods` just pruned its
        // source ids after an in-app merge. Re-fetch each one — `refreshFood`
        // prunes the local row on a 404/410 — so the food stops surfacing in
        // search/recents/favorites for the next offline log, then refresh any
        // locally cached day that still has an entry pointing at it, so the
        // entry's foodId and (for a merge) rescaled servings catch up with
        // the server's repoint.
        sync.onFoodReferenceMissing = { foodIds in
            for id in foodIds {
                try? await foodRepo.refreshFood(id: id)
            }
            for date in entryRepo.localDates(referencingFoodIds: foodIds) {
                try? await entryRepo.refresh(date: date)
            }
        }

        // Not into the in-memory stand-in for a store that could not be opened:
        // the import ledger would remember days that are gone with it.
        let importsHealth = storeUnavailable == nil
            && !(Self.isRunningTests || Self.isStoreScreenshotRun || Self.isUITestRun)
        let importHealth: @MainActor () async -> Bool = {
            await HealthKitImporter.importAllIfEnabled(
                weightRepository: weightRepo,
                sleepRepository: sleepRepo,
                entryRepository: entryRepo
            )
        }

        // Periodic background pull so server-side changes (MCP agent logs,
        // other devices) reach the widgets while the app is closed. Must be
        // registered before launch completes — see BackgroundRefresher.
        BackgroundRefresher.register(BackgroundRefresher.Dependencies(
            context: context,
            syncManager: sync,
            entryRepository: entryRepo,
            goalsRepository: goalsRepo,
            weightRepository: weightRepo,
            sleepRepository: sleepRepo,
            foodRepository: foodRepo,
            supplementRepository: supplementRepo,
            reminderRepository: reminderRepo,
            aiTaskStore: aiTasks,
            outbox: sending,
            importHealth: importsHealth ? importHealth : nil
        ))
        if importsHealth {
            HealthBackgroundDelivery.start {
                guard await importHealth() else { return }
                await sync.drainPendingQueue()
                await WidgetSnapshotWriter.publish(container: container)
            }
        }

        // The same for the bulk food upload, which needs minutes at a time rather than seconds.
        BulkUploadScheduler.register(bulkUploads)

        // Supplement and logging reminders. The categories cost nothing and must be
        // registered before any request is scheduled, so it happens regardless of
        // authorization — the permission itself is only asked for when the user adds
        // their first reminder time. The delegate is assigned here rather than later
        // because an action tap that cold-launches the app is dropped if no delegate
        // exists by the time launch finishes; `UNUserNotificationCenter.delegate` is
        // weak, hence the singleton.
        NotificationCategories.register()
        SupplementNotificationDelegate.shared.configure(
            repository: supplementRepo,
            reminderRepository: reminderRepo,
            weightRepository: weightRepo,
            sleepRepository: sleepRepo,
            entryRepository: entryRepo,
            workoutAlerts: alerts,
            router: router
        )
        UNUserNotificationCenter.current().delegate = SupplementNotificationDelegate.shared
    }

    var body: some Scene {
        WindowGroup {
            Group {
                if let storeUnavailable {
                    // The local data could not be opened and this device holds the only
                    // copy: stop here rather than run against an empty stand-in store.
                    StoreUnavailableView(hasBackup: storeUnavailable.backupURL != nil)
                } else if let minVersion = updateGate.minVersion {
                    // Ahead of the normal routing below and independent of auth
                    // state — an old build isn't safe to use against the server
                    // at all, whether or not the user is signed in.
                    UpdateRequiredView(minVersion: minVersion)
                } else {
                    switch resolveRootDestination(authState: authManager.authState, mode: appModeManager.mode) {
                    case .login:
                        LoginView()
                    case .app:
                        ContentView()
                    case .migration:
                        MigrationView()
                    }
                }
            }
            // Light/dark override from Settings, on the whole window.
            .appTheme()
            .ledgerTheme()
            .widgetGallery()
            .uiTestAnimations()
            .environment(updateGate)
            .environment(authManager)
            .environment(api)
            .environment(appModeManager)
            .environment(connectivityMonitor)
            .environment(syncManager)
            .environment(bulkUploadManager)
            .environment(migrator)
            .environment(entryRepository)
            .environment(foodRepository)
            .environment(foodEnrichment)
            .environment(recipeRepository)
            .environment(mealPlanRepository)
            .environment(shoppingRepository)
            .environment(weightRepository)
            .environment(sleepRepository)
            .environment(trainingRepository)
            .environment(workoutStore)
            .environment(workoutAlerts)
            .environment(supplementRepository)
            .environment(reminderRepository)
            .environment(goalsRepository)
            .environment(preferencesRepository)
            .environment(deepLinkRouter)
            .environment(foodPackageInbox)
            .environment(mealEstimator)
            .environment(foodLabeler)
            .environment(foodLabelSweep)
            .environment(fastingManager)
            .environment(foodImageLoader)
            .environment(outbox)
            .environment(aiTaskStore)
            .environment(mcpConnectionStatus)
            .environment(aiTaskProcessor)
            .environment(chatStore)
            .environment(recapStore)
            .environment(serverVersionMonitor)
            .modelContainer(modelContainer)
            .onOpenURL { url in
                if url.isFileURL {
                    // A `.bissbilanz` food package from Files, Mail, WhatsApp, …
                    foodPackageInbox.receive(url)
                } else if let link = DeepLink.parse(url) {
                    deepLinkRouter.receive(link)
                } else if DeepLink.opensHome(url) {
                    deepLinkRouter.homeRequested = true
                } else {
                    Task {
                        await authManager.handleCallback(url: url)
                    }
                }
            }
            // A self-hosted server older than this app supports gets a notice;
            // the official server is never asked.
            .task(id: authManager.baseURL) {
                await serverVersionMonitor.check(baseURL: authManager.baseURL)
            }
            // Existing installs and fresh logins that never chose a mode
            // default to Synced (mirrors the Android root).
            .onChange(of: authManager.authState, initial: true) { _, state in
                defaultModeToSyncedIfNeeded()
                syncErrorReportingUser(for: state)
                // Upload anything queued while the session was expired.
                if state == .authenticated {
                    syncManager.sweepWaitingPhotos()
                    syncManager.scheduleDrain()
                    bulkUploadManager.start()
                    outbox.start()
                    Task { await widgetPushRegistrar.sync() }
                }
            }
            .onChange(of: appModeManager.mode) { _, _ in
                trainingRepository.reset()
                preferencesRepository.reloadTraining()
                foodEnrichment.reset()
                foodLabelSweep.reset()
                outbox.clear()
                aiTaskStore.resetAccountState()
                chatStore.resetAccountState()
                defaultModeToSyncedIfNeeded()
                Task { await widgetPushRegistrar.sync() }
            }
            .onChange(of: scenePhase) { _, phase in
                if phase == .active {
                    ErrorReporter.markForeground()
                }
                guard storeUnavailable == nil else { return }
                if phase == .active {
                    syncManager.scheduleDrain()
                    outbox.start()
                    Task {
                        await bulkUploadManager.refreshCounts()
                        bulkUploadManager.start()
                    }
                    // Pick up fasts ended from the lock screen and re-request
                    // the Live Activity if the system expired it mid-fast
                    // (~8h cap) while the fast is still running.
                    fastingManager.refresh()
                    workoutStore.reload()
                    Task { await workoutStore.closeForgotten() }
                    // A Control Center tap (e.g. "Scan Barcode") that
                    // foregrounded the app records its destination here
                    // rather than through `DeepLinkRouter` directly — that
                    // intent has to compile into the widget extension too,
                    // which can't see the app-only router.
                    if let action = ControlCenterPendingAction.consume() {
                        switch action {
                        case .scanner:
                            deepLinkRouter.pending = .scanner
                        }
                    }
                    // Covers launch, day rollover while backgrounded and any
                    // change widgets might have missed. Debounced internally.
                    WidgetSnapshotWriter.scheduleUpdate(context: modelContainer.mainContext)
                    Task { await deliverPendingChatShare() }
                    Task { await runDeferredActivationWork() }
                } else if phase == .background {
                    workoutStore.upload()
                    // Re-arm the background pull chain for the time away.
                    BackgroundRefresher.schedule()
                    BulkUploadScheduler.schedule()
                }
            }
        }
    }

    /// Photos the share extension left behind that no `bissbilanz://chat` link
    /// delivered (the extension could not open the app, or the app was killed
    /// first): the newest goes to the chat, anything older than a day is
    /// deleted. In Local mode they wait, since chat needs an account.
    @MainActor
    private func deliverPendingChatShare() async {
        do {
            let inbox = try ChatShareInbox.standard()
            let newest = try await Task.detached { try inbox.newestPendingBatch() }.value
            if let newest, !appModeManager.isLocal {
                deepLinkRouter.requestChatShare(newest)
            }
        } catch {
            ErrorReporter.addBreadcrumb("Shared photos inbox could not be read", category: "chat", data: [
                "reason": ErrorReporter.reason(for: error)
            ])
        }
    }

    /// The half of activation the frame the user is looking at doesn't need.
    ///
    /// All of it is main-actor work over the whole store — `indexCatalog`'s
    /// arguments alone are two full SwiftData reads with a JSON decode per row,
    /// and `LocalDedup.sweep` fetches four model tables — so landing it in the
    /// same run loop turn as the activation is a visible hitch on a screen
    /// whose first principle is "fast to scan, fast to act". Ordered rather
    /// than concurrent: these all contend for the same actor anyway, and each
    /// `await` gives the run loop a turn.
    @MainActor
    private func runDeferredActivationWork() async {
        // Long enough for the activation's own frames to land first.
        try? await Task.sleep(for: .milliseconds(250))

        // WCSession activation, moved off `init` — see the note there.
        PhoneWatchConnectivity.shared.activate()
        // Collapse any cross-device duplicates CloudKit delivered
        // while we were away (Local mode only — see LocalDedup).
        if appModeManager.isLocal {
            LocalDedup.sweep(in: modelContainer.mainContext)
        }
        // Keep Spotlight in step with the searchable catalog so
        // foods/recipes are findable before the next manual log. The whole
        // local catalog is indexed — favorites and recents first, then the
        // alphabetical head up to the cap in `spotlightFoods` — so keyword
        // and label search reach the foods people look for, but rebuilding it
        // is real work (one attributeSet per row), so it's throttled to once
        // every six hours; favorite recipes are cheap enough to redo on every
        // activation.
        let reindexFullCatalog = IntentDonations.catalogReindexDue()
        var catalogFoods: [Food] = []
        if reindexFullCatalog {
            catalogFoods = await foodRepository.spotlightFoods()
        }
        IntentDonations.indexCatalog(
            foods: catalogFoods,
            recipes: recipeRepository.favoriteRecipes()
        )
        if reindexFullCatalog {
            IntentDonations.markCatalogReindexed()
        }
        // The same for the day summaries Siri answers questions from: the last
        // 90 days that have anything on them, in two fetches. Days written on
        // this device are indexed as they change (IntentDonations.dayChanged);
        // this covers the ones that arrived from the server or another device.
        IntentDonations.indexDays(nutritionReader.recentDays(limit: 90))
        // …and the same window of weight entries and logged nights, so "what's
        // my weight" can be answered from Spotlight after a fresh install that
        // pulled its history from the server.
        IntentDonations.indexWeights(bodyReader.weights(lastDays: 90))
        IntentDonations.indexSleeps(bodyReader.sleeps(lastDays: 90))
        // Publish current Food/Recipe values for the App Shortcut phrases
        // ("Log \(food) with Bissbilanz"). Without this the system's shortcut
        // registry has no parameter values, and tapping Log Food / Log Recipe
        // in Spotlight shows an empty picker card.
        BissbilanzShortcuts.updateAppShortcutParameters()
        // Pull any new Apple Health weight/sleep data on every activation (not
        // only when those pages are visited) so it reaches the local store and
        // the queued backend upload immediately.
        await HealthKitImporter.importAllIfEnabled(
            weightRepository: weightRepository,
            sleepRepository: sleepRepository,
            entryRepository: entryRepository
        )
        // Home pulls today's data whenever it shows. When the app opens on
        // another tab, Home is not built, and entries logged on the web or
        // over MCP would miss the store, the widgets and the watch until it is.
        let landingTab = TabBarLayout.storedLandingTab(
            defaults: .standard,
            signedIn: !appModeManager.isLocal,
            training: preferencesRepository.isTrainingEnabled
        )
        if landingTab != TabBarLayout.homeId {
            await refreshToday()
        }
        if preferencesRepository.isTrainingEnabled {
            await refreshStep("training") { try await trainingRepository.refresh() }
        }
        // Pull the current reminders so the refill below sees edits made on
        // another device, mirroring the supplement pull that already happens
        // via HealthKitImporter/refresh above.
        try? await reminderRepository.refresh()
        // Top up the rolling reminder window (iOS caps pending requests at 64,
        // shared between supplement and logging reminders) and re-resolve
        // wall-clock times against the current timezone.
        await SupplementReminderScheduler.refill(
            supplementRepository: supplementRepository,
            reminders: ReminderScheduler.SchedulingDependencies(
                reminderRepository: reminderRepository,
                weightRepository: weightRepository,
                sleepRepository: sleepRepository,
                entryRepository: entryRepository
            )
        )
        // A dismissal is the one AI task outcome the user has to hear about — the meal
        // never got logged. No push channel exists, so this and the background pull are
        // the only chances to tell them.
        try? await aiTaskStore.refresh()
        await AiTaskNotifier.notifyNewDismissals(aiTaskStore.tasks)
        await AiTaskNotifier.notifyNewReplies(aiTaskStore.tasks)
        // Keeps the "send to assistant" gate in AIMealSheet current without
        // ever blocking it on a network call — see McpConnectionStatus.
        await mcpConnectionStatus.refresh()
        // A new WidgetKit push token, or the daily re-registration.
        await widgetPushRegistrar.sync()
        // Surface any widget-extension quick-add failures (the extension has no
        // Sentry of its own — see QuickAddDiagnostics).
        for entry in QuickAddDiagnostics.drain() {
            ErrorReporter.captureWarning(
                "Quick add (widget extension): \(entry.phase)",
                context: ["details": entry.message, "timestamp": entry.timestamp.description]
            )
        }
        for entry in WidgetRefreshDiagnostics.drain() {
            ErrorReporter.captureWarning(
                "Widget refresh: \(entry.phase)",
                context: ["details": entry.message, "timestamp": entry.timestamp.description]
            )
        }
    }

    /// What the dashboard pulls for today and the widgets and watch render.
    /// Each step is independent; a failure leaves a breadcrumb and the rest
    /// still run. All of them no-op in Local mode.
    @MainActor
    private func refreshToday() async {
        let today = DateFormatting.today
        await refreshStep("entries") { try await entryRepository.refresh(date: today) }
        await refreshStep("goals") { try await goalsRepository.refresh() }
        await refreshStep("preferences") { try await preferencesRepository.refresh() }
        await refreshStep("weight") { try await weightRepository.refresh() }
        await refreshStep("sleep") { try await sleepRepository.refresh() }
        await refreshStep("favorites") { try await foodRepository.refreshFavorites() }
    }

    @MainActor
    private func refreshStep(_ step: String, _ work: @MainActor () async throws -> Void) async {
        do {
            try await work()
        } catch {
            ErrorReporter.addBreadcrumb(
                "activation refresh failed",
                category: "sync",
                level: .warning,
                data: ["step": step, "reason": ErrorReporter.reason(for: error)]
            )
        }
    }

    private func defaultModeToSyncedIfNeeded() {
        let authState = authManager.authState
        if authState == .authenticated || authState == .refreshing, appModeManager.mode == nil {
            appModeManager.setMode(.synced)
        }
    }

    /// Keeps the Sentry user in step with auth (parity with Android): attach
    /// the signed-in user so issues can be told apart from a fleet-wide
    /// problem, and detach on sign-out / session expiry. Also drops a
    /// breadcrumb so the lead-up to any later error shows the auth transition.
    private func syncErrorReportingUser(for state: AuthState) {
        ErrorReporter.addBreadcrumb("auth state → \(state)", category: "auth")
        switch state {
        case .authenticated, .refreshing:
            if let id = authManager.userId {
                ErrorReporter.setUser(id: id)
            }
        case .unauthenticated, .expired:
            ErrorReporter.clearUser()
        }
    }
}
