import Charts
import SwiftUI

// The Overview tab's sections in the Ledger grammar, each its own view: a
// section header (collapsible, under the same `insights.<id>.collapsed` key
// as Android's), one figure, a chart, scale or split bar, then a short
// ledger. The data is loaded by `InsightsView`; nothing here fetches.

struct InsightsOverview: View {
    let isLoading: Bool
    let isLocal: Bool
    let range: Int
    let streaks: StreaksResponse?
    let dailyStats: [DailyStatsEntry]
    let goals: Goals?
    /// The activity goal adjustment: each day is judged against its raised goals.
    var preferences: Preferences = .defaults
    let mealBreakdown: [MealBreakdownEntry]
    let calendarMonth: Date
    let calendarDays: [CalendarDay]
    let weekly: MacroTotals?
    let monthly: MacroTotals?
    let topFoods: [TopFoodEntry]
    let onMonthStep: (Int) -> Void
    let onMacroSources: (MacroKind) -> Void

    /// Meals with a finite, positive calorie share. An all-zero (or NaN)
    /// breakdown has nothing to split; the pie this replaced trapped on it
    /// (the "90d then back to 7d" crash on an empty week).
    private var plottableMeals: [MealBreakdownEntry] {
        let meals = mealBreakdown.filter { $0.calories.isFinite && $0.calories > 0 }
        let total = meals.reduce(0.0) { $0 + $1.calories }
        return total.isFinite ? meals : []
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 30) {
            if isLoading {
                LoadingView()
            } else {
                if isLocal {
                    // Weekly/monthly stats, streaks, top foods and the meal
                    // breakdown are all server-computed; the analytics tabs
                    // are not, and work offline.
                    OverviewNote(text: L10n.insightsMoreWithAccount)
                }
                // Streaks are overall rather than range-dependent, but they
                // belong to the overview rather than above the tab picker.
                if let streaks {
                    OverviewStreaksSection(streaks: streaks)
                }
                if !dailyStats.isEmpty {
                    OverviewTrendsSection(dailyStats: dailyStats, calorieGoal: goals?.calorieGoal)
                }
                if let goals, !dailyStats.isEmpty {
                    OverviewMacroBalanceSection(dailyStats: dailyStats, goals: goals, onSources: onMacroSources)
                }
                let meals = plottableMeals
                if !meals.isEmpty {
                    OverviewMealSection(meals: meals)
                }
                if let goals, !dailyStats.isEmpty {
                    OverviewGoalSection(dailyStats: dailyStats, goals: goals, preferences: preferences)
                }
                OverviewCalendarSection(
                    month: calendarMonth,
                    days: calendarDays,
                    calorieGoal: goals?.calorieGoal,
                    onStep: onMonthStep
                )
                if let weekly, let monthly {
                    OverviewComparisonSection(weekly: weekly, monthly: monthly)
                }
                if !topFoods.isEmpty {
                    OverviewTopFoodsSection(foods: topFoods, range: range)
                }
            }
        }
    }
}

/// A quiet line of explanation in the flow of sections.
private struct OverviewNote: View {
    let text: String

    var body: some View {
        Text(text)
            .ledgerType(.bodyDense)
            .foregroundStyle(Ledger.secondary)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.bottom, 12)
    }
}

// MARK: - Streaks

private struct OverviewStreaksSection: View {
    let streaks: StreaksResponse

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            LedgerSectionHeader(L10n.streaks)
            LedgerRow(
                label: L10n.currentStreak,
                value: "\(streaks.currentStreak)",
                valueColor: Ledger.ink,
                valueType: .rowValueLarge
            )
            LedgerRow(
                label: L10n.longestStreak,
                value: "\(streaks.longestStreak)",
                valueColor: Ledger.ink,
                valueType: .rowValueLarge,
                showsDivider: false
            )
        }
    }
}

// MARK: - Trends

