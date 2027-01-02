import AppIntents
import SwiftData
import SwiftUI

// Each group of the settings screen is its own `View`, so no single body has to
// describe the whole screen: one huge concrete type made the Swift runtime
// recurse past the main thread's stack while it built the type metadata
// (TestFlight 1.61.0 crash when opening Settings).

/// Sync state, only when something needs attention: local mode, an expired
/// session, unsynced or failed changes.
struct SettingsAccountStatusSection: View {
    @Environment(AuthManager.self) private var authManager
    @Environment(AppModeManager.self) private var appModeManager
    @Environment(SyncManager.self) private var syncManager
    let onSignIn: () -> Void

    private var needsAttention: Bool {
        appModeManager.isLocal || authManager.authState == .expired
            || syncManager.pendingCount > 0 || syncManager.failedCount > 0
            || syncManager.errors.last != nil
    }

    private var isExpired: Bool {
        !appModeManager.isLocal && authManager.authState == .expired
    }

    var body: some View {
        if needsAttention {
            LedgerFormSection(L10n.ledgerSettingsSync, endsOnRow: true) {
                if isExpired {
                    LedgerSectionStatus(text: L10n.sessionExpiredTitle, tint: Ledger.warning)
                }
            } content: {
                SettingsAccountStatusRows(onSignIn: onSignIn)
            }
        }
    }
}

private struct SettingsAccountStatusRows: View {
    @Environment(AuthManager.self) private var authManager
    @Environment(AppModeManager.self) private var appModeManager
    @Environment(SyncManager.self) private var syncManager
    let onSignIn: () -> Void

    private var unsyncedCount: Int {
        syncManager.pendingCount + syncManager.failedCount
    }

    var body: some View {
        if appModeManager.isLocal {
            SettingActionRow(L10n.signInToSync, supportingText: L10n.localModeStatus, systemImage: "chevron.right") {
                onSignIn()
            }
        } else {
            if authManager.authState == .expired {
                SettingActionRow(L10n.signIn, supportingText: L10n.sessionExpiredMessage, systemImage: "chevron.right") {
                    onSignIn()
                }
            }
            if unsyncedCount > 0 {
                SettingNavRow(L10n.pendingSyncCount(unsyncedCount)) {
                    PendingSyncView()
                }
            }
            if let syncError = syncManager.errors.last {
                LedgerFormNote(syncError, tint: Ledger.destructive)
                    .padding(.vertical, 10)
            }
        }
    }
}

/// The biological sex (reference intakes differ by sex; the "why" sits under
/// its label) and the reference values the nutrient insights compare with.
struct SettingsBiologicalSexSection: View {
    @Environment(PreferencesRepository.self) private var preferencesRepository
    @Binding var preferences: Preferences

    private var valueLabel: String {
        switch preferences.biologicalSex {
        case "male"?: L10n.biologicalSexMale
        case "female"?: L10n.biologicalSexFemale
        default: L10n.biologicalSexNotSet
        }
    }

    var body: some View {
        LedgerFormSection(L10n.ledgerSettingsProfile, endsOnRow: true) {
            LedgerChoiceRow(
                L10n.biologicalSex,
                supportingText: L10n.biologicalSexHint,
                selection: biologicalSexBinding,
                valueLabel: valueLabel
            ) {
                Text(L10n.biologicalSexNotSet).tag("")
                Text(L10n.biologicalSexMale).tag("male")
                Text(L10n.biologicalSexFemale).tag("female")
            }
            SettingsNutrientReferenceRows(preferences: $preferences)
        }
    }

    /// "" stands for "not set" so the picker stays a plain `String` selection.
    /// Clearing has to travel as an explicit null — the server only writes the
    /// column when the key is present.
    private var biologicalSexBinding: Binding<String> {
        Binding(
            get: { preferences.biologicalSex ?? "" },
            set: { newValue in
                Task {
                    let stored: String? = newValue.isEmpty ? nil : newValue
                    var update = PreferencesUpdate()
                    update.biologicalSex = .some(stored)
                    preferences = await (try? preferencesRepository.update(update))
                        ?? (preferencesRepository.preferences() ?? .defaults)
                }
            }
        )
    }
}

