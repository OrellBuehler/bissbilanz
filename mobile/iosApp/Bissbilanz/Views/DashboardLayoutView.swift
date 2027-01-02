import SwiftUI

/// Reorder/visibility editor for the dashboard's widgets — Apple's Health/
/// Fitness "Edit" pattern: a `List` pinned into edit mode so the grip handles
/// on the trailing edge come for free from `.onMove`, plus a `Toggle` per row
/// for visibility. `DashboardSection.isDashboardCard` is the single source of
/// truth for which keys get a row here and on the dashboard itself — `summary`
/// (the macro header), `streaks` (no dashboard card exists) and the
/// `day-properties` placeholder (kept for older builds) never do, and `training`
/// only while Training is switched on.
struct DashboardLayoutView: View {
    @Environment(PreferencesRepository.self) private var preferencesRepository

    @State private var preferences: Preferences = .defaults
    @State private var order: [String] = []
    @State private var errorMessage: String?

    private var rows: [DashboardSection] {
        order.filter(isRow).compactMap(DashboardSection.init(rawValue:))
    }

    var body: some View {
        List {
            Section {
                ratingPromptRow
                ForEach(rows, id: \.self) { section in
                    row(for: section)
                }
                .onMove(perform: move)
                SettingsListCaption(L10n.ledgerSettingsCardOrderHint)
            } header: {
                SettingsListHeader(L10n.ledgerSettingsCardOrder)
            }
        }
        .ledgerList()
        .environment(\.defaultMinListRowHeight, 1)
        .environment(\.editMode, .constant(.active))
        .navigationTitle(L10n.dashboardLayout)
        .navigationBarTitleDisplayMode(.inline)
        .task { load() }
        .alert(
            L10n.error,
            isPresented: .init(get: { errorMessage != nil }, set: { if !$0 { errorMessage = nil } })
        ) {
            Button(L10n.ok, role: .cancel) {}
        } message: {
            if let errorMessage { Text(errorMessage) }
        }
    }

    /// "How was it?" has no key in `widgetOrder`: it can be hidden, not moved.
    private var ratingPromptRow: some View {
        HStack(spacing: 12) {
            LedgerRowLabel(label: L10n.ratingPromptTitle, supportingText: L10n.ratingPromptSettingDescription)
                .accessibilityElement(children: .combine)
            Toggle("", isOn: Binding(
                get: { preferences.showsRatingPrompt },
                set: { newValue in
                    Task {
                        await apply(PreferencesUpdate(showRatingPromptWidget: newValue), section: "rating-prompt")
                    }
                }
            ))
            .labelsHidden()
            .accessibilityLabel(L10n.ratingPromptTitle)
        }
        .padding(.vertical, 10)
        .frame(minHeight: SettingsMetric.rowHeight)
        .moveDisabled(true)
        .ledgerListRow()
    }

    private func row(for section: DashboardSection) -> some View {
        HStack(spacing: 12) {
            LedgerRowLabel(label: title(for: section), supportingText: description(for: section))
                .accessibilityElement(children: .combine)
            if section.hasVisibilityToggle {
                Toggle("", isOn: Binding(
                    get: { section.isEnabled(in: preferences) },
                    set: { newValue in Task { await setEnabled(section, newValue) } }
                ))
                .labelsHidden()
                .accessibilityLabel(title(for: section))
            }
        }
        .padding(.vertical, 10)
        .frame(minHeight: SettingsMetric.rowHeight)
        .moveDisabled(false)
        .ledgerListRow()
    }

    // MARK: - Data

    private func isRow(_ key: String) -> Bool {
        guard let section = DashboardSection(rawValue: key) else { return false }
        return section.isDashboardCard && (section != .training || preferences.trainingEnabled == true)
    }

    private static func order(of preferences: Preferences) -> [String] {
        DashboardSection.normalizedOrder(preferences.widgetOrder, training: preferences.trainingEnabled == true)
    }