/// The average daily calories as the figure, their line over the range with
/// the goal as a dashed rule, then a small line per macro with its average.
private struct OverviewTrendsSection: View {
    let dailyStats: [DailyStatsEntry]
    let calorieGoal: Double?

    private var averageCalories: Double {
        dailyStats.map(\.calories).reduce(0, +) / Double(max(dailyStats.count, 1))
    }

    var body: some View {
        InsightCardView(
            title: L10n.ledgerInsightTrends,
            sectionId: "trends",
            status: L10n.ledgerInsightDays(dailyStats.count)
        ) {
            VStack(alignment: .leading, spacing: 10) {
                InsightHeadline(value: "\(averageCalories.rounded0)", caption: L10n.ledgerInsightKcalAvgDaily)
                OverviewCalorieChart(dailyStats: dailyStats, goal: calorieGoal)
                    .frame(height: 140)
                    .accessibilityLabel(L10n.caloriesTrend)
                    .accessibilityValue(L10n.chartAverageValue(MacroFormat.kcal(averageCalories), unit: L10n.calories))
                LedgerSubLabel(L10n.macroTrends)
                    .padding(.top, 12)
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(MacroKind.allCases) { macro in
                        OverviewMacroTrendRow(
                            label: macro.label,
                            values: dailyStats.map { (date: $0.date, value: macro.value($0)) },
                            tint: macro.color
                        )
                    }
                }
                .ledgerHidingLastDivider()
            }
        }
    }
}

private struct OverviewCalorieChart: View {
    let dailyStats: [DailyStatsEntry]
    let goal: Double?

    var body: some View {
        let dateFormat = LedgerDateFormat.axisDate
        Chart {
            ForEach(dailyStats, id: \.date) { stat in
                LineMark(
                    x: .value("Date", DateFormatting.date(from: stat.date) ?? Date()),
                    y: .value("Calories", stat.calories)
                )
                .foregroundStyle(Ledger.accent)
                .lineStyle(StrokeStyle(lineWidth: 2, lineCap: .round))
                .interpolationMethod(.monotone)
            }
            if let goal, goal > 0 {
                RuleMark(y: .value("Goal", goal))
                    .foregroundStyle(Ledger.ink)
                    .lineStyle(StrokeStyle(lineWidth: 1, dash: [4, 4]))
                    .accessibilityLabel(L10n.dailyGoals)
                    .accessibilityValue(MacroFormat.kcal(goal))
            }
        }
        .chartXAxis {
            AxisMarks(values: .automatic(desiredCount: 4)) { _ in
                AxisGridLine().foregroundStyle(Ledger.hairline)
                AxisValueLabel(format: dateFormat)
                    .font(.ledgerMono(.caption2))
                    .foregroundStyle(Ledger.secondary)
            }
        }
        .chartXScale(range: .plotDimension(endPadding: 16))
        .chartYAxis {
            AxisMarks(position: .leading, values: .automatic(desiredCount: 3)) { value in
                AxisGridLine().foregroundStyle(Ledger.hairline)
                AxisValueLabel {
                    if let number = value.as(Double.self) {
                        Text(MacroFormat.nutrient(number))
                    }
                }
                    .font(.ledgerMono(.caption2))
                    .foregroundStyle(Ledger.secondary)
            }
        }
    }
}

/// One macro: its name and daily average, then its line over the range in
/// the macro's colour, no axes.
private struct OverviewMacroTrendRow: View {
    let label: String
    let values: [(date: String, value: Double)]
    let tint: Color

