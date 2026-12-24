import SwiftUI

/// The tab bar editor: the tabs between Home and Settings in the order the
/// bar shows them (drag to reorder, minus to remove), the screens that can
/// still be added, and the tab the app opens on. A `List` pinned into edit
/// mode for the grip handles, as in `DashboardLayoutView`. The rules live in
/// `TabBarLayout`.
struct TabSelectionView: View {
    @Environment(AppModeManager.self) private var appModeManager
    @Environment(PreferencesRepository.self) private var preferencesRepository
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @AppStorage(TabBarLayout.storageKey) private var selectedTabsRaw: String = TabBarLayout.defaultRaw
    @AppStorage(TabBarLayout.landingStorageKey) private var landingTabRaw: String = TabBarLayout.homeId
    @ScaledMetric(relativeTo: .body) private var glyphSize: CGFloat = 18

    private var layout: TabBarLayout {
        TabBarLayout(raw: selectedTabsRaw, training: preferencesRepository.isTrainingEnabled)
    }

    private var isSignedIn: Bool {
        !appModeManager.isLocal
    }

    private var chosenTabs: [NavigableTab] {
        layout.visibleTabs(signedIn: isSignedIn)
    }

    private var otherTabs: [NavigableTab] {
        let chosen = chosenTabs
        return layout.candidates.filter { !chosen.contains($0) }
    }

    private var isFull: Bool {
        chosenTabs.count >= TabBarLayout.maxTabs
    }

    var body: some View {
        List {
            Section {
                ForEach(chosenTabs) { tab in
                    chosenRow(tab)
                }
                .onMove(perform: move)
                SettingsListCaption(L10n.tabBarChosenFooter)
            } header: {
                SettingsListHeader(L10n.tabBarChosenHeader) {
                    Text(verbatim: "\(chosenTabs.count)/\(TabBarLayout.maxTabs)")
                        .ledgerType(.rowValueStrong)
                        .foregroundStyle(Ledger.ink)
                        .accessibilityLabel(L10n.tabBarCount(chosenTabs.count, of: TabBarLayout.maxTabs))
                }
            }

            Section {
                ForEach(otherTabs) { tab in
                    availableRow(tab)
                }
                if isFull {
                    SettingsListCaption(L10n.tabBarFullHint(TabBarLayout.maxTabs))
                }
            } header: {
                SettingsListHeader(L10n.tabBarAvailableHeader)
            }

            Section {
                landingPicker
                    .ledgerListRow()
                    .listRowSeparator(.hidden)
                SettingsListCaption(L10n.openAppOnFooter)
            } header: {
                SettingsListHeader(L10n.ledgerSettingsStartScreen)
            }
        }
        .ledgerList()
        .environment(\.defaultMinListRowHeight, 1)
        .environment(\.editMode, .constant(.active))
        .navigationTitle(L10n.navigationTabs)
        .navigationBarTitleDisplayMode(.inline)
    }

    // MARK: - Rows

    private func chosenRow(_ tab: NavigableTab) -> some View {
        let canRemove = layout.canRemove(tab, signedIn: isSignedIn)
        return HStack(spacing: 8) {
            Button {
                remove(tab)
            } label: {
                Image(systemName: "minus.circle")
                    .font(.system(size: glyphSize, weight: .medium))
                    .foregroundStyle(canRemove ? Ledger.destructive : Ledger.tertiary)
                    .frame(minWidth: Ledger.Metric.touchTarget, minHeight: Ledger.Metric.touchTarget)
                    .contentShape(Rectangle())
            }
            // Borderless so the button keeps its own tap while the list is
            // in edit mode, where row selection is off.
            .buttonStyle(.borderless)
            .disabled(!canRemove)
            .accessibilityLabel(L10n.tabBarRemove(tab.label))
            .padding(.leading, -12)

            Text(tab.label)
                .ledgerType(.bodyDense)
                .foregroundStyle(Ledger.ink)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        .alignmentGuide(.listRowSeparatorLeading) { _ in 0 }
        .ledgerListRow()
    }

    private func availableRow(_ tab: NavigableTab) -> some View {
        let needsAccount = !tab.isAvailable(signedIn: isSignedIn)
        let canAdd = layout.canAdd(tab, signedIn: isSignedIn)
        return Button {
            update(layout.adding(tab, signedIn: isSignedIn))
        } label: {
            HStack(spacing: 8) {
                Image(systemName: "plus")
                    .font(.system(size: glyphSize, weight: .semibold))
                    .foregroundStyle(canAdd ? Ledger.accent : Ledger.tertiary)
                    .frame(minWidth: Ledger.Metric.touchTarget, minHeight: Ledger.Metric.touchTarget)
                    .padding(.leading, -12)
                LedgerRowLabel(
                    label: tab.label,
                    supportingText: needsAccount ? L10n.tabBarRequiresAccount : nil,
                    color: canAdd ? Ledger.ink : Ledger.tertiary,
                    supportingColor: canAdd ? Ledger.secondary : Ledger.tertiary
                )
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.borderless)
        .disabled(!canAdd)
        .accessibilityLabel(L10n.tabBarAdd(tab.label))
        .accessibilityHint(addHint(needsAccount: needsAccount, canAdd: canAdd))
        .alignmentGuide(.listRowSeparatorLeading) { _ in 0 }
        .ledgerListRow()
    }

    private func addHint(needsAccount: Bool, canAdd: Bool) -> String {
        if needsAccount {
            return L10n.tabBarRequiresAccount
        }
        return canAdd ? "" : L10n.tabBarFullHint(TabBarLayout.maxTabs)
    }

    private var landingLabel: String {
        let landing = layout.landingTab(landingTabRaw, signedIn: isSignedIn)
        return chosenTabs.first { $0.rawValue == landing }?.label ?? L10n.home
    }

    private var landingPicker: some View {
        LedgerChoiceRow(L10n.openAppOn, selection: Binding(
            get: { layout.landingTab(landingTabRaw, signedIn: isSignedIn) },
            set: { landingTabRaw = $0 }
        ), valueLabel: landingLabel, divider: false) {
            Text(L10n.home).tag(TabBarLayout.homeId)
            ForEach(chosenTabs) { tab in
                Text(tab.label).tag(tab.rawValue)
            }
        }
    }

    // MARK: - Changes

    private func remove(_ tab: NavigableTab) {
        let removed = layout.removing(tab, signedIn: isSignedIn)
        guard removed != layout else { return }
        update(removed)
        landingTabRaw = TabBarLayout.landing(landingTabRaw, afterRemoving: tab)
    }

    private func move(from source: IndexSet, to destination: Int) {
        update(layout.moving(fromOffsets: source, toOffset: destination, signedIn: isSignedIn))
    }

    private func update(_ newLayout: TabBarLayout) {
        guard newLayout != layout else { return }
        withAnimation(reduceMotion ? nil : .default) {
            selectedTabsRaw = newLayout.raw
        }
    }
}
