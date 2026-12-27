import Foundation

/// Turns a planned meal into its diary entry, as the accent "+" and "Log now" do.
@MainActor
enum PlannedMealLogger {
    /// False for a keyword, whose calories the user has to give first.
    static func log(
        _ meal: PlannedMeal,
        entries: EntryRepository,
        foods: FoodRepository,
        recipes: RecipeRepository
    ) async throws -> Bool {
        guard let draft = try MealPlanRules.plannedEntry(meal) else { return false }
        try await entries.createEntry(
            draft.entryCreate(),
            food: meal.foodId.flatMap { foods.food(id: $0) },
            recipe: meal.recipeId.flatMap { recipes.recipe(id: $0) }
        )
        return true
    }
}
