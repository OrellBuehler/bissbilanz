import SwiftUI

/// The switch that adds the training screens, and how effort is asked and shown.
struct SettingsTrainingSection: View {
    @Environment(PreferencesRepository.self) private var preferencesRepository
    @Environment(AppModeManager.self) private var appModeManager
    @Binding var preferences: Preferences

    @AppStorage(TabBarLayout.storageKey) private var tabsRaw: String = TabBarLayout.defaultRaw
    @AppStorage(TabBarLayout.landingStorageKey) private var landingRaw: String = TabBarLayout.homeId
    @AppStorage(TabBarLayout.replacedStorageKey) private var replacedRaw: String = ""
    @State private var asksForTab = false

    /// Not offered while the server does not know the module.
    private var isAvailable: Bool {
        appModeManager.isLocal || preferences.trainingEnabled != nil
    }

    private var isOn: Bool {
        preferences.trainingEnabled == true
    }

    private var layout: TabBarLayout {
        TabBarLayout(raw: tabsRaw, training: true)
    }

    private var isSignedIn: Bool {
        !appModeManager.isLocal
    }

    var body: some View {
        if isAvailable {
            LedgerFormSection(L10n.trainingSettings, endsOnRow: true) {
                LedgerToggleRow(
                    L10n.trainingSettingsEnable,
                    supportingText: L10n.trainingSettingsEnableDesc,
                    isOn: Binding(get: { isOn }, set: { switchTraining(on: $0) })
                )
                .accessibilityIdentifier("settings.training")
                if isOn {
                    choices
                    WorkoutAlertRow()
                }
            }
            .looksForAlertAccess()
            .sheet(isPresented: $asksForTab) {
                TrainingTabSheet(tabs: layout.visibleTabs(signedIn: isSignedIn), onReplace: replace)
                    .ledgerSheet()
            }
        }
    }

    @ViewBuilder private var choices: some View {
        LedgerChoiceRow(
            L10n.trainingSettingsPrompt,
            supportingText: L10n.trainingSettingsPromptDesc,
            selection: Binding(
                get: { EffortPrompt(stored: preferences.effortPrompt) },
                set: { prompt in save { $0.effortPrompt = prompt.rawValue } }
            ),
            options: EffortPrompt.allCases,
            title: { name($0) }
        )
        LedgerChoiceRow(
            L10n.trainingSettingsScale,
            selection: Binding(
                get: { EffortScale(stored: preferences.effortScale) },
                set: { scale in save { $0.effortScale = scale.rawValue } }
            ),
            options: EffortScale.allCases,
            title: { $0 == .rpe ? L10n.trainingScaleRpe : L10n.trainingScaleLeft }
        )
    }

    private func name(_ prompt: EffortPrompt) -> String {
        switch prompt {
        case .last: L10n.trainingPromptLast
        case .every: L10n.trainingPromptEvery
        case .never: L10n.trainingPromptNever
        }
    }

    private func save(_ change: (inout PreferencesUpdate) -> Void) {
        var changes = PreferencesUpdate()
        change(&changes)
        let update = changes
        Task {
            preferences = await (try? preferencesRepository.update(update))
                ?? (preferencesRepository.preferences() ?? .defaults)
        }
    }

    // MARK: - Tab

    /// Training gets a free place in the tab bar; in a full one the user chooses which tab goes.
    private func switchTraining(on isOn: Bool) {
        save { $0.trainingEnabled = isOn }
        if !isOn {
            tabsRaw = layout.removingTraining(restoring: NavigableTab(rawValue: replacedRaw)).raw
            landingRaw = TabBarLayout.landing(landingRaw, afterRemoving: .training)
            replacedRaw = ""
        } else if layout.canAdd(.training, signedIn: isSignedIn) {
            tabsRaw = layout.adding(.training, signedIn: isSignedIn).raw
        } else if !layout.visibleTabs(signedIn: isSignedIn).contains(.training) {
            asksForTab = true
        }
    }

    private func replace(_ tab: NavigableTab) {
        tabsRaw = layout.addingTraining(replacing: tab, signedIn: isSignedIn).raw
        landingRaw = TabBarLayout.landing(landingRaw, afterRemoving: tab)
        replacedRaw = tab.rawValue
        asksForTab = false
    }
}

/// With a full bar, Training has to take the place of a tab, or stays under More only.
struct TrainingTabSheet: View {
    private static let suggested = NavigableTab.favorites

    let tabs: [NavigableTab]
    let onReplace: (NavigableTab) -> Void

    @Environment(\.dismiss) private var dismiss

    /// The suggested one first.
    private var choices: [NavigableTab] {
        tabs.filter { $0 == Self.suggested } + tabs.filter { $0 != Self.suggested }
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 8) {
                    LedgerScreenHeader(title: L10n.trainingTabQuestion) {
                        Button(L10n.close) { dismiss() }
                            .buttonStyle(.ledgerQuiet)
                    }
                    LedgerFormNote(L10n.trainingTabQuestionDesc)
                    VStack(alignment: .leading, spacing: 0) {
                        ForEach(choices) { tab in
                            SettingActionRow(L10n.trainingTabInstead(tab.label)) { onReplace(tab) }
                                .accessibilityIdentifier("training.replace.\(tab.rawValue)")
                        }
                        SettingActionRow(L10n.trainingTabMore, divider: false) { dismiss() }
                    }
                }
                .padding(.top, 14)
                .padding(.bottom, Ledger.Metric.screenPadding)
                .ledgerScreenPadding()
            }
            .toolbar(.hidden, for: .navigationBar)
        }
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
    }
}
