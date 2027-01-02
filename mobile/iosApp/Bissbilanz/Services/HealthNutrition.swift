import Foundation
import shared

/// Hands a day's entries to the shared `healthMeals`, which puts them together
/// as meals for the health app on both phones.
enum HealthNutrition {
    /// What a meal held, by nutrient key, and when it was eaten.
    struct Meal: Equatable {
        let mealType: String
        let start: Date
        let end: Date
        let amounts: [String: Double]
    }

    /// The foods and recipes behind a day's entries, which carry only the five
    /// core macros themselves.
    struct Sources {
        private(set) var foods: [String: HealthFood] = [:]
        private(set) var recipes: [String: AggRecipe] = [:]

        mutating func add(_ food: Food) {
            foods[food.id] = HealthFood(
                servingSize: food.servingSize,
                servingUnit: food.servingUnit.rawValue,
                nutrients: nutrients(of: food)
            )
        }

        /// The food behind a supplement's ingredient, which is in no food list.
        mutating func add(_ food: SupplementBackingFood) {
            foods[food.id] = HealthFood(
                servingSize: food.servingSize,
                servingUnit: food.servingUnit,
                nutrients: nutrients(of: food)
            )
        }

        mutating func add(_ recipe: Recipe) {
            recipes[recipe.id] = AggRecipe(
                id: recipe.id,
                totalServings: recipe.totalServings,
                ingredients: (recipe.ingredients ?? []).map {
                    AggRecipeIngredient(foodId: $0.foodId, quantity: $0.quantity, servingUnit: $0.servingUnit.rawValue)
                }
            )
        }

        /// Every number of the food under its key, the nutrients among them.
        private func nutrients(of food: some Encodable) -> [String: KotlinDouble] {
            let fields = (try? JSONPatch.dictionary(of: food)) ?? [:]
            return fields.compactMapValues { ($0 as? Double).map { KotlinDouble(double: $0) } }
        }
    }

    /// What every entry states itself.
    private static let macroKeys: Set<String> = ["calories", "protein", "carbs", "fat", "fiber"]

    /// Whether these nutrients of a recipe are only known from its ingredients.
    static func needsIngredients(_ nutrients: [HealthNutrient]) -> Bool {
        nutrients.contains { !macroKeys.contains($0.key) }
    }

    static func meals(date: String, entries: [Entry], sources: Sources, keys: Set<String>) -> [Meal] {
        let logged = entries.map { entry in
            HealthEntry(
                mealType: entry.mealType,
                eatenAt: entry.eatenAt,
                createdAt: entry.createdAt,
                servings: entry.servings,
                foodId: entry.foodId,
                recipeId: entry.recipeId,
                own: own(entry)
            )
        }
        let meals = HealthNutritionKt.healthMeals(
            date: date,
            entries: logged,
            foods: sources.foods,
            recipes: sources.recipes,
            keys: keys
        )
        return meals.map { meal in
            Meal(
                mealType: meal.mealType,
                start: Date(timeIntervalSince1970: Double(meal.startMillis) / 1000),
                end: Date(timeIntervalSince1970: Double(meal.endMillis) / 1000),
                amounts: meal.amounts.mapValues(\.doubleValue)
            )
        }
    }

    static func marker(_ content: String) -> String {
        HealthNutritionKt.healthMarker(content: content)
    }

    private static func own(_ entry: Entry) -> [String: KotlinDouble] {
        var values = entry.quickNutrients ?? [:]
        values["calories"] = entry.calories ?? entry.quickCalories
        values["protein"] = entry.protein ?? entry.quickProtein
        values["carbs"] = entry.carbs ?? entry.quickCarbs
        values["fat"] = entry.fat ?? entry.quickFat
        values["fiber"] = entry.fiber ?? entry.quickFiber
        return values.mapValues { KotlinDouble(double: $0) }
    }
}