    private var average: Double {
        values.map(\.value).reduce(0, +) / Double(max(values.count, 1))
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Text(label)
                    .ledgerType(.bodyDense)
                    .foregroundStyle(Ledger.ink)
                    .lineLimit(1)
                Text(L10n.insightsAvgDaily)
                    .ledgerType(.label)
                    .foregroundStyle(Ledger.secondary)
                    .lineLimit(1)
                Spacer(minLength: 8)
                Text(verbatim: "\(average.rounded0) g")
                    .ledgerType(.rowValue)
                    .foregroundStyle(Ledger.secondary)
            }
            Chart {
                ForEach(Array(values.enumerated()), id: \.offset) { _, item in
                    LineMark(
                        x: .value("Date", DateFormatting.date(from: item.date) ?? Date()),
                        y: .value(label, item.value)
                    )
                    .foregroundStyle(tint)
                    .lineStyle(StrokeStyle(lineWidth: 1.5, lineCap: .round))
                    .interpolationMethod(.monotone)
                }
            }
            .chartXAxis(.hidden)
            .chartYAxis(.hidden)
            .frame(height: 36)
            .accessibilityHidden(true)
        }
        .padding(.vertical, 8)
        .ledgerDivider()
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(label)
        .accessibilityValue("\(L10n.average): \(average.rounded0) g")
    }
}

// MARK: - Macro balance

/// The radar of each macro's average against its goal, then the same shares
/// as rows that open the foods behind them.
private struct OverviewMacroBalanceSection: View {
    let dailyStats: [DailyStatsEntry]
    let goals: Goals
    let onSources: (MacroKind) -> Void

    private func share(_ macro: MacroKind) -> Double {
        let average = dailyStats.map { macro.value($0) }.reduce(0, +) / Double(max(dailyStats.count, 1))
        let goal: Double = switch macro {
        case .protein: goals.proteinGoal
        case .carbs: goals.carbGoal
        case .fat: goals.fatGoal
        case .fiber: goals.fiberGoal
        }
        return goal > 0 ? average / goal : 0
    }

    var body: some View {
        let shares = MacroKind.allCases.map { (macro: $0, share: share($0)) }
        InsightCardView(title: L10n.macroBalance, sectionId: "radar") {
            VStack(alignment: .leading, spacing: 10) {
                MacroRadarView(axes: shares.map { ($0.macro.label, $0.share, $0.macro.color) })
                    .frame(height: 240)
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(shares, id: \.macro) { item in
                        Button {
                            onSources(item.macro)
                        } label: {
                            OverviewMacroShareRow(macro: item.macro, share: item.share)
                        }
                        .buttonStyle(.ledgerPress)
                        .accessibilityHint(L10n.macroSourcesHint)
                    }
                }
                .ledgerHidingLastDivider()
            }
        }
    }
}

private struct OverviewMacroShareRow: View {
    let macro: MacroKind
    let share: Double

    @ScaledMetric(relativeTo: .subheadline) private var minHeight: CGFloat = Ledger.Metric.rowHeight

    var body: some View {
        HStack(alignment: .center, spacing: 10) {
            LedgerSwatch(tint: macro.color)
            HStack(alignment: .firstTextBaseline, spacing: 6) {
                Text(macro.label)
                    .ledgerType(.bodyDense)
                    .foregroundStyle(Ledger.ink)
                    .lineLimit(1)
                Text(L10n.ledgerInsightOfGoal)
                    .ledgerType(.label)
                    .foregroundStyle(Ledger.secondary)
                    .lineLimit(1)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Text(verbatim: "\(Int((min(share, 9.99) * 100).rounded()))%")
                .ledgerType(.rowValue)
                .foregroundStyle(Ledger.ink)
            Image(systemName: "chevron.right")
                .font(.ledger(.caption, weight: .semibold))
                .foregroundStyle(Ledger.tertiary)
                .accessibilityHidden(true)
        }
        .frame(minHeight: minHeight)
        .contentShape(Rectangle())
        .ledgerDivider()
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(macro.label), \(L10n.macroSourcesTitle)")
        .accessibilityValue("\(Int((share * 100).rounded()))% \(L10n.ledgerInsightOfGoal)")
    }
}

// MARK: - Meals

/// The biggest meal's share as the figure, every meal's share of the calories
/// as a split bar in steps of ink, then each meal with its calories and share.
private struct OverviewMealSection: View {
    let meals: [MealBreakdownEntry]

