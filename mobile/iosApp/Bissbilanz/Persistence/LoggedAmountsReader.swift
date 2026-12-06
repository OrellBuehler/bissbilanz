import Foundation
import SwiftData

/// One logged food or recipe, as "Fits what's left" reads the diary: what it
/// was, the amount and when it was logged.
struct LoggedAmount: Equatable, Sendable {
    let foodId: String?
    let recipeId: String?
    let servings: Double
    let date: String
    let createdAt: String?

    var key: String? {
        BudgetSuggestions.key(foodId: foodId, recipeId: recipeId)
    }
}

/// The foods and recipes logged from one day to another, read on a background
/// context: 90 days of entries are too many to decode on the main actor.
@ModelActor
actor LoggedAmountsReader {
    /// Detached so the actor, and with it every fetch, is created off the
    /// main actor (see `RecentFoodsReader`).
    static func read(container: ModelContainer, from start: String, to end: String) async -> [LoggedAmount] {
        await Task.detached(priority: .userInitiated) {
            await LoggedAmountsReader(modelContainer: container).amounts(from: start, to: end)
        }.value
    }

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
            return LoggedAmount(
                foodId: row.foodId,
                recipeId: row.recipeId,
                servings: row.servings,
                date: row.date,
                createdAt: row.toEntry()?.createdAt
            )
        }
    }
}
