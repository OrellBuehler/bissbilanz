import AuthenticationServices
import SwiftUI

extension NavigableTab {
    /// The screen on its own, for a navigation stack that already exists — a
    /// push from Settings.
    @MainActor @ViewBuilder
    var screen: some View {
        switch self {
        case .foods: FoodSearchView()
        case .favorites: FavoritesView()
        case .recipes: RecipeListView()
        case .recipeSuggestions: RecipeSuggestionsView()
        case .mealPlan: MealPlanView()
        case .shopping: ShoppingListView()
        case .insights: InsightsView()
        case .calendar: CalendarView()
        case .weight: WeightView()
        case .sleep: SleepView()
        case .fasting: FastingView()
        case .supplements: SupplementsView()
        case .aiTasks: AiTasksView()
        case .chat: ChatHomeView()
        case .training: TrainingView()
        }
    }

    /// The screen as a tab root. @MainActor because `NavigationStack.init(root:)`
    /// is main-actor-isolated; only ever read from `ContentView.body`.
    @MainActor @ViewBuilder
    var tabRoot: some View {
        if self == .chat {
            // The one place a photo share opens a chat from.
            NavigationStack { ChatHomeView(opensSharedChats: true) }
        } else if wrapsItsOwnNavigationStack {
            screen
        } else {
            // FoodSearchView relies on a navigation container for its search
            // bar, title, toolbar and navigation destinations; the others need
            // one for their title and pushes.
            NavigationStack { screen }
        }
    }

    private var wrapsItsOwnNavigationStack: Bool {
        switch self {
        case .favorites, .recipes, .recipeSuggestions, .insights, .weight, .sleep, .supplements:
            true
        case .foods, .mealPlan, .shopping, .calendar, .fasting, .aiTasks, .chat, .training:
            false
        }
    }
}

extension NavigableTab {
    /// The label in the Ledger tab bar: the screen's name, shortened where the
    /// German one would not fit next to four others.
    var tabBarLabel: String {
        switch self {
        case .supplements: L10n.ledgerTabSupplements
        case .recipeSuggestions: L10n.ledgerTabSuggestions
        case .shopping: L10n.shoppingTab
        default: label
        }
    }
}

private struct SharedPhotos {
    let batch: UUID
    let images: [UIImage]
}

struct ContentView: View {
    @Environment(AppModeManager.self) private var appModeManager
    @Environment(AuthManager.self) private var authManager
    @Environment(DeepLinkRouter.self) private var deepLinkRouter
    @Environment(FoodPackageInbox.self) private var foodPackageInbox
    @Environment(AiTaskStore.self) private var aiTaskStore
    @Environment(ChatStore.self) private var chatStore
    @Environment(PreferencesRepository.self) private var preferencesRepository
    @State private var showsChatSheet = false
    /// Photos shared from another app, until the user picked their chat.
    @State private var sharedPhotos: SharedPhotos?
    @State private var showsSharePicker = false
    /// The conversation on screen took the shared photos, so no other chat
    /// screen has to open for them.
    @State private var sharedChatIsOnScreen = false
    @AppStorage(TabBarLayout.storageKey) private var selectedTabsRaw: String = TabBarLayout.defaultRaw
    @AppStorage(TabBarLayout.landingStorageKey) private var landingTabRaw: String = TabBarLayout.homeId
    /// Nil until the user switches tabs, so the app opens on the landing tab
    /// (Settings in a store screenshot run that asks for it).
    @State private var selectedTab: String? = StoreScreenshotLaunch.initialTab
    @State private var tabTaps = LedgerTabTaps()
    @State private var showSessionExpiredPrompt = false
    /// The tab bar's "+": Log food, quick entry or the AI meal estimate, for
    /// the day the dashboard shows (today from every other tab).
    @State private var logLauncher = LogFoodLauncher()
    @State private var toastMessage: String?
    /// The Ledger tab bar steps aside while the keyboard is up, like the
    /// system one, instead of riding on top of it.
    @State private var isKeyboardVisible = false
    /// The height of the banners and tab bar over the tabs, added to every
    /// tab's bottom safe area.
    @State private var tabChromeHeight: CGFloat = 0
    @State private var reauthSession: ASWebAuthenticationSession?
    @State private var reauthPrompt: SignInPrompt?

    private var tabLayout: TabBarLayout {
        TabBarLayout(raw: selectedTabsRaw, training: preferencesRepository.isTrainingEnabled)
    }

    /// Account-only tabs are hidden in Local mode, and Training while it is
    /// off, without touching what is stored, so they come back.
    private var visibleTabs: [NavigableTab] {
        tabLayout.visibleTabs(signedIn: !appModeManager.isLocal)
    }

