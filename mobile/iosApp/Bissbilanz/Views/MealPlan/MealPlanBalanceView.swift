import SwiftUI

/// How the planned week compares with the user's goals and the Swiss food guide.
struct MealPlanBalanceView: View {
    @Environment(MealPlanRepository.self) private var repository
    @Environment(FoodRepository.self) private var foodRepository
    @Environment(RecipeRepository.self) private var recipeRepository
    @Environment(GoalsRepository.self) private var goalsRepository
    @Environment(\.dismiss) private var dismiss

    let weekStart: String

    @State private var week: MealPlanWeek?
    @State private var balance: PlanBalanceResult?
    @State private var hasGaps = false
    @State private var showFill = false

    var body: some View {
        ScrollView {
            content
                .padding(.horizontal, Ledger.Metric.screenPadding)
                .padding(.top, 12)
                .padding(.bottom, 32)
        }
        .ledgerScreenBackground()
        .navigationTitle(L10n.balanceTitle)
        .navigationBarTitleDisplayMode(.inline)
        .safeAreaInset(edge: .bottom) {
            if hasGaps {
                LedgerBottomBar {
                    Button(L10n.fillTitle) { showFill = true }
                        .buttonStyle(.ledgerPrimaryWide)
                        .controlSize(.large)
                }
            }
        }
        .task(id: repository.revision) { await load() }
        .sheet(isPresented: $showFill) {
            FillGapsSheet(weekStart: weekStart) { dismiss() }
                .ledgerSheet()
        }
    }

    private var content: some View {
        VStack(alignment: .leading, spacing: 24) {
            LedgerScreenHeader(
                eyebrow: week.map { L10n.balanceEyebrow(week: $0.isoWeek, planned: $0.plannedDays) },
                title: L10n.balanceTitle
            )
            if let balance {
                if balance.groups.isEmpty {
                    LedgerFormNote(L10n.balanceEmpty)
                } else {
                    if let average = week?.average, let goals = goalsRepository.goals() {
                        BalanceGoalsSection(average: average, goals: goals)
                    }
                    BalanceGuideSection(balance: balance)
                    BalanceNotes(uncounted: balance.uncounted)
                }
            } else {
                LoadingView()
            }
        }
    }

    private func load() async {
        let meals = FillGapsModel.planned(repository, weekStart: weekStart)
        week = try? MealPlanRules.planWeek(meals: meals, date: weekStart)
        let types = FillGapsModel.storedRules().mealTypes
        let slots = try? MealPlanRules.emptySlots(
            meals: FillGapsModel.named(meals, mealTypes: types), date: weekStart, today: DateFormatting.today,
            mealTypes: types
        )
        hasGaps = !(slots ?? []).isEmpty
        balance = await Self.balance(
            meals: meals, weekStart: weekStart, foods: foodRepository, recipes: recipeRepository
        )
    }

    static func balance(
        meals: [PlannedMeal], weekStart: String, foods: FoodRepository, recipes: RecipeRepository
    ) async -> PlanBalanceResult? {
        let sources = await PlanSourceLoader.load(
            foodIds: meals.compactMap(\.foodId),
            recipeIds: meals.compactMap(\.recipeId),
            foods: foods,
            recipes: recipes
        )
        do {
            return try MealPlanRules.planBalance(
                meals: meals, date: weekStart, foods: sources.foods, recipes: sources.recipes
            )
        } catch {
            ErrorReporter.capture(error, context: ["operation": "MealPlanBalanceView.balance"])
            return nil
        }
    }
}

private struct BalanceGoalsSection: View {
    let average: MealPlanNutrition
    let goals: Goals

    var body: some View {
        LedgerFormSection(L10n.balanceGoals, endsOnRow: true) {
            LedgerSectionStatus(text: L10n.balanceAverage)
        } content: {
            row(L10n.calories, average.calories, goals.calorieGoal, unit: "", tint: Ledger.accent)
            row(L10n.protein, average.protein, goals.proteinGoal, unit: " g", tint: Ledger.protein)
            row(L10n.carbs, average.carbs, goals.carbGoal, unit: " g", tint: Ledger.carbs)
            row(L10n.fat, average.fat, goals.fatGoal, unit: " g", tint: Ledger.fat)
            row(L10n.fiber, average.fiber, goals.fiberGoal, unit: " g", tint: Ledger.fiber)
        }
    }

    @ViewBuilder
    private func row(_ label: String, _ value: Double, _ goal: Double, unit: String, tint: Color) -> some View {
        if goal > 0 {
            let amount = "\(MacroFormat.kcal(value))\(unit) / \(MacroFormat.kcal(goal))\(unit)"
            VStack(alignment: .leading, spacing: 6) {
                LedgerRow(label: label, value: amount, showsDivider: false)
                LedgerBar(value: value / goal, tint: tint)
            }
            .padding(.bottom, 8)
            .accessibilityElement(children: .combine)
        }
    }
}

private struct BalanceGuideSection: View {
    let balance: PlanBalanceResult

    var body: some View {
        LedgerFormSection(L10n.balanceGuide, endsOnRow: true) {
            LedgerSectionTotal("\(balance.met) / \(balance.groups.count)")
        } content: {
            ForEach(balance.groups) { row in
                HStack(alignment: .firstTextBaseline, spacing: 12) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(L10n.balanceGroup(row.group))
                            .ledgerType(.bodyDense)
                            .foregroundStyle(Ledger.ink)
                        Text(L10n.balanceRule(row.group))
                            .ledgerType(.label)
                            .foregroundStyle(Ledger.secondary)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    VStack(alignment: .trailing, spacing: 2) {
                        Text(BalanceText.value(row, days: balance.days))
                            .ledgerType(.rowValue)
                            .foregroundStyle(Ledger.ink)
                        Text(BalanceText.verdict(row))
                            .ledgerType(.label)
                            .foregroundStyle(row.verdict == "met" ? Ledger.positive : Ledger.warning)
                    }
                    .fixedSize()
                }
                .padding(.vertical, 8)
                .ledgerDivider(row.id != balance.groups.last?.id)
                .accessibilityElement(children: .combine)
            }
        }
    }
}

private struct BalanceNotes: View {
    let uncounted: Int

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            LedgerFormNote(
                uncounted > 0 ? "\(L10n.balanceNote) \(L10n.balanceUncounted(uncounted))" : L10n.balanceNote
            )
            if let url = URL(string: L10n.balanceSourceURL) {
                Link(destination: url) {
                    Text(L10n.balanceSource)
                        .ledgerType(.label)
                        .foregroundStyle(Ledger.accent)
                        .multilineTextAlignment(.leading)
                }
            }
        }
    }
}
