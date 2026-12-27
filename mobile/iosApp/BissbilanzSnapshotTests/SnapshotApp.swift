@testable import Bissbilanz
import Foundation
import SwiftData
import SwiftUI
import TipKit

/// Fails every request at once: the screens run in Local mode and must not
/// depend on a server, so nothing here ever answers.
final class OfflineURLProtocol: URLProtocol {
    override class func canInit(with _: URLRequest) -> Bool {
        true
    }

    override class func canonicalRequest(for request: URLRequest) -> URLRequest {
        request
    }

    override func startLoading() {
        client?.urlProtocol(self, didFailWithError: URLError(.notConnectedToInternet))
    }

    override func stopLoading() {}
}

/// The app's object graph as `BissbilanzApp` builds it, in Local mode on an
/// in-memory store seeded with the store screenshot demo data, with the clock
/// pinned to `SnapshotEnvironment.now`. A screen that only an account shows
/// runs in Synced mode on the same store, its few server answers given by
/// `urlProtocol`.
@MainActor
final class SnapshotApp {
    /// Kept for the whole run: a debounced write still pending when a test
    /// ends must not reach a store that is gone (the #501 host crashes).
    private static var retained: [SnapshotApp] = []
    private static let defaultsSuite = "snapshot-tests"

    let container: ModelContainer
    private let updateGate = UpdateRequiredGate()
    private let authManager: AuthManager
    private let api: BissbilanzAPI
    private let appMode: AppModeManager
    private let connectivity = ConnectivityMonitor()
    private let syncManager: SyncManager
    private let bulkUploadManager: BulkUploadManager
    private let migrator: LocalDataMigrator
    private let entryRepository: EntryRepository
    private let foodRepository: FoodRepository
    private let foodEnrichment: FoodEnrichmentController
    private let mealPlanRepository: MealPlanRepository
    private let shoppingRepository: ShoppingRepository
    private let recipeRepository: RecipeRepository
    private let weightRepository: WeightRepository
    private let sleepRepository: SleepRepository
    let trainingRepository: TrainingRepository
    let workoutFile: WorkoutDraftFile
    let workoutStore: WorkoutStore
    private let supplementRepository: SupplementRepository
    private let reminderRepository: ReminderRepository
    private let goalsRepository: GoalsRepository
    let preferencesRepository: PreferencesRepository
    private let deepLinkRouter = DeepLinkRouter()
    private let foodPackageInbox = FoodPackageInbox()
    private let mealEstimator: MealEstimator
    private let foodLabeler: FoodLabeler
    private let foodLabelSweep: FoodLabelSweepController
    private let fastingManager: FastingTimerManager
    private let foodImageLoader: FoodImageLoader
    private let aiTaskStore: AiTaskStore
    private let mcpConnectionStatus: McpConnectionStatus
    private let aiTaskProcessor: AiTaskProcessor
    private let chatStore: ChatStore
    private let logLauncher = LogFoodLauncher()