/// A screen the tab bar can hold, pushed onto Settings' own navigation stack.
struct SettingsScreenLink: View {
    let tab: NavigableTab
    var divider = true

    var body: some View {
        SettingNavRow(tab.label, divider: divider) {
            tab.screen
        }
    }
}

/// Every screen the tab bar can hold, reachable here whatever the tab bar
/// shows. AI tasks and the chat sit under Integrations, as they need an account.
struct SettingsScreenSections: View {
    @Environment(AppModeManager.self) private var appModeManager
    @Environment(PreferencesRepository.self) private var preferencesRepository

    var body: some View {
        LedgerFormSection(L10n.settingsSectionFood, endsOnRow: true) {
            SettingsScreenLink(tab: .foods)
            SettingsScreenLink(tab: .favorites)
            SettingsScreenLink(tab: .recipes)
            SettingsScreenLink(tab: .recipeSuggestions)
            SettingsScreenLink(tab: .mealPlan)
            SettingsScreenLink(tab: .shopping)
            SettingsEnhanceFoodsRow()
        }

        LedgerFormSection(L10n.settingsSectionTracking, endsOnRow: true) {
            SettingsScreenLink(tab: .weight)
            SettingsScreenLink(tab: .sleep)
            SettingsScreenLink(tab: .fasting)
            SettingsScreenLink(tab: .supplements)
            if preferencesRepository.isTrainingEnabled {
                SettingsScreenLink(tab: .training)
            }
            SettingNavRow(L10n.reminders) {
                RemindersView()
            }
        }

        LedgerFormSection(L10n.settingsSectionAnalysis, endsOnRow: true) {
            SettingsScreenLink(tab: .insights)
            SettingsScreenLink(tab: .calendar)
            // The maintenance calculator is server-computed — hidden in Local mode.
            if !appModeManager.isLocal {
                SettingNavRow(L10n.maintenance) {
                    MaintenanceView()
                }
            }
        }
    }
}

/// How the app looks and behaves.
struct SettingsPersonalizationSection: View {
    @Environment(AppModeManager.self) private var appModeManager
    @Binding var preferences: Preferences
    @Binding var mealTypes: [MealType]

    var body: some View {
        LedgerFormSection(L10n.settingsSectionPersonalization, endsOnRow: true) {
            SettingsTabsLink()
            SettingsTodayFigurePicker(preferences: $preferences)
            SettingNavRow(L10n.dashboardLayout) {
                DashboardLayoutView()
            }
            SettingNavRow(
                L10n.visibleNutrients,
                value: "\(preferences.visibleNutrients.count)",
                isNumeric: true
            ) {
                VisibleNutrientsView(preferences: $preferences)
            }
            // Custom meal types are server-only — hidden in Local mode.
            if !appModeManager.isLocal {
                SettingNavRow(L10n.customMealTypes, value: "\(mealTypes.count)", isNumeric: true) {
                    MealTypesView(mealTypes: $mealTypes)
                }
            }
            SettingsFavoriteLoggingPicker(preferences: $preferences)
            SettingsLanguagePicker()
            SettingsAppearancePicker()
        }
    }
}

private struct SettingsTabsLink: View {
    @Environment(AppModeManager.self) private var appModeManager
    @Environment(PreferencesRepository.self) private var preferencesRepository
    @AppStorage(TabBarLayout.storageKey) private var selectedTabsRaw: String = TabBarLayout.defaultRaw

    private var selectedTabNames: String {
        TabBarLayout(raw: selectedTabsRaw, training: preferencesRepository.isTrainingEnabled)
            .visibleTabs(signedIn: !appModeManager.isLocal)
            .map(\.tabBarLabel)
            .joined(separator: ", ")
    }

