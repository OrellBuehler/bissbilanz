import SwiftUI

/// Builds the list from the plan of a period: what is cooked, what is still at
/// home, and how many items come of it.
struct ShoppingCreateSheet: View {
    @Environment(MealPlanRepository.self) private var mealPlanRepository
    @Environment(ShoppingRepository.self) private var shoppingRepository
    @Environment(FoodRepository.self) private var foodRepository
    @Environment(RecipeRepository.self) private var recipeRepository
    @Environment(\.dismiss) private var dismiss

    let onCreated: () -> Void

    @State private var from: Date
    @State private var to: Date
    /// Cooked servings the user changed, by planned meal.
    @State private var cooked: [String: Double] = [:]
    /// "I still have" ticks the user changed, by item key.
    @State private var pantry: [String: Bool] = [:]
    @State private var foods: [ShoppingFood] = []
    @State private var recipes: [ShoppingRecipe] = []
    @State private var missing: [String] = []
    @State private var isLoading = true

    init(weekStart: String, fromList: Bool, onCreated: @escaping () -> Void) {
        self.onCreated = onCreated
        let range = ShoppingText.createRange(weekStart: weekStart, fromList: fromList, today: DateFormatting.today)
        _from = State(initialValue: DateFormatting.date(from: range.from) ?? Date())
        _to = State(initialValue: DateFormatting.date(from: range.to) ?? Date())
    }

    private var fromDay: String {
        from.isoDateString
    }

    private var toDay: String {
        max(to, from).isoDateString
    }

    /// The period's meals and the later ones that eat its leftovers, with the
    /// cooked servings as picked here.
    private var meals: [PlannedMeal] {
        mealPlanRepository.meals(from: fromDay, to: MealPlanRepository.shifted(toDay, by: 14)).map { meal in
            var meal = meal
            if let value = cooked[meal.id] { meal.cookedServings = value }
            return meal
        }
    }

    private func cooks(in meals: [PlannedMeal]) -> [PlannedMeal] {
        meals.filter { $0.date >= fromDay && $0.date <= toDay && !$0.logged && $0.leftoverOfId == nil }
    }

    private var prefs: [ShoppingPref] {
        var prefs = shoppingRepository.prefs()
        for (key, value) in pantry {
            let prefKey = "name:\(key)"
            if let index = prefs.firstIndex(where: { $0.key == prefKey }) {
                prefs[index].pantry = value
            } else {
                prefs.append(ShoppingPref(key: prefKey, pantry: value))
            }
        }
        return prefs
    }

    private func input(_ meals: [PlannedMeal]) -> ShoppingPlanInput {
        ShoppingPlanInput(from: fromDay, to: toDay, meals: meals, foods: foods, recipes: recipes, prefs: prefs)
    }

    private func changes(_ input: ShoppingPlanInput, items: [ShoppingItem]) -> ShoppingListChanges? {
        guard let needs = try? MealPlanRules.shoppingNeeds(input) else { return nil }
        return try? MealPlanRules.rebuildShoppingList(
            input,
            today: DateFormatting.today,
            items: items,
            ids: needs.indices.map { _ in UUID().uuidString.lowercased() }
                + items.map { _ in UUID().uuidString.lowercased() }
        )
    }

