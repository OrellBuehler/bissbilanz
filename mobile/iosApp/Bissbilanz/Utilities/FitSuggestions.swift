import Foundation

/// A food or a recipe "Fits what's left" offers in Log food, with the amount
/// the rule proposes.
struct FitSuggestion: Identifiable {
    let food: Food?
    let recipe: Recipe?
    let suggestion: BudgetSuggestion

    var id: String {
        suggestion.key
    }

    var name: String {
        food?.name ?? recipe?.name ?? ""
    }

    /// The proposed amount: "150 g" of a food with a serving size, else the
    /// count, "1.5 ×", as on the web.
    var amount: String {
        let servings = suggestion.servings
        if let food, food.servingSize > 0 {
            return "\(MacroFormat.nutrient(food.servingSize * servings)) \(food.servingUnit.displayName)"
        }
        return "\(MacroFormat.servings(servings)) \u{00D7}"
    }

    /// "150 g · +24 g protein": the proposed amount and the gap it closes most.
    var caption: String {
        guard let macro = suggestion.helps else { return amount }
        let grams = suggestion.macros[macro]
        let figure = abs(grams) < 10 ? MacroFormat.nutrient((grams * 10).rounded() / 10) : MacroFormat.kcal(grams)
        return "\(amount) \u{00B7} \(L10n.ledgerFitsHelps(macro, grams: figure))"
    }

    /// The entry "+" logs: the proposed amount of this food or recipe, in the
    /// meal and on the day Log food is on.
    func entry(mealType: String, date: String) -> EntryCreate? {
        if let food {
            return EntryCreate(foodId: food.id, mealType: mealType, servings: suggestion.servings, date: date)
        }
        if let recipe {
            return EntryCreate(recipeId: recipe.id, mealType: mealType, servings: suggestion.servings, date: date)
        }
        return nil
    }
}

extension BudgetSuggestions {
    static func key(foodId: String?, recipeId: String?) -> String? {
        if let foodId { return "food:\(foodId)" }
        if let recipeId { return "recipe:\(recipeId)" }
        return nil
    }

    private static func macros(_ food: Food) -> BudgetMacros {
        BudgetMacros(calories: food.calories, protein: food.protein, carbs: food.carbs, fat: food.fat, fiber: food.fiber)
    }

    /// A recipe's per-serving figures; nil when its nutrition is unknown.
    private static func macros(_ recipe: Recipe) -> BudgetMacros? {
        guard let calories = recipe.caloriesPerServing else { return nil }
        return BudgetMacros(
            calories: calories,
            protein: recipe.proteinPerServing ?? 0,
            carbs: recipe.carbsPerServing ?? 0,
            fat: recipe.fatPerServing ?? 0,
            fiber: recipe.fiberPerServing ?? 0
        )
    }

    /// The foods and recipes Log food already lists (recents, favourites and
    /// whatever the diary holds) as suggestion candidates, by the shared
    /// `candidates(today:items:history:)` rule. The store keeps no last amount
    /// for a recent food, so without history one serving stands in. Mirrors
    /// the web's `fitCandidates` (`src/lib/components/entries/log-food/suggestions.ts`).
    static func candidates(today: String, foods: [Food], recipes: [Recipe], history: [LoggedAmount]) -> [BudgetCandidate] {
        var items = foods.map { BudgetPoolItem(key: "food:\($0.id)", perServing: macros($0), lastServings: nil) }
        for recipe in recipes {
            if let perServing = macros(recipe) {
                items.append(BudgetPoolItem(key: "recipe:\(recipe.id)", perServing: perServing, lastServings: nil))
            }
        }
        let logged = history.compactMap { amount -> BudgetHistoryEntry? in
            guard let key = amount.key else { return nil }
            return BudgetHistoryEntry(id: amount.id, key: key, servings: amount.servings, date: amount.date, loggedAt: amount.loggedAt)
        }
        return candidates(today: today, items: items, history: logged)
    }

    /// What "Fits what's left" shows for the day and meal Log food logs to.
    static func fits(
        date: String,
        today: String,
        goals: Goals?,
        activityCalories: Int?,
        preferences: Preferences,
        dayEntries: [Entry],
        mealType: String,
        foods: [Food],
        recipes: [Recipe],
        history: [LoggedAmount]
    ) -> [FitSuggestion] {
        var eaten = BudgetMacros(calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0)
        for entry in dayEntries {
            eaten.calories += entry.totalCalories
            eaten.protein += entry.totalProtein
            eaten.carbs += entry.totalCarbs
            eaten.fat += entry.totalFat
            eaten.fiber += entry.totalFiber
        }
        let loggedToday = dayEntries.compactMap { entry -> BudgetLoggedEntry? in
            key(foodId: entry.foodId, recipeId: entry.recipeId).map { BudgetLoggedEntry(key: $0, mealType: entry.mealType) }
        }
        let suggestions = suggest(
            date: date,
            today: today,
            goals: goals,
            activityCalories: activityCalories,
            activityEnabled: preferences.activityGoalAdjustment,
            creditPercent: preferences.activityCreditPercent,
            eaten: eaten,
            mealType: mealType,
            loggedToday: loggedToday,
            candidates: candidates(today: today, foods: foods, recipes: recipes, history: history)
        )
        var foodsByKey: [String: Food] = [:]
        for food in foods where foodsByKey["food:\(food.id)"] == nil {
            foodsByKey["food:\(food.id)"] = food
        }
        var recipesByKey: [String: Recipe] = [:]
        for recipe in recipes where recipesByKey["recipe:\(recipe.id)"] == nil {
            recipesByKey["recipe:\(recipe.id)"] = recipe
        }
        return suggestions.compactMap { suggestion -> FitSuggestion? in
            if let food = foodsByKey[suggestion.key] {
                return FitSuggestion(food: food, recipe: nil, suggestion: suggestion)
            }
            if let recipe = recipesByKey[suggestion.key] {
                return FitSuggestion(food: nil, recipe: recipe, suggestion: suggestion)
            }
            return nil
        }
    }
}