    var body: some View {
        SettingNavRow(L10n.navigationTabs, value: selectedTabNames) {
            TabSelectionView()
        }
    }
}

/// The big number on Today (`todayHeroFigure`), synced with the account.
private struct SettingsTodayFigurePicker: View {
    @Environment(PreferencesRepository.self) private var preferencesRepository
    @Binding var preferences: Preferences

    private var figure: TodayHeroFigure {
        TodayHeroFigure(stored: preferences.todayHeroFigure)
    }

    var body: some View {
        LedgerChoiceRow(
            L10n.ledgerSettingsTodayFigure,
            supportingText: L10n.ledgerSettingsTodayFigureDesc,
            selection: Binding(
                get: { figure },
                set: { newValue in
                    Task { await save(newValue) }
                }
            ),
            valueLabel: Self.label(figure)
        ) {
            ForEach(TodayHeroFigure.allCases, id: \.self) { option in
                Text(Self.label(option)).tag(option)
            }
        }
    }

    private func save(_ figure: TodayHeroFigure) async {
        var update = PreferencesUpdate()
        update.todayHeroFigure = figure.rawValue
        do {
            preferences = try await preferencesRepository.update(update)
        } catch {
            ErrorReporter.capture(error, context: ["operation": "SettingsTodayFigurePicker.save"])
            preferences = preferencesRepository.preferences() ?? .defaults
        }
    }

    private nonisolated static func label(_ figure: TodayHeroFigure) -> String {
        switch figure {
        case .remaining: L10n.ledgerSettingsTodayFigureRemaining
        case .eaten: L10n.ledgerSettingsTodayFigureEaten
        case .budget: L10n.ledgerSettingsTodayFigureBudget
        }
    }
}

private struct SettingsFavoriteLoggingPicker: View {
    @Environment(PreferencesRepository.self) private var preferencesRepository
    @Binding var preferences: Preferences

    private var valueLabel: String {
        preferences.favoriteMealAssignmentMode == "ask_meal" ? L10n.alwaysAsk : L10n.autoAssignByTime
    }

    var body: some View {
        LedgerChoiceRow(L10n.favoriteLogging, selection: Binding(
            get: { preferences.favoriteMealAssignmentMode },
            set: { newValue in
                Task {
                    var update = PreferencesUpdate()
                    update.favoriteMealAssignmentMode = newValue
                    preferences = await (try? preferencesRepository.update(update))
                        ?? (preferencesRepository.preferences() ?? .defaults)
                }
            }
        ), valueLabel: valueLabel) {
            Text(L10n.autoAssignByTime).tag("time_based")
            Text(L10n.alwaysAsk).tag("ask_meal")
        }
    }
}

private struct SettingsLanguagePicker: View {
    @Environment(\.modelContext) private var modelContext

    var body: some View {
        LedgerChoiceRow(L10n.language, selection: Binding(
            get: { L10n.currentLocale },
            set: {
                L10n.currentLocale = $0
                WidgetSnapshotWriter.scheduleUpdate(context: modelContext)
            }
        ), valueLabel: L10n.currentLocale.displayName) {
            ForEach(AppLocale.allCases, id: \.self) { locale in
                Text(locale.displayName).tag(locale)
            }
        }
    }
}

private struct SettingsAppearancePicker: View {
    @AppStorage(AppTheme.storageKey) private var appThemeRaw = AppTheme.system.rawValue

    private var theme: AppTheme {
        AppTheme(rawValue: appThemeRaw) ?? .system
    }

    var body: some View {
        LedgerChoiceRow(L10n.appearance, selection: Binding(
            get: { theme },
            set: { appThemeRaw = $0.rawValue }
        ), valueLabel: theme.label) {
            ForEach(AppTheme.allCases) { theme in
                Text(theme.label).tag(theme)
            }
        }
    }
}

/// Apple Health and the server-side AI assistant.
struct SettingsIntegrationsSection: View {
    @Environment(AppModeManager.self) private var appModeManager
    @Binding var preferences: Preferences
    private let healthKitService = HealthKitService.shared