    private var tabSelection: Binding<String> {
        Binding(
            get: {
                tabLayout.selection(
                    current: selectedTab,
                    landing: landingTabRaw,
                    signedIn: !appModeManager.isLocal
                )
            },
            set: { selectedTab = $0 }
        )
    }

    /// Only the AI tasks tab carries a badge; the store is read only while
    /// that tab is in the bar.
    private func badgeCount(for tab: NavigableTab) -> Int {
        tab == .aiTasks ? aiTaskStore.attentionCount : 0
    }

    /// Home, the user's tabs and Settings as the Ledger tab bar shows them.
    /// Home reads "Today" and Settings "More", as in the design.
    private var tabBarItems: [LedgerTabItem] {
        var items = [LedgerTabItem(id: TabBarLayout.homeId, title: L10n.today)]
        for tab in visibleTabs {
            items.append(LedgerTabItem(id: tab.rawValue, title: tab.tabBarLabel, badge: badgeCount(for: tab)))
        }
        items.append(LedgerTabItem(id: TabBarLayout.settingsId, title: L10n.more))
        return items
    }

    /// The dashboard's day while it is the tab on screen, today otherwise.
    private var logDate: String {
        if tabSelection.wrappedValue == TabBarLayout.homeId, let date = logLauncher.dashboardDate {
            return date
        }
        return DateFormatting.today
    }

    private func requestLog(_ kind: LogFoodRequest.Kind) {
        UIImpactFeedbackGenerator(style: .medium).impactOccurred()
        logLauncher.request = LogFoodRequest(kind: kind, date: logDate)
    }

    private func tapTab(_ id: String) {
        if let next = tabTaps.tap(id, selected: tabSelection.wrappedValue) {
            selectedTab = next
        }
    }

