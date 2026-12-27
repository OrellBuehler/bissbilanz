import Foundation
import SwiftData

/// What filling the gaps reads of the store: the dishes to choose from and
/// what was eaten lately.
struct FillData: Sendable {
    let items: [FillPoolItem]
    let history: [FillHistoryEntry]
}

/// Reads every food and recipe and 90 days of the diary on a background
/// context, like `LoggedAmountsReader`.
@ModelActor
actor FillReader {
    static func read(container: ModelContainer, from start: String, to end: String) async -> FillData {
        await Task.detached(priority: .userInitiated) {
            await FillReader(modelContainer: container).data(from: start, to: end)
        }.value
    }

    func data(from start: String, to end: String) -> FillData {
        FillData(items: foodItems() + recipeItems(), history: history(from: start, to: end))
    }

    private func foodItems() -> [FillPoolItem] {
        fetch(FetchDescriptor<LocalFood>()).compactMap { row in
            guard let food = row.toFood(), food.kind != "supplement", food.calories > 0 else { return nil }
            return FillPoolItem(
                key: "food:\(food.id)", name: food.name, calories: food.calories, protein: food.protein,
                rating: food.rating
            )
        }
    }

    private func recipeItems() -> [FillPoolItem] {
        fetch(FetchDescriptor<LocalRecipe>()).compactMap { row in
            guard let recipe = row.toRecipe(), let calories = recipe.caloriesPerServing, calories > 0 else {
                return nil
            }
            return FillPoolItem(
                key: "recipe:\(recipe.id)", name: recipe.name, calories: calories,
                protein: recipe.proteinPerServing ?? 0, rating: recipe.rating
            )
        }
    }

    /// Supplements are no meals.
    private func history(from start: String, to end: String) -> [FillHistoryEntry] {
        let descriptor = FetchDescriptor<LocalEntry>(predicate: #Predicate { $0.date >= start && $0.date <= end })
        return fetch(descriptor).compactMap { row in
            guard let entry = row.toEntry(), entry.supplementId == nil else { return nil }
            return FillHistoryEntry(
                key: BudgetSuggestions.key(
                    foodId: entry.foodId.map(TempIdMap.resolved),
                    recipeId: entry.recipeId.map(TempIdMap.resolved)
                ),
                date: row.date,
                mealType: entry.mealType,
                servings: entry.servings,
                calories: entry.totalCalories
            )
        }
    }

    private func fetch<T: PersistentModel>(_ descriptor: FetchDescriptor<T>) -> [T] {
        do {
            return try modelContext.fetch(descriptor)
        } catch {
            ErrorReporter.capture(error, context: ["operation": "FillReader.fetch"])
            return []
        }
    }
}