    var body: some View {
        if healthKitService.isAvailable || !appModeManager.isLocal {
            LedgerFormSection(L10n.settingsSectionIntegrations, endsOnRow: true) {
                // All Apple Health sync controls live on the subpage.
                if healthKitService.isAvailable {
                    SettingNavRow(
                        L10n.appleHealth,
                        value: HealthKitService.isAnySyncEnabled ? L10n.healthConnected : L10n.healthNotConnected
                    ) {
                        AppleHealthSettingsView()
                    }
                }
                if !appModeManager.isLocal {
                    // MCP is a server-only feature — hidden in Local mode.
                    SettingNavRow(L10n.connectAssistantTitle) {
                        ConnectAssistantView()
                    }
                    // The queue only exists server-side — the assistant reaches it
                    // over MCP — so it has no meaning in Local mode.
                    SettingsScreenLink(tab: .aiTasks)
                    // The assistant runs on the server, so the chat needs an account too.
                    SettingsScreenLink(tab: .chat)
                    SettingsChatApprovalsRow(preferences: $preferences)
                }
            }
        }
    }
}

/// Food labels: which model does the labelling, auto-labelling new foods and
/// recipes, plus a sweep for whatever's still unlabelled. Shown whenever
/// there's a provider worth picking at all — on-device or Private Cloud
/// Compute support, or an account that could have an AI assistant connected —
/// hidden entirely otherwise, since every row would do nothing.
struct SettingsFoodLabelsSection: View {
    @Environment(AppModeManager.self) private var appModeManager
    @Environment(FoodLabeler.self) private var foodLabeler

    var body: some View {
        if foodLabeler.deviceCapableOfLabeling || !appModeManager.isLocal {
            LedgerFormSection(L10n.foodLabelsSectionTitle, footer: L10n.foodLabelProviderFooter, endsOnRow: true) {
                SettingsFoodLabelProviderPicker()
                // The rows below only do anything once the chosen provider can
                // actually produce a result right now (`isAvailable` — false for
                // "AI assistant (MCP)" by design, or for a provider this device
                // can't run).
                if foodLabeler.isAvailable {
                    SettingsAutoLabelRows()
                }
            }
        }
    }
}

private struct SettingsFoodLabelProviderPicker: View {
    @Environment(AppModeManager.self) private var appModeManager
    /// Mirrors the stored choice, which SwiftUI does not observe.
    @State private var selected = FoodLabelProviderSettings.selected

    private var valueLabel: String {
        switch selected {
        case .automatic: L10n.foodLabelProviderAutomatic
        case .onDeviceOnly: L10n.foodLabelProviderOnDevice
        case .privateCloudCompute: L10n.foodLabelProviderPrivateCloud
        case .mcp: L10n.foodLabelProviderMcp
        }
    }

    var body: some View {
        LedgerChoiceRow(L10n.foodLabelProviderTitle, selection: Binding(
            get: { selected },
            set: {
                FoodLabelProviderSettings.selected = $0
                selected = $0
            }
        ), valueLabel: valueLabel) {
            Text(L10n.foodLabelProviderAutomatic).tag(FoodLabelProvider.automatic)
            Text(L10n.foodLabelProviderOnDevice).tag(FoodLabelProvider.onDeviceOnly)
            // Hidden, not just disabled, when Apple doesn't authorize
            // Private Cloud Compute here (e.g. no entitlement) — same
            // gating as the AI Estimation toggle.
            if PrivateCloudComputeSettings.isSupported {
                Text(L10n.foodLabelProviderPrivateCloud).tag(FoodLabelProvider.privateCloudCompute)
            }
            // MCP is a server-only feature — hidden in Local mode.
            if !appModeManager.isLocal {
                Text(L10n.foodLabelProviderMcp).tag(FoodLabelProvider.mcp)
            }
        }
    }
}

private struct SettingsAutoLabelRows: View {
    @Environment(FoodRepository.self) private var foodRepository
    @Environment(RecipeRepository.self) private var recipeRepository
    @Environment(FoodLabelSweepController.self) private var sweep