    var body: some View {
        let total = meals.reduce(0.0) { $0 + $1.calories }
        let pct = { (meal: MealBreakdownEntry) in total > 0 ? Int((meal.calories / total * 100).rounded()) : 0 }
        InsightCardView(title: L10n.mealBreakdown, sectionId: "meals") {
            VStack(alignment: .leading, spacing: 10) {
                if let biggest = meals.max(by: { $0.calories < $1.calories }) {
                    InsightHeadline(value: "\(pct(biggest))%", caption: L10n.mealName(biggest.mealType))
                }
                LedgerSplitBar(
                    segments: meals.enumerated().map { index, meal in
                        LedgerSplitBar.Segment(id: "\(index)-\(meal.mealType)", share: meal.calories, tint: ledgerInkShade(index))
                    },
                    accessibilityLabel: meals
                        .map { "\(L10n.mealName($0.mealType)) \(pct($0))%" }
                        .joined(separator: ", ")
                )
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(Array(meals.enumerated()), id: \.offset) { index, meal in
                        OverviewMealRow(
                            name: L10n.mealName(meal.mealType),
                            calories: meal.calories,
                            pct: pct(meal),
                            shade: ledgerInkShade(index)
                        )
                    }
                }
                .ledgerHidingLastDivider()
                .padding(.top, 4)
            }
        }
    }
}

private struct OverviewMealRow: View {
    let name: String
    let calories: Double
    let pct: Int
    let shade: Color

    @ScaledMetric(relativeTo: .subheadline) private var minHeight: CGFloat = Ledger.Metric.compactRowHeight

    var body: some View {
        HStack(spacing: 10) {
            LedgerSwatch(tint: shade)
            Text(name)
                .ledgerType(.bodyDense)
                .foregroundStyle(Ledger.ink)
                .lineLimit(1)
                .frame(maxWidth: .infinity, alignment: .leading)
            Text("\(L10n.formatKcal(MacroFormat.kcal(calories))) (\(pct)%)")
                .ledgerType(.rowValue)
                .foregroundStyle(Ledger.secondary)
                .lineLimit(1)
        }
        .frame(minHeight: minHeight)
        .ledgerDivider()
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(name)
        .accessibilityValue("\(L10n.formatKcal(MacroFormat.kcal(calories))), \(pct)%")
    }
}

// MARK: - Goal achievement

/// The share of daily goal checks met as the figure on a 0–100% scale, then
/// each target's days within goal as a bar in its colour. Each day is held to
/// its own goals, raised by its activity when that adjustment is on.
private struct OverviewGoalSection: View {
    let dailyStats: [DailyStatsEntry]
    let goals: Goals
    let preferences: Preferences

    private struct Check: Identifiable {
        let id: String
        let label: String
        let hit: Int
        let tint: Color
    }

    private struct Day {
        let stat: DailyStatsEntry
        let goals: Goals
    }

    private var days: [Day] {
        dailyStats.map { stat in
            let adjusted = adjustGoalsForActivity(
                goals: goals,
                activityCalories: stat.activityCalories,
                enabled: preferences.activityGoalAdjustment,
                creditPercent: preferences.activityCreditPercent
            )
            return Day(stat: stat, goals: adjusted.goals)
        }
    }

    private static func hits(_ days: [Day], _ isMet: (DailyStatsEntry, Goals) -> Bool) -> Int {
        days.count(where: { isMet($0.stat, $0.goals) })
    }

    private var checks: [Check] {
        let days = days
        return [
            Check(
                id: "calories",
                label: L10n.calories,
                hit: Self.hits(days) { stat, goals in
                    stat.calories <= goals.calorieGoal * 1.05 && stat.calories >= goals.calorieGoal * 0.9
                },
                tint: Ledger.accent
            ),
            Check(
                id: "protein",
                label: L10n.protein,
                hit: Self.hits(days) { stat, goals in stat.protein >= goals.proteinGoal * 0.9 },
                tint: Ledger.protein
            ),
            Check(
                id: "carbs",
                label: L10n.carbs,
                hit: Self.hits(days) { stat, goals in stat.carbs <= goals.carbGoal * 1.1 },
                tint: Ledger.carbs
            ),
            Check(
                id: "fat",
                label: L10n.fat,
                hit: Self.hits(days) { stat, goals in stat.fat <= goals.fatGoal * 1.1 },
                tint: Ledger.fat
            ),
            Check(
                id: "fiber",
                label: L10n.fiber,
                hit: Self.hits(days) { stat, goals in stat.fiber >= goals.fiberGoal * 0.9 },
                tint: Ledger.fiber
            ),
        ]
    }