    var body: some View {
        let planned = meals
        let planInput = input(planned)
        let items = shoppingRepository.items()
        let isEmpty = cooks(in: planned).isEmpty
        let rows = (try? MealPlanRules.cookingRows(from: fromDay, to: toDay, meals: planned)) ?? []
        let staples = ((try? MealPlanRules.shoppingNeeds(planInput)) ?? []).filter(\.staple)
        let result = isEmpty ? nil : changes(planInput, items: items)
        let hasPlanItems = items.contains { $0.fromPlan && !$0.checked }
        return NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    LedgerScreenHeader(eyebrow: L10n.shoppingFromPlan, title: L10n.shoppingCreateTitle) {
                        Button(L10n.close) { dismiss() }
                            .buttonStyle(.ledgerQuiet)
                    }
                    .padding(.top, 8)
                    LedgerFormSection(L10n.shoppingPeriod) {
                        LedgerDateRow(L10n.shoppingFrom, selection: $from)
                        LedgerDateRow(L10n.shoppingTo, selection: $to)
                    }
                    if isEmpty {
                        LedgerFormNote(L10n.shoppingNothingPlanned)
                    } else {
                        if !rows.isEmpty {
                            cookingSection(rows)
                        }
                        if !staples.isEmpty {
                            pantrySection(staples)
                        }
                        if !missing.isEmpty {
                            LedgerFormNote(
                                L10n.shoppingLoadFailed(missing.joined(separator: ", ")), tint: Ledger.destructive
                            )
                        }
                        LedgerFormNote(L10n.shoppingKeepNote)
                    }
                }
                .padding(.horizontal, Ledger.Metric.screenPadding)
                .padding(.bottom, 24)
            }
            .ledgerScreenBackground()
            .safeAreaInset(edge: .bottom) {
                if let result {
                    LedgerBottomBar {
                        Button(hasPlanItems ? L10n.shoppingUpdateList : L10n.shoppingCreateItems(result.open)) {
                            create(result, meals: planned)
                        }
                        .buttonStyle(.ledgerPrimaryWide)
                        .controlSize(.large)
                        .disabled(isLoading || !missing.isEmpty)
                    }
                }
            }
            .toolbar(.hidden, for: .navigationBar)
        }
        .task(id: "\(fromDay)|\(toDay)") { await load() }
    }

    private func cookingSection(_ rows: [MealCookingRow]) -> some View {
        LedgerFormSection(L10n.shoppingCooking, endsOnRow: true) {
            LedgerSectionStatus(text: L10n.shoppingCookingUnit)
        } content: {
            ForEach(rows) { row in
                let eaten = row.eaten.reduce(0) { $0 + $1.servings }
                LedgerFormRow(row.name, supportingText: who(row, eaten: eaten)) {
                    LedgerStepper(
                        value: MealPlanText.servings(row.cooked),
                        accessibilityLabel: row.name,
                        accessibilityValue: MealPlanText.servings(row.cooked),
                        canDecrement: row.cooked > eaten + 0.001,
                        canIncrement: row.cooked < 100,
                        onDecrement: { cooked[row.mealId] = max(row.cooked - 1, eaten) },
                        onIncrement: { cooked[row.mealId] = min(row.cooked + 1, 100) }
                    )
                }
            }
        }
    }

    /// "Tue Dinner 2, Wed Lunch 2, 2 left over"
    private func who(_ row: MealCookingRow, eaten: Double) -> String {
        var parts = row.eaten.map { eater -> String in
            let day = MealPlanText.weekday(eater.date)
            let meal = L10n.mealPlanMealName(eater.mealType)
            return "\(day) \(meal) \(MealPlanText.servings(eater.servings))"
        }
        if row.cooked > eaten + 0.001 {
            parts.append(L10n.mealPlanLeftOver(MealPlanText.servings(row.cooked - eaten)))
        }
        return parts.joined(separator: ", ")
    }

    private func pantrySection(_ staples: [ShoppingListNeed]) -> some View {
        LedgerFormSection(L10n.shoppingPantry, endsOnRow: true) {
            LedgerSectionStatus(text: L10n.shoppingRemembered)
        } content: {
            ForEach(staples) { need in
                Button {
                    pantry[need.key] = !need.pantry
                } label: {
                    LedgerRowFrame {
                        HStack(spacing: 14) {
                            LedgerCheckbox(isOn: need.pantry)
                            LedgerRowLabel(label: need.name)
                        }
                    }
                }
                .buttonStyle(.ledgerPress)
                .accessibilityAddTraits(need.pantry ? .isSelected : [])
            }
        }
    }

    /// The ingredients of every recipe cooked in the period and the foods in
    /// them, from the cache or else the server.
    private func load() async {
        isLoading = true
        var names: [String] = []
        var loadedRecipes: [String: ShoppingRecipe] = [:]
        var loadedFoods: [String: ShoppingFood] = [:]
        for meal in cooks(in: meals) {
            if let id = meal.recipeId {
                if recipeRepository.recipe(id: id)?.ingredients == nil {
                    do {
                        try await recipeRepository.refreshRecipe(id: id)
                    } catch {
                        report(error)
                    }
                }
                if let recipe = recipeRepository.recipe(id: id), recipe.ingredients != nil {
                    loadedRecipes[id] = ShoppingRecipe(recipe: recipe)
                } else {
                    names.append(meal.name)
                }
            }
        }
        let foodIds = cooks(in: meals).compactMap(\.foodId)
            + loadedRecipes.values.flatMap { $0.ingredients.map(\.foodId) }
        for id in Set(foodIds) {
            if foodRepository.food(id: id) == nil {
                do {
                    try await foodRepository.refreshFood(id: id)
                } catch {
                    report(error)
                }
            }
            if let food = foodRepository.food(id: id) {
                loadedFoods[id] = ShoppingFood(food: food)
            } else {
                names.append(meals.first { $0.foodId == id }?.name ?? ingredientName(id))
            }
        }
        guard !Task.isCancelled else { return }
        recipes = Array(loadedRecipes.values)
        foods = Array(loadedFoods.values)
        missing = Array(Set(names)).sorted()
        isLoading = false
    }

    private func ingredientName(_ foodId: String) -> String {
        for meal in meals {
            guard let id = meal.recipeId, let recipe = recipeRepository.recipe(id: id) else { continue }
            if let name = recipe.ingredients?.first(where: { $0.foodId == foodId })?.food?.name {
                return "\(name) (\(recipe.name))"
            }
            if recipe.ingredients?.contains(where: { $0.foodId == foodId }) == true {
                return recipe.name
            }
        }
        return foodId
    }

    private func report(_ error: Error) {
        ErrorReporter.addBreadcrumb("Shopping list ingredient not loaded", category: "sync", data: [
            "reason": ErrorReporter.reason(for: error)
        ])
    }

    private func create(_ changes: ShoppingListChanges, meals: [PlannedMeal]) {
        for (id, value) in cooked {
            guard let meal = meals.first(where: { $0.id == id }) else { continue }
            let eaten = MealPlanText.eaten(of: meal, servings: meal.servings, people: meal.people, meals: meals)
            let stored: Double? = value > eaten + 0.001 ? value : nil
            do {
                try mealPlanRepository.update(id: id, PlannedMealUpdate(cookedServings: .some(stored)))
            } catch {
                ErrorReporter.capture(error, context: ["operation": "ShoppingCreateSheet.cooked"])
            }
        }
        for (key, value) in pantry {
            shoppingRepository.setPref(ShoppingPrefSet(key: "name:\(key)", pantry: .some(value)))
        }
        shoppingRepository.apply(changes)
        UINotificationFeedbackGenerator().notificationOccurred(.success)
        onCreated()
        dismiss()
    }
}
