import SwiftUI

/// A day's meals on Today and in the day log: what was eaten and what is still
/// planned, by meal.
struct DayMealSection: Identifiable {
    let mealType: String
    let entries: [Entry]
    let planned: [PlannedMeal]

    var id: String { mealType }

    var plannedCalories: Double? {
        planned.isEmpty ? nil : planned.reduce(0) { $0 + ($1.totalCalories ?? 0) }
    }

    /// The meals of `entries` in their order, a meal that is only planned in
    /// the same order: the four standard ones first, then by name.
    static func merge(entries: [Entry], planned: [PlannedMeal]) -> [DayMealSection] {
        let eaten = Dictionary(uniqueKeysWithValues: MealGrouping.group(entries))
        let open = Dictionary(grouping: planned) { MealGrouping.canonicalKey($0.mealType) }
        let keys = Set(eaten.keys).union(open.keys).sorted {
            (MealPlanText.rank($0, in: MealGrouping.order), $0) < (MealPlanText.rank($1, in: MealGrouping.order), $1)
        }
        return keys.map {
            DayMealSection(
                mealType: $0, entries: eaten[$0] ?? [],
                planned: MealPlanText.sorted(open[$0] ?? [], mealOrder: MealGrouping.order)
            )
        }
    }
}

extension MealPlanRepository {
    /// The planned meals of `date` still to log, shown from yesterday on.
    func openMeals(on date: String) -> [PlannedMeal] {
        guard date >= DateFormatting.isoDay(daysBefore: 1) else { return [] }
        let meals = meals(from: date, to: date)
        guard !meals.isEmpty,
              let open = try? MealPlanRules.openPlannedMeals(meals: meals, date: date)
        else { return [] }
        let ids = Set(open.ids)
        return meals.filter { ids.contains($0.id) }
    }
}

/// A planned meal as a grey row: it counts once it is logged with the "+".
struct PlannedMealRow: View {
    let meal: PlannedMeal
    var showsDivider = true
    let onOpen: () -> Void
    let onLog: () -> Void

    private var portion: String? {
        abs(meal.servings - 1) < 0.001 ? nil : "\(MacroFormat.servings(meal.servings))\u{00D7}"
    }

    var body: some View {
        HStack(spacing: 4) {
            Button(action: onOpen) {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Text(meal.name)
                        .ledgerType(.bodyDense)
                        .lineLimit(2)
                    if let stars = Rating.stars(meal.rating) {
                        RatingMark(stars: stars)
                    }
                    if let portion {
                        Text(portion)
                            .ledgerType(.label)
                            .fixedSize()
                    }
                    Spacer(minLength: 8)
                    if let calories = meal.totalCalories {
                        Text(MacroFormat.kcal(calories))
                            .ledgerType(.rowValue)
                            .fixedSize()
                    }
                }
                .foregroundStyle(Ledger.secondary)
                .padding(.vertical, 8)
                .frame(minHeight: Ledger.Metric.rowHeight)
                .contentShape(Rectangle())
            }
            .buttonStyle(.ledgerPress)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(spoken)
            .accessibilityAddTraits(.isButton)
            LedgerAddButton(accessibilityLabel: L10n.quickLogFoodAccessibility(meal.name), action: onLog)
                .padding(.vertical, -4)
                .padding(.trailing, -12)
        }
        .ledgerDivider(showsDivider)
    }

    private var spoken: String {
        var parts = [meal.name, L10n.mealPlanPlanned(meal.totalCalories.map { "\(MacroFormat.kcal($0)) kcal" } ?? "")]
        if let portion { parts.append(portion) }
        if let stars = Rating.stars(meal.rating) { parts.append(L10n.ratingSpoken(stars)) }
        return parts.joined(separator: ", ")
    }
}

/// "Still planned 1164 | then 540 left" under Today's figure, a link to the week.
struct StillPlannedRow: View {
    let planned: Double
    /// The hero's calories left, over the goal when negative.
    let left: Int

    var body: some View {
        let rest = MealPlanText.thenLeft(left: left, planned: planned)
        let value = "\(abs(rest))"
        NavigationLink {
            MealPlanView()
        } label: {
            VStack(spacing: 0) {
                Rectangle()
                    .fill(Ledger.hairline)
                    .frame(height: Ledger.Metric.hairline)
                HStack(alignment: .firstTextBaseline) {
                    LedgerNumberText(L10n.mealPlanStillPlanned("\(CaloriesLeft.whole(planned))"), type: .label)
                    Text(rest < 0 ? L10n.mealPlanThenOver(value) : L10n.mealPlanThenLeft(value))
                        .ledgerType(.label)
                        .foregroundStyle(Ledger.secondary)
                        .fixedSize()
                }
                .padding(.vertical, 10)
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.ledgerPress)
        .accessibilityElement(children: .combine)
    }
}

/// Logging a planned meal from a row, and its sheet.
struct PlannedMealActions: ViewModifier {
    @Environment(EntryRepository.self) private var entryRepository
    @Environment(FoodRepository.self) private var foodRepository
    @Environment(RecipeRepository.self) private var recipeRepository

    @Binding var opened: PlannedMeal?
    @Binding var logging: PlannedMeal?
    @Binding var toastMessage: String?
    let onChange: () -> Void

    @State private var keyword: PlannedMeal?

    func body(content: Content) -> some View {
        content
            .sheet(item: $opened, onDismiss: onChange) { meal in
                PlannedMealSheet(meal: meal)
                    .ledgerSheet()
            }
            .sheet(item: $keyword) { meal in
                QuickEntrySheet(
                    date: meal.date, initialName: meal.name, initialMealType: meal.mealType, plannedMealId: meal.id
                ) {
                    onChange()
                }
                .ledgerSheet()
            }
            .onChange(of: logging) { _, meal in
                guard let meal else { return }
                Task { await log(meal) }
            }
    }

    private func log(_ meal: PlannedMeal) async {
        defer { logging = nil }
        do {
            let logged = try await PlannedMealLogger.log(
                meal, entries: entryRepository, foods: foodRepository, recipes: recipeRepository
            )
            if logged {
                UINotificationFeedbackGenerator().notificationOccurred(.success)
                toastMessage = "\(meal.name) \(L10n.logged)"
                onChange()
            } else {
                keyword = meal
            }
        } catch {
            ErrorReporter.capture(error, context: ["operation": "PlannedMealActions.log"])
            toastMessage = L10n.failedToLog
        }
    }
}