    var body: some View {
        let totalDays = dailyStats.count
        let rows = checks
        let met = rows.reduce(0) { $0 + $1.hit }
        let possible = rows.count * totalDays
        let pct = possible > 0 ? Int((Double(met) / Double(possible) * 100).rounded()) : 0
        InsightCardView(
            title: L10n.goalAchievement,
            sectionId: "goals",
            status: L10n.ledgerInsightDays(totalDays)
        ) {
            VStack(alignment: .leading, spacing: 10) {
                InsightHeadline(value: "\(pct)%", caption: L10n.ledgerInsightGoalChecksMet(met, possible))
                LedgerScaleBar(
                    value: Double(pct),
                    range: 0 ... 100,
                    ticks: [
                        LedgerScaleBar.Tick(value: 0, label: "0%"),
                        LedgerScaleBar.Tick(value: 50, label: "50%"),
                        LedgerScaleBar.Tick(value: 100, label: "100%"),
                    ],
                    accessibilityLabel: L10n.goalAchievement,
                    accessibilityValue: "\(pct)%"
                )
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(rows) { row in
                        InsightBarRow(
                            label: row.label,
                            value: L10n.ledgerInsightDaysMet(row.hit, totalDays),
                            progress: totalDays > 0 ? Double(row.hit) / Double(totalDays) : 0,
                            tint: row.tint
                        )
                    }
                }
                .ledgerHidingLastDivider()
                .padding(.top, 4)
                if preferences.activityGoalAdjustment {
                    Text(L10n.insightsGoalActivityNote)
                        .ledgerType(.label)
                        .foregroundStyle(Ledger.secondary)
                }
            }
        }
    }
}

// MARK: - Calendar heatmap

/// A month of days, each filled with a step of ink by how its calories compare
/// with the goal: light under it, darker on target, solid ink over it. Days
/// without entries stay empty.
private struct OverviewCalendarSection: View {
    let month: Date
    let days: [CalendarDay]
    let calorieGoal: Double?
    let onStep: (Int) -> Void

    var body: some View {
        InsightCardView(title: L10n.calendarHeatmap, sectionId: "calendar") {
            VStack(alignment: .leading, spacing: 10) {
                OverviewMonthBar(month: month, onStep: onStep)
                OverviewHeatmapGrid(month: month, days: days, calorieGoal: calorieGoal)
                OverviewHeatmapLegend()
            }
        }
    }
}

/// The month's name with previous and next buttons.
struct OverviewMonthBar: View {
    let month: Date
    let onStep: (Int) -> Void

    var body: some View {
        HStack(spacing: 0) {
            Text(LedgerDateFormat.monthYear(month))
                .ledgerType(.bodyStrong)
                .foregroundStyle(Ledger.ink)
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityAddTraits(.isHeader)
            LedgerIconButton(systemImage: "chevron.left", accessibilityLabel: L10n.previousMonth) {
                onStep(-1)
            }
            LedgerIconButton(systemImage: "chevron.right", accessibilityLabel: L10n.nextMonth) {
                onStep(1)
            }
            .padding(.trailing, -10)
        }
    }
}

enum OverviewHeatStep {
    /// Ink opacity of each step: under half the goal, under, on target (±10%), over.
    static let alphas: [Double] = [0.12, 0.32, 0.62, 1]

