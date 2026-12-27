import SwiftUI

/// A dish cooked earlier that still has servings left.
struct PlanLeftover: Identifiable {
    let meal: PlannedMeal
    let servings: Double

    var id: String { meal.id }

    var source: PlannedMealSource? {
        if let recipeId = meal.recipeId { return .recipe(recipeId) }
        if let foodId = meal.foodId { return .food(foodId) }
        return meal.quickName.map {
            PlannedMealSource.quick(
                name: $0, calories: meal.quickCalories, protein: meal.quickProtein, carbs: meal.quickCarbs,
                fat: meal.quickFat, fiber: meal.quickFiber
            )
        }
    }
}

/// "PLAN FOR" over the day and meal as one menu title; Close.
struct PlanPickerHeader: View {
    @Binding var date: String
    @Binding var mealType: String
    let mealTypes: [String]
    let onClose: () -> Void

    /// The two weeks from the Monday of the shown one.
    private var days: [String] {
        let monday = MealPlanRepository.weekStart(date)
        return (0 ..< 14).map { MealPlanRepository.shifted(monday, by: $0) }
    }

    private var title: String {
        "\(MealPlanText.day(date)), \(L10n.mealPlanMealName(mealType))"
    }

    var body: some View {
        LedgerScreenHeader(eyebrow: L10n.mealPlanPlanFor) {
            Menu {
                Picker(L10n.mealPlanDay, selection: $date) {
                    ForEach(days, id: \.self) { day in
                        Text(MealPlanText.day(day)).tag(day)
                    }
                }
                .pickerStyle(.menu)
                Picker(L10n.meal, selection: $mealType) {
                    ForEach(mealTypes, id: \.self) { meal in
                        Text(L10n.mealName(meal)).tag(meal)
                    }
                }
                .pickerStyle(.inline)
            } label: {
                HStack(spacing: 6) {
                    LedgerTitle(title)
                    Image(systemName: "chevron.down")
                        .font(.ledger(.subheadline, weight: .semibold))
                        .foregroundStyle(Ledger.ink)
                        .accessibilityHidden(true)
                }
                .frame(minHeight: 32)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(L10n.mealPlanPlanFor)
            .accessibilityValue(title)
        } trailing: {
            Button(L10n.close, action: onClose)
                .buttonStyle(.ledgerQuiet)
        }
    }
}

struct PlanPeopleRow: View {
    @Binding var people: Int

    var body: some View {
        LedgerFormRow(L10n.mealPlanPeople, divider: false) {
            LedgerStepper(
                value: "\(people)",
                accessibilityLabel: L10n.mealPlanPeople,
                accessibilityValue: "\(people)",
                canDecrement: people > 1,
                canIncrement: people < 50,
                onDecrement: { people = max(people - 1, 1) },
                onIncrement: { people = min(people + 1, 50) }
            )
        }
    }
}

struct PlanRecipeExpandedRow: View {
    let recipe: Recipe
    @Binding var servings: Double
    @Binding var people: Int
    let onCollapse: () -> Void
    let onAdd: () -> Void

    var body: some View {
        LedgerExpandedRow(bleeds: false) {
            Button(action: onCollapse) {
                HStack(alignment: .top, spacing: 12) {
                    Text(recipe.name)
                        .ledgerType(.bodyStrong)
                        .foregroundStyle(Ledger.ink)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    if let calories = recipe.caloriesPerServing {
                        Text(MacroFormat.kcal(calories * servings))
                            .ledgerType(.valueLarge)
                            .foregroundStyle(Ledger.accent)
                    }
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.ledgerPress)
            .accessibilityElement(children: .combine)
            .accessibilityHint(L10n.collapse)

            HStack(spacing: 10) {
                LedgerStepper(
                    value: "\(MacroFormat.servings(servings)) \u{00D7}",
                    accessibilityLabel: L10n.servings,
                    accessibilityValue: MacroFormat.servings(servings),
                    canDecrement: servings > 0.25,
                    canIncrement: servings < 100,
                    onDecrement: { servings = max(servings - 0.25, 0.25) },
                    onIncrement: { servings = min(servings + 0.25, 100) }
                )
                Button(L10n.mealPlanAdd, action: onAdd)
                    .buttonStyle(.ledgerPrimaryWide)
            }

            PlanPeopleRow(people: $people)
        }
    }
}

struct PlanLeftoverRow: View {
    let leftover: PlanLeftover
    let onAdd: () -> Void

    private var caption: String {
        L10n.mealPlanServingsLeft(
            MacroFormat.servings(leftover.servings), day: MealPlanText.weekday(leftover.meal.date)
        )
    }

    var body: some View {
        HStack(spacing: 4) {
            VStack(alignment: .leading, spacing: 2) {
                Text(leftover.meal.name)
                    .ledgerType(.body)
                    .foregroundStyle(Ledger.ink)
                Text(caption)
                    .ledgerType(.label)
                    .foregroundStyle(Ledger.secondary)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityElement(children: .combine)
            LedgerAddButton(accessibilityLabel: "\(L10n.mealPlanAdd) \(leftover.meal.name)", action: onAdd)
                .padding(.trailing, -10)
        }
        .padding(.vertical, 6)
        .ledgerListRow()
    }
}

/// Plan mode's two ways without a food: the calorie estimate and the keyword.
struct PlanEntrySheets: ViewModifier {
    let request: PlanRequest?
    let date: String
    let mealType: String
    @Binding var showEatingOut: Bool
    @Binding var showNote: Bool
    @Binding var note: String
    let onNote: (String) -> Void
    let onPlanned: () -> Void

    func body(content: Content) -> some View {
        content
            .sheet(isPresented: $showEatingOut) {
                QuickEntrySheet(
                    date: date,
                    plan: request.map { PlanRequest(date: date, mealType: mealType, swapMealId: $0.swapMealId) },
                    initialName: L10n.mealPlanEatingOut
                ) {
                    onPlanned()
                }
                .ledgerSheet()
            }
            .alert(L10n.mealPlanNote, isPresented: $showNote) {
                TextField(L10n.mealPlanNoteExample, text: $note)
                Button(L10n.mealPlanAdd) {
                    let text = note.trimmingCharacters(in: .whitespacesAndNewlines)
                    if !text.isEmpty { onNote(String(text.prefix(ShoppingText.maxNameLength))) }
                }
                Button(L10n.cancel, role: .cancel) {}
            }
    }
}
