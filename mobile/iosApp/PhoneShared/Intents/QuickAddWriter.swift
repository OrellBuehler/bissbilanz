import Foundation
import SwiftData

/// The SwiftData write `QuickAddFoodIntent.perform()` performs, factored out
/// so it's testable without invoking the `AppIntent` machinery (which needs a
/// live `ModelContainer`/`AppDependencyManager` context tests don't set up).
enum QuickAddWriter {
    enum WriteError: Error {
        case foodNotFound(String)
    }

    /// Inserts a `LocalEntry` for the favorite `foodId` names, a food or else a
    /// recipe (the snapshot's favorites hold both), and, in Synced mode, enqueues
    /// the matching `PendingSyncOperation` — the same optimistic-write shape
    /// `EntryRepository.createEntry` produces for the in-app log path, minus
    /// the HealthKit sync and Spotlight donation steps (both app-only and
    /// unnecessary for a background widget action). Does not call
    /// `context.save()` — the caller controls when the write is committed.
    @discardableResult
    static func write(
        foodId: String,
        meal: MealTypeAppEnum,
        servings: Double,
        in context: ModelContext,
        isLocal: Bool
    ) throws -> Entry {
        let food = storedFood(foodId, in: context)
        let recipe = food == nil ? storedRecipe(foodId, in: context) : nil
        guard food != nil || recipe != nil else {
            throw WriteError.foodNotFound(foodId)
        }

        let create = EntryCreate(
            foodId: food?.id,
            recipeId: recipe?.id,
            mealType: meal.serverValue,
            servings: max(servings, 0.0001),
            date: DateFormatting.today
        ).stampingEatenAt()
        let entry = EntryFactory.makeEntry(from: create, id: LocalStore.makeTempId(), food: food, recipe: recipe)
        context.insert(LocalEntry(entry: entry, date: create.date))

        if !isLocal {
            let seq = PendingSyncOperation.nextSeq(in: context)
            context.insert(PendingSyncOperation(seq: seq, operation: .createEntry(body: create, localId: entry.id)))
        }

        return entry
    }

    private static func storedFood(_ id: String, in context: ModelContext) -> Food? {
        var descriptor = FetchDescriptor<LocalFood>(predicate: #Predicate<LocalFood> { $0.id == id })
        descriptor.fetchLimit = 1
        return (try? context.fetch(descriptor))?.first?.toFood()
    }

    private static func storedRecipe(_ id: String, in context: ModelContext) -> Recipe? {
        var descriptor = FetchDescriptor<LocalRecipe>(predicate: #Predicate<LocalRecipe> { $0.id == id })
        descriptor.fetchLimit = 1
        return (try? context.fetch(descriptor))?.first?.toRecipe()
    }
}