    /// Which step a day falls on, or nil when nothing was logged. Without a
    /// goal every logged day sits on the "under" step.
    static func of(_ day: CalendarDay?, goal: Double?) -> Int? {
        guard let day, day.calories > 0 else { return nil }
        guard let goal, goal > 0 else { return 1 }
        let ratio = day.calories / goal
        switch ratio {
        case ..<0.5: return 0
        case ..<0.9: return 1
        case ...1.1: return 2
        default: return 3
        }
    }
}

private struct OverviewHeatmapGrid: View {
    let month: Date
    let days: [CalendarDay]
    let calorieGoal: Double?

    private let columns = Array(repeating: GridItem(.flexible(), spacing: 3), count: 7)

    var body: some View {
        let dayMap = Dictionary(days.map { ($0.date, $0) }, uniquingKeysWith: { first, _ in first })
        VStack(spacing: 4) {
            LazyVGrid(columns: columns, spacing: 3) {
                ForEach(Array(L10n.weekdayHeaders.enumerated()), id: \.offset) { _, header in
                    Text(header)
                        .ledgerType(.caption)
                        .foregroundStyle(Ledger.secondary)
                        .accessibilityHidden(true)
                }
            }
            LazyVGrid(columns: columns, spacing: 3) {
                ForEach(CalendarGrid.cells(for: month)) { cell in
                    switch cell {
                    case .spacer:
                        Color.clear.frame(height: 32)
                    case let .day(number, date):
                        OverviewHeatmapCell(day: number, calendarDay: dayMap[date], calorieGoal: calorieGoal)
                    }
                }
            }
        }
    }
}

private struct OverviewHeatmapCell: View {
    let day: Int
    let calendarDay: CalendarDay?
    let calorieGoal: Double?

    @Environment(\.accessibilityDifferentiateWithoutColor) private var differentiateWithoutColor

    /// Against the day's own goal, which its activity may have raised.
    private var step: Int? {
        OverviewHeatStep.of(calendarDay, goal: calendarDay?.goal ?? calorieGoal)
    }

    private var numberColor: Color {
        guard let step else { return Ledger.tertiary }
        return step >= 2 ? Ledger.onInk : Ledger.ink
    }

    private var spokenLabel: String {
        var parts = [String(day)]
        if let calendarDay, calendarDay.calories > 0 {
            parts.append(L10n.caloriesAmount(Int(calendarDay.calories)))
            if calendarDay.metGoal { parts.append(L10n.intentDayGoalMet) }
        } else {
            parts.append(L10n.noEntries)
        }
        return parts.joined(separator: ", ")
    }

    var body: some View {
        RoundedRectangle(cornerRadius: 3, style: .continuous)
            .fill(step.map { Ledger.ink.opacity(OverviewHeatStep.alphas[$0]) } ?? Color.clear)
            .frame(height: 32)
            .overlay {
                Text(verbatim: "\(day)")
                    .ledgerType(.meta)
                    .foregroundStyle(numberColor)
            }
            .overlay(alignment: .topTrailing) {
                if differentiateWithoutColor, let calendarDay, calendarDay.metGoal {
                    Image(systemName: "checkmark")
                        .font(.ledger(.caption2, weight: .bold))
                        .foregroundStyle(numberColor)
                        .padding(2)
                        .accessibilityHidden(true)
                }
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(spokenLabel)
    }
}

private struct OverviewHeatmapLegend: View {
    var body: some View {
        HStack(spacing: 14) {
            legendKey([0, 1], L10n.ledgerInsightUnder)
            legendKey([2], L10n.onTarget)
            legendKey([3], L10n.ledgerInsightOver)
            HStack(spacing: 4) {
                LedgerSwatch(outlined: true)
                Text(L10n.noData)
                    .ledgerType(.caption)
                    .foregroundStyle(Ledger.secondary)
                    .lineLimit(1)
            }
        }
        .minimumScaleFactor(0.8)
        .accessibilityElement(children: .combine)
    }

