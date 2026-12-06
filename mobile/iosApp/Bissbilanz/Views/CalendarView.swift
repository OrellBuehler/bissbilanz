import SwiftUI

/// The month as a ledger grid: mono day numbers on hairlines, today circled
/// in ink, each logged day with its calories and a short bar for its state
/// (goal met, over, logged; against the day's activity-adjusted goal), then
/// the month's totals.
struct CalendarView: View {
    @Environment(BissbilanzAPI.self) private var api
    @Environment(AppModeManager.self) private var appModeManager
    @Environment(EntryRepository.self) private var entryRepository
    @Environment(GoalsRepository.self) private var goalsRepository
    @Environment(PreferencesRepository.self) private var preferencesRepository
    /// Pushed (Settings) rather than a tab root: the native bar stays then,
    /// with its back button.
    @Environment(\.isPresented) private var isPresented

    @State private var currentMonth = Date()
    @State private var calendarDays: [CalendarDay] = []
    @State private var isLoading = true

    private var year: Int {
        Calendar.current.component(.year, from: currentMonth)
    }

    private var month: Int {
        Calendar.current.component(.month, from: currentMonth)
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                LedgerScreenHeader(
                    eyebrow: isPresented ? nil : L10n.calendar,
                    title: LedgerDateFormat.monthYear(currentMonth)
                ) {
                    LedgerIconButton(systemImage: "chevron.left", accessibilityLabel: L10n.previousMonth) {
                        currentMonth = currentMonth.adding(months: -1)
                    }
                    LedgerIconButton(systemImage: "chevron.right", accessibilityLabel: L10n.nextMonth) {
                        currentMonth = currentMonth.adding(months: 1)
                    }
                    .padding(.trailing, -10)
                }

                CalendarMonthGrid(month: currentMonth, days: calendarDays)
                    .padding(.top, 22)

                CalendarLegend()
                    .padding(.top, 14)

                if !calendarDays.isEmpty {
                    CalendarMonthStats(month: currentMonth, days: calendarDays)
                        .padding(.top, 30)
                }
            }
            .padding(.horizontal, Ledger.Metric.screenPadding)
            .padding(.top, isPresented ? 12 : 8)
            .padding(.bottom, Ledger.Metric.screenPadding)
        }
        .ledgerScreenBackground()
        .ledgerStatusBarBackground()
        .navigationTitle(L10n.calendar)
        .navigationBarTitleDisplayMode(.inline)
        .ledgerNavigationBar(isRoot: !isPresented)
        .task { await loadData() }
        .onChange(of: currentMonth) { _, _ in
            Task { await loadData() }
        }
    }

    private func loadData() async {
        isLoading = true
        if appModeManager.isLocal {
            // In Local mode the local store holds every entry, so the month
            // is aggregated locally instead of asking the server.
            calendarDays = entryRepository.calendarDays(
                year: year,
                month: month,
                calorieGoal: goalsRepository.goals()?.calorieGoal,
                preferences: preferencesRepository.preferences() ?? .defaults
            )
        } else {
            do {
                try? await goalsRepository.refresh()
                let days = try await api.getCalendarStats(month: month, year: year)
                calendarDays = CalendarDay.days(
                    from: days,
                    calorieGoal: goalsRepository.goals()?.calorieGoal,
                    preferences: preferencesRepository.preferences() ?? .defaults
                )
            } catch {
                ErrorReporter.captureWarning("Calendar stats fetch failed", context: ["reason": ErrorReporter.reason(for: error)])
                calendarDays = []
            }
        }
        isLoading = false
    }
}

/// A day's state as the calendar marks it.
private enum CalendarDayState {
    case goalMet
    case over
    case logged

    init?(_ day: CalendarDay?) {
        guard let day, day.calories > 0 else { return nil }
        if day.metGoal {
            self = .goalMet
        } else if day.hasGoal {
            self = .over
        } else {
            self = .logged
        }
    }

    var tint: Color {
        switch self {
        case .goalMet: Ledger.positive
        case .over: Ledger.destructive
        case .logged: Ledger.accent
        }
    }

    /// The non-colour cue for Differentiate Without Color.
    var symbol: String {
        switch self {
        case .goalMet: "checkmark"
        case .over: "arrow.up"
        case .logged: "circle.fill"
        }
    }
}

private struct CalendarMonthGrid: View {
    let month: Date
    let days: [CalendarDay]

    private let columns = Array(repeating: GridItem(.flexible(), spacing: 0), count: 7)

