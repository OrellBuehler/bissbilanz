import Foundation
import SwiftData

/// One logged food or recipe, as "Fits what's left" reads the diary: what it
/// was, the amount, the day and when it was logged (epoch milliseconds).
struct LoggedAmount: Equatable, Sendable {
    let id: String
    let foodId: String?
    let recipeId: String?
    let servings: Double
    let date: String
    let loggedAt: Double?

    var key: String? {
        BudgetSuggestions.key(foodId: foodId, recipeId: recipeId)
    }
}

/// What "Fits what's left" reads of the diary: the logged amounts and the
/// stored foods they name.
struct LoggedHistory: Sendable {
    let amounts: [LoggedAmount]
    let foods: [Food]
}

/// The foods and recipes logged from one day to another, and those foods,
/// read on a background context: 90 days of entries and their foods are too
/// many to decode on the main actor.
@ModelActor
actor LoggedAmountsReader {
    /// Detached so the actor, and with it every fetch, is created off the
    /// main actor (see `RecentFoodsReader`).
    static func read(container: ModelContainer, from start: String, to end: String) async -> LoggedHistory {
        await Task.detached(priority: .userInitiated) {
            await LoggedAmountsReader(modelContainer: container).history(from: start, to: end)
        }.value
    }

    func history(from start: String, to end: String) -> LoggedHistory {
        let amounts = amounts(from: start, to: end)
        return LoggedHistory(amounts: amounts, foods: foods(ids: amounts.compactMap(\.foodId)))
    }

    /// A food or recipe logged under a temporary id is read under the id the
    /// server gave it since, as `FoodRepository.food(id:)` does.
    func amounts(from start: String, to end: String) -> [LoggedAmount] {
        let descriptor = FetchDescriptor<LocalEntry>(predicate: #Predicate { $0.date >= start && $0.date <= end })
        let rows: [LocalEntry]
        do {
            rows = try modelContext.fetch(descriptor)
        } catch {
            ErrorReporter.capture(error, context: ["operation": "LoggedAmountsReader.amounts"])
            return []
        }
        return rows.compactMap { row in
            guard row.foodId != nil || row.recipeId != nil else { return nil }
            let loggedAt = row.loggedAt.flatMap(DateFormatting.isoDateTime(from:))
            return LoggedAmount(
                id: row.id,
                foodId: row.foodId.map(TempIdMap.resolved),
                recipeId: row.recipeId.map(TempIdMap.resolved),
                servings: row.servings,
                date: row.date,
                loggedAt: loggedAt.map { ($0.timeIntervalSince1970 * 1000).rounded() }
            )
        }
    }

    /// The stored foods among `ids`, one fetch per 500; ids the store does not
    /// hold are left out.
    func foods(ids: [String]) -> [Food] {
        let unique = Array(Set(ids.map(TempIdMap.resolved)))
        var foods: [Food] = []
        for start in stride(from: 0, to: unique.count, by: 500) {
            let chunk = Array(unique[start ..< min(start + 500, unique.count)])
            let descriptor = FetchDescriptor<LocalFood>(predicate: #Predicate { chunk.contains($0.id) })
            do {
                foods += try modelContext.fetch(descriptor).compactMap { $0.toFood() }
            } catch {
                ErrorReporter.capture(error, context: ["operation": "LoggedAmountsReader.foods"])
            }
        }
        return foods
    }
}