    private func legendKey(_ steps: [Int], _ label: String) -> some View {
        HStack(spacing: 3) {
            ForEach(steps, id: \.self) { step in
                LedgerSwatch(tint: Ledger.ink.opacity(OverviewHeatStep.alphas[step]))
            }
            Text(label)
                .ledgerType(.caption)
                .foregroundStyle(Ledger.secondary)
                .lineLimit(1)
                .padding(.leading, 1)
        }
    }
}

// MARK: - Weekly vs monthly

/// The week's daily averages against the month's, with the change between
/// them: a three-column comparison table.
private struct OverviewComparisonSection: View {
    let weekly: MacroTotals
    let monthly: MacroTotals

    private static let columnWidth: CGFloat = 72

    var body: some View {
        InsightCardView(title: L10n.avgComparison, sectionId: "comparison") {
            VStack(alignment: .leading, spacing: 0) {
                InsightComparisonHeader(
                    columns: [L10n.weekly, L10n.monthly, L10n.change],
                    columnWidth: Self.columnWidth
                )
                row(L10n.calories, weekly.calories, monthly.calories, unit: "kcal")
                row(L10n.protein, weekly.protein, monthly.protein, unit: "g")
                row(L10n.carbs, weekly.carbs, monthly.carbs, unit: "g")
                row(L10n.fat, weekly.fat, monthly.fat, unit: "g")
                row(L10n.fiber, weekly.fiber, monthly.fiber, unit: "g")
            }
            .ledgerHidingLastDivider()
        }
    }

    private func row(_ label: String, _ week: Double, _ month: Double, unit: String) -> some View {
        let diff = week - month
        let diffPct = month > 0 ? diff / month * 100 : 0
        let arrow = diff > 0 ? "\u{2191}" : (diff < 0 ? "\u{2193}" : "\u{2192}")
        return InsightComparisonRow(
            label: label,
            values: ["\(Int(week)) \(unit)", "\(Int(month)) \(unit)", "\(arrow)\(Int(abs(diffPct)))%"],
            valueColors: [Ledger.ink, Ledger.secondary, Ledger.secondary],
            columnWidth: Self.columnWidth
        )
    }
}

// MARK: - Top foods

private struct OverviewTopFoodsSection: View {
    let foods: [TopFoodEntry]
    let range: Int

    var body: some View {
        InsightCardView(title: L10n.topFoods, sectionId: "topfoods", status: L10n.ledgerRangeShort(range)) {
            VStack(alignment: .leading, spacing: 0) {
                ForEach(Array(foods.enumerated()), id: \.element.id) { index, food in
                    OverviewTopFoodRow(rank: index + 1, food: food)
                }
            }
            .ledgerHidingLastDivider()
        }
    }
}

private struct OverviewTopFoodRow: View {
    let rank: Int
    let food: TopFoodEntry

    @ScaledMetric(relativeTo: .subheadline) private var rankWidth: CGFloat = 20

    var body: some View {
        HStack(alignment: .center, spacing: 12) {
            Text(verbatim: "\(rank)")
                .ledgerType(.rowValue)
                .foregroundStyle(Ledger.secondary)
                .frame(width: rankWidth, alignment: .leading)
            Text(food.foodName)
                .ledgerType(.bodyDense)
                .foregroundStyle(Ledger.ink)
                .lineLimit(2)
                .frame(maxWidth: .infinity, alignment: .leading)
            VStack(alignment: .trailing, spacing: 2) {
                Text(verbatim: "\(food.count)\u{00D7}")
                    .ledgerType(.rowValueStrong)
                    .foregroundStyle(Ledger.ink)
                Text(L10n.formatKcal(MacroFormat.kcal(food.calories)))
                    .ledgerType(.meta)
                    .foregroundStyle(Ledger.secondary)
            }
        }
        .padding(.vertical, 6)
        .frame(minHeight: Ledger.Metric.touchTarget)
        .ledgerDivider()
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(rank). \(food.foodName)")
        .accessibilityValue("\(food.count)\u{00D7}, \(L10n.formatKcal(MacroFormat.kcal(food.calories)))")
    }
}
