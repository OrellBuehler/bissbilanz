import Foundation

/// The foods and recipes the plan rules read, from the cache or else the server.
@MainActor
enum PlanSourceLoader {
    struct Sources {
        var foods: [ShoppingFood] = []
        var recipes: [ShoppingRecipe] = []
        var missingFoodIds: [String] = []
        var missingRecipeIds: [String] = []
    }

    /// The recipes of `recipeIds` with their ingredients, and the foods of
    /// `foodIds` and of those ingredients. `fresh` asks the server for every recipe
    /// first: the cached ingredients outlive a change made on another device.
    static func load(
        foodIds: [String],
        recipeIds: [String],
        foods: FoodRepository,
        recipes: RecipeRepository,
        fresh: Bool = false
    ) async -> Sources {
        var sources = Sources()
        for id in Set(recipeIds) {
            if fresh || recipes.recipe(id: id)?.ingredients == nil {
                do {
                    try await recipes.refreshRecipe(id: id)
                } catch {
                    report(error)
                }
            }
            if let recipe = recipes.recipe(id: id), recipe.ingredients != nil {
                sources.recipes.append(ShoppingRecipe(recipe: recipe))
            } else {
                sources.missingRecipeIds.append(id)
            }
        }
        for id in Set(foodIds + sources.recipes.flatMap { $0.ingredients.map(\.foodId) }) {
            if foods.food(id: id) == nil {
                do {
                    try await foods.refreshFood(id: id)
                } catch {
                    report(error)
                }
            }
            if let food = foods.food(id: id) {
                sources.foods.append(ShoppingFood(food: food))
            } else {
                sources.missingFoodIds.append(id)
            }
        }
        return sources
    }

    private static func report(_ error: Error) {
        ErrorReporter.addBreadcrumb("Meal plan ingredient not loaded", category: "sync", data: [
            "reason": ErrorReporter.reason(for: error)
        ])
    }
}