    var body: some View {
        // Date-string → day, so each cell is an O(1) lookup instead of a
        // linear scan (the grid renders 28–42 cells per month).
        let dayMap = Dictionary(days.map { ($0.date, $0) }, uniquingKeysWith: { first, _ in first })
        VStack(spacing: 0) {
            LazyVGrid(columns: columns, spacing: 0) {
                ForEach(Array(L10n.weekdayHeaders.enumerated()), id: \.offset) { _, day in
                    Text(day)
                        .ledgerType(.eyebrow)
                        .foregroundStyle(Ledger.secondary)
                        .frame(maxWidth: .infinity)
                        .padding(.bottom, 8)
                        .accessibilityHidden(true)
                }
            }
            Rectangle()
                .fill(Ledger.rule)
                .frame(height: Ledger.Metric.rule)
            LazyVGrid(columns: columns, spacing: 0) {
                ForEach(CalendarGrid.cells(for: month)) { cell in
                    switch cell {
                    case .spacer:
                        CalendarCellFrame { Color.clear }
                    case let .day(dayNum, dateStr):
                        // Label-based link, like the dashboard's meal cards:
                        // a value-based link resolved through a
                        // `navigationDestination(for: String.self)` registration
                        // intermittently stops resolving on recent iOS releases and
                        // pushes the empty placeholder page — a black screen with a
                        // warning triangle — instead of the day log.
                        NavigationLink {
                            DayLogView(date: dateStr)
                        } label: {
                            CalendarDayCell(
                                dayNum: dayNum,
                                calendarDay: dayMap[dateStr],
                                isToday: dateStr == DateFormatting.today
                            )
                        }
                        .buttonStyle(.ledgerPress)
                    }
                }
            }
        }
    }
}

/// One cell of the grid with the hairlines on its trailing and bottom edges.
private struct CalendarCellFrame<Content: View>: View {
    @ViewBuilder let content: Content

    @ScaledMetric(relativeTo: .subheadline) private var height: CGFloat = 64

    var body: some View {
        content
            .frame(maxWidth: .infinity, minHeight: height)
            .overlay(alignment: .bottom) {
                Rectangle().fill(Ledger.hairline).frame(height: Ledger.Metric.hairline)
            }
            .overlay(alignment: .trailing) {
                Rectangle().fill(Ledger.hairline).frame(width: Ledger.Metric.hairline)
            }
    }
}

private struct CalendarDayCell: View {
    let dayNum: Int
    let calendarDay: CalendarDay?
    var isToday = false

    @Environment(\.accessibilityDifferentiateWithoutColor) private var differentiateWithoutColor
    @ScaledMetric(relativeTo: .subheadline) private var todayRing: CGFloat = 28

    private var state: CalendarDayState? {
        CalendarDayState(calendarDay)
    }

    private var accessibilityText: String {
        var parts = [String(dayNum)]
        if isToday { parts.append(L10n.today) }
        if let day = calendarDay, day.calories > 0 {
            parts.append(L10n.caloriesAmount(Int(day.calories)))
            if day.metGoal { parts.append(L10n.intentDayGoalMet) }
        } else {
            parts.append(L10n.noEntries)
        }
        return parts.joined(separator: ", ")
    }

    var body: some View {
        CalendarCellFrame {
            VStack(spacing: 4) {
                Text(verbatim: "\(dayNum)")
                    .ledgerType(isToday ? .metaLargeStrong : .metaLarge)
                    .foregroundStyle(state == nil && !isToday ? Ledger.tertiary : Ledger.ink)
                    .frame(width: todayRing, height: todayRing)
                    .overlay {
                        if isToday {
                            Circle().strokeBorder(Ledger.ink, lineWidth: Ledger.Metric.rule)
                        }
                    }
                if let day = calendarDay, let state {
                    Text(MacroFormat.kcal(day.calories))
                        .ledgerType(.meta)
                        .foregroundStyle(Ledger.secondary)
                        .lineLimit(1)
                        .minimumScaleFactor(0.6)
                    HStack(spacing: 2) {
                        Capsule()
                            .fill(state.tint)
                            .frame(width: 22, height: 3)
                        if differentiateWithoutColor {
                            Image(systemName: state.symbol)
                                .font(.ledger(.caption2, weight: .bold))
                                .imageScale(.small)
                                .foregroundStyle(Ledger.ink)
                        }
                    }
                    .accessibilityHidden(true)
                }
            }
            .padding(.vertical, 6)
        }
        .contentShape(Rectangle())
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(accessibilityText)
    }
}

private struct CalendarLegend: View {
    var body: some View {
        HStack(spacing: 16) {
            LedgerLegendKey(mark: .line, label: L10n.onTarget, tint: Ledger.positive)
            LedgerLegendKey(mark: .line, label: L10n.ledgerInsightOver, tint: Ledger.destructive)
            LedgerLegendKey(mark: .line, label: L10n.hasEntries, tint: Ledger.accent)
        }
        .accessibilityElement(children: .combine)
    }
}

/// The month's days logged, days on target and average calories as columns.
private struct CalendarMonthStats: View {
    let month: Date
    let days: [CalendarDay]

    private var columns: [LedgerMacroColumn] {
        let logged = days.filter { $0.calories > 0 }
        let onTarget = days.count(where: \.metGoal)
        let average = logged.isEmpty ? 0 : logged.reduce(0.0) { $0 + $1.calories } / Double(logged.count)
        return [
            LedgerMacroColumn(id: "logged", label: L10n.daysLogged, value: "\(logged.count)"),
            LedgerMacroColumn(id: "target", label: L10n.daysOnTarget, value: "\(onTarget)"),
            LedgerMacroColumn(
                id: "average",
                label: L10n.avgCalories,
                value: "\(Int(average))",
                suffix: " kcal"
            ),
        ]
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            LedgerSectionHeader(LedgerDateFormat.monthYear(month))
            LedgerMacroColumns(columns: columns)
        }
    }
}