    private var unlabeledSummary: String {
        if sweep.isRunning {
            return L10n.foodLabelSweepProgress(sweep.progress.done, sweep.progress.total)
        }
        return L10n.unlabeledCount(
            foods: foodRepository.unlabeledLocalFoods().count,
            recipes: recipeRepository.unlabeledLocalRecipes().count
        )
    }

    var body: some View {
        SettingMirroredToggleRow(
            L10n.autoLabelToggleLabel,
            supportingText: L10n.autoLabelToggleFooter,
            read: { FoodAutoLabelSettings.isEnabled },
            write: { FoodAutoLabelSettings.isEnabled = $0 }
        )
        SettingNavRow(L10n.labelUnlabeledFoods, supportingText: unlabeledSummary) {
            LabelUnlabeledFoodsView()
        }
    }
}

/// Enhance Foods: Open Food Facts scores and label details for barcode foods
/// that lack them, and on a server that does it, Swiss Food Composition
/// Database nutrients for generic foods. No AI involved, so it sits with the food screens rather
/// than behind the food-labels gate. Always present: removing a
/// NavigationLink pops its destination, and the count changes while the
/// screen is open.
struct SettingsEnhanceFoodsRow: View {
    @Environment(FoodEnrichmentController.self) private var foodEnrichment

    var body: some View {
        SettingNavRow(
            L10n.enhanceFoods,
            supportingText: L10n.enhanceFoodsFooter(genericFoods: foodEnrichment.checksGenericFoods),
            value: foodEnrichment.settingsSummary
        ) {
            EnhanceFoodsView()
        }
    }
}

struct SettingsHelpSection: View {
    @Binding var showHelpCenter: Bool
    @AppStorage(TipSettings.enabledKey) private var tipsEnabled = true

    var body: some View {
        LedgerFormSection(L10n.settingsSectionHelp, endsOnRow: true) {
            SettingActionRow(L10n.helpAndGuides, systemImage: "arrow.up.right") {
                showHelpCenter = true
            }
            LedgerToggleRow(
                L10n.showTips,
                supportingText: tipsEnabled ? L10n.showTipsOnFooter : L10n.showTipsOffFooter,
                isOn: $tipsEnabled
            )
            .onChange(of: tipsEnabled) { _, enabled in
                TipSettings.isEnabled = enabled
                // Tips already dismissed only come back through a
                // datastore reset, which TipKit allows only before
                // `Tips.configure` — so on the next launch.
                UserDefaults.standard.set(enabled, forKey: BissbilanzApp.resetTipsOnLaunchKey)
            }
        }
    }
}

/// Discovering the quick-add Siri Shortcut. Sits down here (pinned above the
/// list it read as stuck) with a persisted binding so dismissing it sticks —
/// `SiriTipView` doesn't remember that on its own. Apple's own tip view, like
/// the Sign in with Apple button.
struct SettingsSiriSection: View {
    @AppStorage("show_siri_log_food_tip") private var showSiriLogFoodTip = true

    var body: some View {
        if showSiriLogFoodTip {
            SiriTipView(intent: LogFoodIntent(), isVisible: $showSiriLogFoodTip)
        }
    }
}

struct SettingsAboutSection: View {
    private var version: String {
        Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "1.0"
    }

    var body: some View {
        LedgerFormSection(L10n.about, endsOnRow: true) {
            LedgerValueRow(label: L10n.version, value: version)
            SettingLinkRow(L10n.privacyPolicy, destination: URL(string: "https://bissbilanz.orellbuehler.ch/privacy")!)
            #if DEBUG
            // Developer-only: verify the Sentry pipeline end-to-end.
            // Greyed out unless the build was made with a SENTRY_DSN.
            SettingActionRow("Send Sentry Test Event") {
                ErrorReporter.sendTestEvent()
            }
            .disabled(!ErrorReporter.isEnabled)
            #endif
        }
    }
}
