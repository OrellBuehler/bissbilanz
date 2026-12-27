import Foundation

/// Pure construction of an `Entry` from an `EntryCreate` plus the resolved
/// `Food`/`Recipe` it references — no SwiftData/repository dependency, so it's
/// shared between the app's `EntryRepository.createEntry` and the widget
/// extension's `QuickAddFoodIntent`.
enum EntryFactory {
    /// Reads like the server's entry rows: a quick value wins over the food's, the food's
    /// over the recipe's (`COALESCE(quick, food, recipe)`).
    static func makeEntry(from create: EntryCreate, id: String, food: Food?, recipe: Recipe?) -> Entry {
        let recipeServings = recipe?.perServingDivisor ?? 1
        let name = create.quickName ?? food?.name ?? recipe?.name
        let calories = create.quickCalories ?? food?.calories ?? recipe?.calories.map { $0 / recipeServings }
        let protein = create.quickProtein ?? food?.protein ?? recipe?.protein.map { $0 / recipeServings }
        let carbs = create.quickCarbs ?? food?.carbs ?? recipe?.carbs.map { $0 / recipeServings }
        let fat = create.quickFat ?? food?.fat ?? recipe?.fat.map { $0 / recipeServings }
        let fiber = create.quickFiber ?? food?.fiber ?? recipe?.fiber.map { $0 / recipeServings }
        return Entry(
            id: id,
            mealType: create.mealType,
            servings: create.servings,
            notes: create.notes,
            foodId: create.foodId,
            recipeId: create.recipeId,
            plannedMealId: create.plannedMealId,
            quickName: create.quickName,
            quickCalories: create.quickCalories,
            quickProtein: create.quickProtein,
            quickCarbs: create.quickCarbs,
            quickFat: create.quickFat,
            quickFiber: create.quickFiber,
            quickNutrients: create.quickNutrients,
            foodName: name,
            calories: calories,
            protein: protein,
            carbs: carbs,
            fat: fat,
            fiber: fiber,
            servingSize: food?.servingSize,
            servingUnit: food?.servingUnit,
            date: create.date,
            eatenAt: create.eatenAt,
            createdAt: DateFormatting.isoDateTimeString(from: Date()),
            updatedAt: nil
        )
    }
}