    var body: some View {
        @Bindable var deepLinkRouter = deepLinkRouter
        @Bindable var foodPackageInbox = foodPackageInbox
        // The native container keeps each tab's navigation state; its own bar
        // is hidden and `LedgerTabBar` is drawn in its place below.
        TabView(selection: tabSelection) {
            Tab(L10n.home, systemImage: "house", value: TabBarLayout.homeId) {
                DashboardView()
                    .ledgerTabContent(
                        barHeight: tabChromeHeight,
                        popRequest: tabTaps.popRequest(for: TabBarLayout.homeId)
                    )
            }

            ForEach(visibleTabs) { tab in
                Tab(tab.label, systemImage: tab.icon, value: tab.rawValue) {
                    tab.tabRoot
                        .ledgerTabContent(
                            barHeight: tabChromeHeight,
                            popRequest: tabTaps.popRequest(for: tab.rawValue)
                        )
                }
            }

            Tab(L10n.settings, systemImage: "gear", value: TabBarLayout.settingsId) {
                SettingsView()
                    .ledgerTabContent(
                        barHeight: tabChromeHeight,
                        popRequest: tabTaps.popRequest(for: TabBarLayout.settingsId)
                    )
            }
        }
        .overlay(alignment: .bottom) {
            tabChrome
                .onGeometryChange(for: CGFloat.self) { proxy in
                    proxy.size.height
                } action: { height in
                    tabChromeHeight = height
                }
        }
        // A widget's plain tap promises the dashboard, also when the app
        // opens on another tab or a screen is pushed on Today.
        .onChange(of: deepLinkRouter.homeRequested, initial: true) { _, requested in
            guard requested else { return }
            selectedTab = TabBarLayout.homeId
            tabTaps.requestPop(TabBarLayout.homeId)
            deepLinkRouter.homeRequested = false
        }
        // Photos shared from another app wait here until this view exists,
        // like a food package: after sign-in or the local-mode choice.
        .onChange(of: deepLinkRouter.chatShare, initial: true) { _, batch in
            guard let batch else { return }
            deepLinkRouter.chatShare = nil
            openSharedChat(batch)
        }
        .sheet(isPresented: sharePicker(overChatSheet: false), onDismiss: sharePickerDismissed) {
            ChatSharePicker(onPick: sendSharedPhotos)
                .ledgerSheet()
        }
        .sheet(isPresented: $showsChatSheet) {
            NavigationStack {
                ChatHomeView(opensSharedChats: true)
                    .ledgerToolbarItems {
                        Button(L10n.close) { showsChatSheet = false }
                            .buttonStyle(.ledgerQuiet)
                    } trailing: {
                        EmptyView()
                    }
            }
            .sheet(isPresented: sharePicker(overChatSheet: true), onDismiss: sharePickerDismissed) {
                ChatSharePicker(onPick: sendSharedPhotos)
                    .ledgerSheet()
            }
            .ledgerSheet()
        }
        .opensWorkoutFromAlerts()
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification)) { _ in
            isKeyboardVisible = true
        }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification)) { _ in
            isKeyboardVisible = false
        }
        .sheet(item: $logLauncher.request, onDismiss: { logLauncher.dismissedCount += 1 }) { request in
            Group {
                switch request.kind {
                case .search:
                    NavigationStack {
                        FoodSearchView(date: request.date, initialMealType: request.mealType)
                    }
                case .quickEntry:
                    QuickEntrySheet(date: request.date) {}
                case .aiMeal:
                    AIMealSheet(date: request.date, onLogged: { count in
                        toastMessage = L10n.aiMealItemsLogged(count)
                    }, onQueued: { message in
                        toastMessage = message
                    })
                }
            }
            .ledgerSheet()
        }
        .toast(message: $toastMessage)
        // Widget deep links land here as sheets so they work regardless of
        // which tabs the user has configured. Each case picks its own
        // container: the scanner and WeightView bring their own
        // NavigationStack, the rest need one supplied.
        .sheet(item: $deepLinkRouter.pending, onDismiss: { deepLinkRouter.dismissedCount += 1 }) { link in
            Group {
                switch link {
                case .logFood:
                    NavigationStack {
                        FoodSearchView(date: DateFormatting.today)
                    }
                case .scanner:
                    BarcodeScannerView()
                case .weight:
                    WeightView()
                case .sleep:
                    SleepView()
                case .dashboard:
                    DashboardView()
                case let .food(foodId):
                    NavigationStack {
                        FoodDetailView(foodId: foodId, showsCloseButton: true)
                    }
                case let .recipe(recipeId):
                    NavigationStack {
                        RecipeDetailView(recipeId: recipeId, showsCloseButton: true)
                    }
                case .supplements:
                    NavigationStack {
                        SupplementsView()
                    }
                case .aiTasks:
                    NavigationStack {
                        AiTasksView()
                    }
                case let .foodSearch(query):
                    NavigationStack {
                        FoodSearchView(date: DateFormatting.today, initialQuery: query)
                    }
                case .chatShare:
                    EmptyView()
                }
            }
            .ledgerSheet()
        }
        // A food package opened from another app (Files, Mail, WhatsApp, …). It
        // waits in the inbox until this view exists, i.e. until sign-in or the
        // local-mode choice, and any data migration, are done.
        .sheet(item: $foodPackageInbox.pending, onDismiss: { foodPackageInbox.sheetDismissed() }) { pending in
            NavigationStack {
                FoodPackageImportView(fileURL: pending.url, initialError: pending.error)
                    .ledgerToolbarItems {
                        Button(L10n.close) { foodPackageInbox.pending = nil }
                            .buttonStyle(.ledgerQuiet)
                    } trailing: {
                        EmptyView()
                    }
            }
            .ledgerSheet()
        }
        // Only users who signed in initially are prompted — Local mode is
        // anonymous by choice and never sees this.
        .onChange(of: authManager.authState, initial: true) { _, state in
            if state == .expired, !appModeManager.isLocal {
                showSessionExpiredPrompt = true
            }
        }
        .alert(L10n.sessionExpiredTitle, isPresented: $showSessionExpiredPrompt) {
            Button(L10n.signIn) {
                beginReauth()
            }
            Button(L10n.notNow, role: .cancel) {}
        } message: {
            Text(L10n.sessionExpiredMessage)
        }
        .sheet(item: $reauthPrompt) { prompt in
            SignInProviderSheet(prompt: prompt)
                .ledgerSheet()
        }
        .environment(logLauncher)
    }

    /// The banners and the tab bar over the bottom of every tab; its height is
    /// added to each tab's safe area (`ledgerTabContent`), so every screen in
    /// a tab, the root and everything pushed, ends above the bar and pins its
    /// own bottom bar (a log bar, a composer) on top of it. The banners sit
    /// above the bar, where every other transient message (`.toast`)
    /// appears: at the top a lost offline edit covered the navigation title
    /// and read as a system alert (TestFlight feedback, 1.42.0). Zero-height
    /// while there are no notices.
    private var tabChrome: some View {
        VStack(spacing: 0) {
            ServerVersionBanner()
            BulkUploadBanner()
            SyncConflictBanner()
            if !isKeyboardVisible {
                LedgerTabBar(items: tabBarItems, selection: tabSelection.wrappedValue, onTap: { tapTab($0) }) {
                    LogFoodPlusButton(onRequest: { requestLog($0) }) {
                        deepLinkRouter.pending = .scanner
                    }
                }
            }
        }
    }

    /// The share picker's sheet: over the chat sheet while that is up, so the
    /// chat open in it stays open.
    private func sharePicker(overChatSheet: Bool) -> Binding<Bool> {
        Binding(
            get: { showsSharePicker && showsChatSheet == overChatSheet },
            set: { showsSharePicker = $0 }
        )
    }

    /// Asks which chat the photos of a share extension batch go to and puts them
    /// in its composer: in the conversation on screen, else on the chat tab when
    /// the bar has it, otherwise in a sheet.
    /// Local mode has no chat, so the sheet shows the chat screen's own
    /// sign-in message and the batch stays in the inbox (a day at most) for
    /// the first activation after signing in.
    private func openSharedChat(_ batch: UUID) {
        if appModeManager.isLocal {
            showsChatSheet = true
            return
        }
        guard deepLinkRouter.markChatShareDelivered(batch) else { return }
        Task {
            await deliverSharedImages(batch)
        }
    }

    private func deliverSharedImages(_ batch: UUID) async {
        let loaded: ChatShareInbox.LoadedBatch
        do {
            let inbox = try ChatShareInbox.standard()
            loaded = try await Task.detached { try inbox.load(batch) }.value
        } catch {
            ErrorReporter.addBreadcrumb("Shared photos could not be read", category: "chat", data: [
                "reason": ErrorReporter.reason(for: error)
            ])
            return
        }
        let images = loaded.images.compactMap { UIImage(data: $0) }
        if loaded.unreadable > 0 || images.count < loaded.images.count {
            ErrorReporter.addBreadcrumb("Some shared photos could not be read", category: "chat", data: [
                "unreadable": loaded.unreadable + loaded.images.count - images.count
            ])
        }
        // A share that arrives while the picker is up takes the place of the first.
        if let replaced = sharedPhotos {
            removeSharedBatch(replaced.batch)
        }
        sharedPhotos = SharedPhotos(batch: batch, images: images)
        if images.isEmpty || chatStore.hasNoConversations {
            // With the picker up, its dismissal shows the chat.
            let pickerIsUp = showsSharePicker
            sendSharedPhotos(to: nil)
            if !pickerIsUp {
                showSharedChat()
            }
        } else {
            showsSharePicker = true
        }
    }

    /// The batch stays in the inbox until here, so photos whose picker never
    /// got an answer (the app was killed) are offered again at the next launch.
    private func sendSharedPhotos(to route: ChatRoute?) {
        guard let shared = sharedPhotos else { return }
        sharedPhotos = nil
        sharedChatIsOnScreen = chatStore.share(shared.images, to: route ?? chatStore.startNewChat())
        removeSharedBatch(shared.batch)
        showsSharePicker = false
    }

    /// Closed without a choice, the photos are dropped; otherwise the chat
    /// shows once the picker is gone, since it can be a sheet itself.
    private func sharePickerDismissed() {
        if let shared = sharedPhotos {
            sharedPhotos = nil
            removeSharedBatch(shared.batch)
        } else {
            showSharedChat()
        }
    }

    private func showSharedChat() {
        guard !sharedChatIsOnScreen else { return }
        if visibleTabs.contains(.chat) {
            selectedTab = NavigableTab.chat.rawValue
        } else {
            showsChatSheet = true
        }
    }

    private func removeSharedBatch(_ batch: UUID) {
        do {
            try ChatShareInbox.standard().remove(batch)
        } catch {
            ErrorReporter.addBreadcrumb("Shared photos could not be deleted", category: "chat", data: [
                "reason": ErrorReporter.reason(for: error)
            ])
        }
    }

    private func beginReauth() {
        switch SignInPlan.resolve(lastProvider: authManager.lastProvider, isLocalMode: appModeManager.isLocal) {
        case let .web(provider):
            reauthSession = SignInFlow.start(authManager: authManager, provider: provider)
        case let .prompt(prompt):
            reauthPrompt = prompt
        }
    }
}

/// The tab bar's centre button: a tap opens Log food, a long press offers the
/// other ways to log (quick entry, barcode, AI estimate) that the dashboard's
/// floating button used to hold.
private struct LogFoodPlusButton: View {
    let onRequest: (LogFoodRequest.Kind) -> Void
    let onScan: () -> Void

    var body: some View {
        Menu {
            Button {
                onRequest(.search)
            } label: {
                Label(L10n.searchFood, systemImage: "magnifyingglass")
            }
            Button {
                onRequest(.quickEntry)
            } label: {
                Label(L10n.quickEntry, systemImage: "bolt")
            }
            Button {
                onScan()
            } label: {
                Label(L10n.scanBarcode, systemImage: "barcode")
            }
            Button {
                onRequest(.aiMeal)
            } label: {
                Label(L10n.aiMealEstimate, systemImage: "sparkles")
            }
        } label: {
            LedgerTabPlusGlyph()
        } primaryAction: {
            onRequest(.search)
        }
        .menuIndicator(.hidden)
        .buttonStyle(.plain)
        .accessibilityLabel(L10n.logFood)
        .accessibilityIdentifier("tab.logFood")
    }
}