    init(
        locale: AppLocale = .en,
        mode: AppMode = .local,
        urlProtocol: URLProtocol.Type = OfflineURLProtocol.self
    ) throws {
        AppClock.pinned = SnapshotEnvironment.now
        L10n.currentLocale = locale
        TipSettings.isEnabled = false
        // Both change in the minutes after the simulator boots: whether
        // Private Cloud Compute is available (the AI and food label sections of
        // Settings) and what Apple's Siri tip shows (its phrase or a placeholder).
        PrivateCloudComputeSettings.pinnedSupport = true
        UserDefaults.standard.register(defaults: ["show_siri_log_food_tip": false])
        FastingSessionStore.clearCurrent()
        UserDefaults(suiteName: WidgetSnapshotStore.appGroupId)?.removeObject(forKey: FastingSessionStore.historyKey)

        container = try LocalStore.makeContainer(inMemory: true)
        try StoreScreenshotSeed.seed(container: container)
        let context = container.mainContext

        UserDefaults.standard.removePersistentDomain(forName: Self.defaultsSuite)
        guard let defaults = UserDefaults(suiteName: Self.defaultsSuite) else {
            throw CocoaError(.featureUnsupported)
        }
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [urlProtocol]
        let session = URLSession(configuration: configuration)
        let baseURL = "https://snapshot.invalid"
        authManager = AuthManager(
            baseURL: baseURL,
            session: session,
            updateGate: updateGate,
            tokenStorage: AuthTokenStorage(load: { _ in nil }, save: { _, _ in }, delete: { _ in })
        )
        api = BissbilanzAPI(baseURL: baseURL, authManager: authManager, session: session, updateGate: updateGate)
        appMode = AppModeManager(defaults: defaults)
        appMode.setMode(mode)
        syncManager = SyncManager(context: context, api: api, appMode: appMode, connectivity: connectivity)
        syncManager.autoDrain = false
        bulkUploadManager = BulkUploadManager(
            container: container,
            api: api,
            appMode: appMode,
            connectivity: connectivity,
            currentUserId: { nil },
            defaults: defaults
        )
        migrator = LocalDataMigrator(
            context: context, api: api, appMode: appMode, syncManager: syncManager, defaults: defaults
        )
        reminderRepository = ReminderRepository(context: context, api: api, appMode: appMode, syncManager: syncManager)
        entryRepository = EntryRepository(
            context: context, api: api, appMode: appMode, syncManager: syncManager,
            reminderRepository: reminderRepository
        )
        foodRepository = FoodRepository(
            context: context, api: api, appMode: appMode, syncManager: syncManager, defaults: defaults
        )
        foodEnrichment = FoodEnrichmentController(
            api: api,
            appMode: appMode,
            connectivity: connectivity,
            syncManager: syncManager,
            foodRepository: foodRepository,
            container: container,
            defaults: defaults
        )
        mealPlanRepository = MealPlanRepository(context: context, api: api, appMode: appMode, syncManager: syncManager)
        shoppingRepository = ShoppingRepository(context: context, api: api, appMode: appMode, syncManager: syncManager)
        recipeRepository = RecipeRepository(context: context, api: api, appMode: appMode, syncManager: syncManager)
        weightRepository = WeightRepository(
            context: context, api: api, appMode: appMode, syncManager: syncManager,
            reminderRepository: reminderRepository
        )
        sleepRepository = SleepRepository(
            context: context, api: api, appMode: appMode, syncManager: syncManager,
            reminderRepository: reminderRepository
        )
        trainingRepository = TrainingRepository(
            context: context, api: api, appMode: appMode, syncManager: syncManager,
            weightRepository: weightRepository, defaults: defaults
        )
        let drafts = FileManager.default.temporaryDirectory.appendingPathComponent("workout-\(UUID().uuidString)")
        workoutFile = WorkoutDraftFile(directory: drafts)
        workoutStore = WorkoutStore(repository: trainingRepository, file: workoutFile)
        supplementRepository = SupplementRepository(
            context: context, api: api, appMode: appMode, syncManager: syncManager
        )
        goalsRepository = GoalsRepository(context: context, api: api, appMode: appMode, syncManager: syncManager)
        preferencesRepository = PreferencesRepository(
            context: context, api: api, appMode: appMode, syncManager: syncManager, defaults: defaults
        )
        mealEstimator = MealEstimator(foodRepository: foodRepository)
        foodLabeler = FoodLabeler(foodRepository: foodRepository)
        foodImageLoader = FoodImageLoader(api: api, session: session)
        foodLabelSweep = FoodLabelSweepController(
            foodRepository: foodRepository,
            recipeRepository: recipeRepository,
            foodLabeler: foodLabeler,
            foodImageLoader: foodImageLoader
        )
        fastingManager = FastingTimerManager(entryRepository: entryRepository, syncManager: syncManager, api: api)
        aiTaskStore = AiTaskStore(api: api, appMode: appMode, defaults: defaults)
        mcpConnectionStatus = McpConnectionStatus(api: api, appMode: appMode, defaults: defaults)
        aiTaskProcessor = AiTaskProcessor(
            api: api,
            appMode: appMode,
            preferencesRepository: preferencesRepository,
            mealEstimator: mealEstimator,
            foodRepository: foodRepository,
            entryRepository: entryRepository,
            syncManager: syncManager,
            aiTaskStore: aiTaskStore
        )
        chatStore = ChatStore(api: api, appMode: appMode, preferences: preferencesRepository, defaults: defaults)
        Self.retained.append(self)
    }

    /// `content` with the environment the app's window gives every screen.
    func host(_ content: some View) -> some View {
        content
            .ledgerTheme()
            .environment(updateGate)
            .environment(authManager)
            .environment(api)
            .environment(appMode)
            .environment(connectivity)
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
            .environment(aiTaskStore)
            .environment(mcpConnectionStatus)
            .environment(aiTaskProcessor)
            .environment(chatStore)
            .environment(logLauncher)
            .modelContainer(container)
    }
}
