import Charts
import SwiftUI

struct DashboardTrendCard: View {
    let trend: [DashboardTrendPoint]
    let goal: Double

    /// Read before a VoiceOver user swipes through each day's data point.
    private var accessibilitySummary: String {
        let logged = trend.filter { $0.calories > 0 }
        guard let first = logged.first, let last = logged.last else { return L10n.noEntries }
        let average = logged.reduce(0.0) { $0 + $1.calories } / Double(logged.count)
        var summary = L10n.chartAverageValue(MacroFormat.kcal(average), unit: L10n.calories)
        if logged.count > 1 {
            summary += ", " + (last.calories >= first.calories ? L10n.chartTrendingUp : L10n.chartTrendingDown)
        }
        return summary
    }

    var body: some View {
        if trend.count(where: { $0.calories > 0 }) >= 2 {
            VStack(alignment: .leading, spacing: 12) {
                LedgerSectionHeader(L10n.caloriesTrend) {
                    Text(L10n.last7Days)
                        .ledgerType(.label)
                        .foregroundStyle(Ledger.secondary)
                }
                DashboardTrendChart(trend: trend, goal: goal)
                    .accessibilityLabel(L10n.caloriesTrend)
                    .accessibilityValue(accessibilitySummary)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

private struct DashboardTrendChart: View {
    let trend: [DashboardTrendPoint]
    let goal: Double

    var body: some View {
        Chart(trend) { point in
            LineMark(
                x: .value("Date", point.date),
                y: .value("Calories", point.calories)
            )
            .foregroundStyle(Ledger.accent)
            .lineStyle(StrokeStyle(lineWidth: 2, lineCap: .round))
            .interpolationMethod(.monotone)

            if goal > 0 {
                RuleMark(y: .value("Goal", goal))
                    .foregroundStyle(Ledger.ink)
                    .lineStyle(StrokeStyle(lineWidth: 1, dash: [4, 4]))
                    .accessibilityLabel(L10n.dailyGoals)
                    .accessibilityValue(MacroFormat.kcal(goal))
            }
        }
        .frame(height: 120)
        .chartXAxis(.hidden)
        .chartYAxis {
            AxisMarks(position: .leading) { value in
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

/// Favorites as picker rows: the row opens the full log form, the accent "+"
/// logs one serving to the meal the clock suggests. The first eight; the rest
/// are one tap away on the favorites screen.
struct DashboardFavoritesSection: View {
    let foods: [Food]
    let onSelect: (Food) -> Void
    let onQuickLog: (Food) -> Void

    private static let limit = 8

    var body: some View {
        if !foods.isEmpty {
            VStack(alignment: .leading, spacing: 0) {
                LedgerSectionHeader(L10n.favorites) {
                    if foods.count > Self.limit {
                        NavigationLink {
                            FavoritesView()
                        } label: {
                            Text(L10n.showAll)
                                .ledgerType(.labelMedium)
                                .foregroundStyle(Ledger.accent)
                        }
                        .buttonStyle(.ledgerPress)
                    }
                }
                ForEach(foods.prefix(Self.limit)) { food in
                    DashboardFavoriteRow(
                        food: food,
                        showsDivider: food.id != foods.prefix(Self.limit).last?.id,
                        onSelect: onSelect,
                        onQuickLog: onQuickLog
                    )
                }
            }
        }
    }
}

private struct DashboardFavoriteRow: View {
    let food: Food
    let showsDivider: Bool
    let onSelect: (Food) -> Void
    let onQuickLog: (Food) -> Void

    var body: some View {
        HStack(spacing: 4) {
            Button {
                onSelect(food)
            } label: {
                LedgerFoodRowContent(
                    name: food.name,
                    brand: food.brand,
                    calories: food.calories,
                    protein: food.protein,
                    carbs: food.carbs,
                    fat: food.fat
                )
            }
            .buttonStyle(.ledgerPress)
            .accessibilityLabel(food.name)
            .accessibilityValue(MacroSpokenSummary.macros(
                calories: food.calories,
                protein: food.protein,
                carbs: food.carbs,
                fat: food.fat
            ))
            LedgerAddButton(accessibilityLabel: L10n.quickLogFoodAccessibility(food.name)) {
                onQuickLog(food)
            }
            .padding(.trailing, -10)
        }
        .ledgerDivider(showsDivider)
    }
}

struct DashboardRecipeSuggestionsCard: View {
    let hasRecipes: Bool
    let goalReached: Bool
    let suggestions: [DashboardRecipeSuggestion]

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            LedgerSectionHeader(L10n.recipeSuggestionsCardTitle) {
                NavigationLink {
                    RecipeSuggestionsView()
                } label: {
                    Text(L10n.showAll)
                        .ledgerType(.labelMedium)
                        .foregroundStyle(Ledger.accent)
                }
                .buttonStyle(.ledgerPress)
            }

            if !hasRecipes {
                note(L10n.recipeSuggestionsNoRecipesDescription)
            } else if goalReached {
                note(L10n.recipeSuggestionsGoalReachedDescription)
            } else if suggestions.isEmpty {
                note(L10n.recipeSuggestionsNoMatchesDescription)
            } else {
                ForEach(suggestions) { item in
                    LedgerRow(
                        label: item.recipe.name,
                        suffix: "\(MacroFormat.servings(item.suggestion.servings))\u{00D7}",
                        value: MacroFormat.kcal(item.suggestion.calories),
                        showsDivider: item.id != suggestions.last?.id
                    )
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func note(_ text: String) -> some View {
        Text(text)
            .ledgerType(.label)
            .foregroundStyle(Ledger.secondary)
            .padding(.vertical, 10)
            .frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct DashboardMealBreakdownCard: View {
    let slices: [DashboardMealSlice]

    var body: some View {
        if slices.count > 1 {
            VStack(alignment: .leading, spacing: 0) {
                LedgerSectionHeader(L10n.mealBreakdown)
                ForEach(slices) { item in
                    DashboardMealBreakdownRow(
                        item: item,
                        peak: slices.first?.calories ?? 0,
                        showsDivider: item.id != slices.last?.id
                    )
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

private struct DashboardMealBreakdownRow: View {
    let item: DashboardMealSlice
    let peak: Double
    let showsDivider: Bool

    @ScaledMetric(relativeTo: .subheadline) private var labelWidth: CGFloat = 92
    @ScaledMetric(relativeTo: .subheadline) private var valueWidth: CGFloat = 52

    var body: some View {
        HStack(spacing: 12) {
            Text(L10n.mealName(item.meal))
                .ledgerType(.bodyDense)
                .foregroundStyle(Ledger.ink)
                .lineLimit(1)
                .minimumScaleFactor(0.8)
                .frame(width: labelWidth, alignment: .leading)
            LedgerBar(value: peak > 0 ? item.calories / peak : 0, tint: Ledger.accent, height: 4)
            Text(MacroFormat.kcal(item.calories))
                .ledgerType(.rowValue)
                .foregroundStyle(Ledger.secondary)
                .frame(width: valueWidth, alignment: .trailing)
        }
        .frame(minHeight: Ledger.Metric.rowHeight)
        .ledgerDivider(showsDivider)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(L10n.mealName(item.meal))
        .accessibilityValue("\(MacroFormat.kcal(item.calories)) kcal")
    }
}

struct DashboardTopFoodsCard: View {
    let foods: [DashboardTopFood]

    var body: some View {
        if !foods.isEmpty {
            VStack(alignment: .leading, spacing: 0) {
                LedgerSectionHeader(L10n.topFoods) {
                    Text(L10n.last7Days)
                        .ledgerType(.label)
                        .foregroundStyle(Ledger.secondary)
                }
                ForEach(foods) { food in
                    LedgerRow(
                        label: food.name,
                        suffix: "\(food.count)\u{00D7}",
                        value: MacroFormat.kcal(food.calories),
                        showsDivider: food.id != foods.last?.id
                    )
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}