    private func load() {
        preferences = preferencesRepository.preferences() ?? .defaults
        order = Self.order(of: preferences)
    }

    /// `onMove` reports indices into `rows` (the sections that actually get a
    /// row), so the move is applied to that same filtered view of `order`
    /// first. Keys without a row — `summary`, `streaks`, the `day-properties`
    /// placeholder, `training` while it is switched off, and any future server key this build doesn't recognize
    /// yet — are then reinserted at
    /// the absolute index they held before the move: their own position
    /// doesn't affect rendering, so keeping them roughly where they were is
    /// enough, and nothing is ever dropped from the round-trip.
    private func move(from source: IndexSet, to destination: Int) {
        var visible = order.filter(isRow)
        visible.move(fromOffsets: source, toOffset: destination)

        var result = visible
        for (index, key) in order.enumerated() where !isRow(key) {
            result.insert(key, at: min(index, result.count))
        }
        order = result
        Task { await persistOrder() }
    }

    private func persistOrder() async {
        var update = PreferencesUpdate()
        update.widgetOrder = order
        do {
            preferences = try await preferencesRepository.update(update)
            order = Self.order(of: preferences)
        } catch {
            ErrorReporter.captureWarning(
                "Dashboard layout reorder failed",
                context: ["reason": ErrorReporter.reason(for: error)]
            )
            errorMessage = L10n.error
            let restored = preferencesRepository.preferences() ?? preferences
            preferences = restored
            order = Self.order(of: restored)
        }
    }

    private func setEnabled(_ section: DashboardSection, _ value: Bool) async {
        var update = PreferencesUpdate()
        section.applyVisibility(value, to: &update)
        await apply(update, section: section.rawValue)
    }

    private func apply(_ update: PreferencesUpdate, section: String) async {
        do {
            preferences = try await preferencesRepository.update(update)
        } catch {
            ErrorReporter.captureWarning(
                "Dashboard widget toggle failed",
                context: ["reason": ErrorReporter.reason(for: error), "section": section]
            )
            errorMessage = L10n.error
            preferences = preferencesRepository.preferences() ?? preferences
        }
    }

    // MARK: - Copy

    private func title(for section: DashboardSection) -> String {
        switch section {
        case .fasting: L10n.fasting
        case .water: L10n.dayWaterTitle
        case .activity: L10n.dayActivityTitle
        case .training: L10n.trainingTitle
        case .notes: L10n.dayNotesTitle
        case .chart: L10n.caloriesTrend
        case .favorites: L10n.favorites
        case .recipeSuggestions: L10n.recipeSuggestions
        case .supplements: L10n.supplements
        case .weight: L10n.weight
        case .mealBreakdown: L10n.mealBreakdown
        case .topFoods: L10n.topFoods
        case .sleep: L10n.sleep
        case .daylog: L10n.dashboardSectionDayLogTitle
        case .streaks, .summary, .dayProperties: ""
        }
    }

    private func description(for section: DashboardSection) -> String {
        switch section {
        case .fasting: L10n.dashboardSectionFastingDescription
        case .water: L10n.dashboardSectionWaterDescription
        case .activity: L10n.dashboardSectionActivityDescription
        case .training: L10n.trainingWidgetDesc
        case .notes: L10n.dashboardSectionNotesDescription
        case .chart: L10n.dashboardSectionChartDescription
        case .favorites: L10n.dashboardSectionFavoritesDescription
        case .recipeSuggestions: L10n.dashboardSectionRecipeSuggestionsDescription
        case .supplements: L10n.dashboardSectionSupplementsDescription
        case .weight: L10n.dashboardSectionWeightDescription
        case .mealBreakdown: L10n.dashboardSectionMealBreakdownDescription
        case .topFoods: L10n.dashboardSectionTopFoodsDescription
        case .sleep: L10n.dashboardSectionSleepDescription
        case .daylog: L10n.dashboardSectionDayLogDescription
        case .streaks, .summary, .dayProperties: ""
        }
    }
}
