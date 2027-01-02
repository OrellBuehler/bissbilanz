import Foundation
import SwiftData

/// Shared SwiftData mutations for re-keying a local row to a (server) record
/// and rewriting every local reference to the old id. Used by the sync queue
/// (replacing optimistic `temp_` rows once their queued create drains) and by
/// the login migrator (normalization + upload re-keying) — the one place that
/// owns "what points at a food/recipe/supplement id locally".
@MainActor
enum LocalRemap {
    // MARK: - Replacements (old row → new record)

    static func replaceFood(id oldId: String, with food: Food, in context: ModelContext) {
        if let row = foodRow(id: oldId, in: context), food.id != oldId {
            context.delete(row)
        }
        upsertFood(food, in: context)
        remapFoodReferences(from: oldId, to: food.id, in: context)
        TempIdMap.record(from: oldId, to: food.id)
        context.saveReportingFailure("LocalRemap.save")
    }

    static func replaceRecipe(id oldId: String, with recipe: Recipe, in context: ModelContext) {
        var replacement = recipe
        if let row = recipeRow(id: oldId, in: context) {
            // A create body carries no labels, so the drained record has none
            // while the user's (or the labeller's) still ride a queued op:
            // keep them on the row until that op's result refreshes it.
            if (recipe.labels ?? []).isEmpty, !row.labels.isEmpty {
                replacement.labels = row.labels
            }
            if recipe.id != oldId {
                context.delete(row)
            }
        }
        upsertRecipe(replacement, in: context)
        remapRecipeReferences(from: oldId, to: recipe.id, in: context)
        TempIdMap.record(from: oldId, to: recipe.id)
        context.saveReportingFailure("LocalRemap.save")
    }

    static func replaceEntry(id oldId: String, with entry: Entry, date: String, in context: ModelContext) {
        if let row = entryRow(id: oldId, in: context), entry.id != oldId {
            context.delete(row)
        }
        upsertEntry(entry, date: date, in: context)
        context.saveReportingFailure("LocalRemap.save")
    }

    static func replaceWeight(id oldId: String, with entry: WeightEntry, in context: ModelContext) {
        if let row = weightRow(id: oldId, in: context), entry.id != oldId {
            context.delete(row)
        }
        upsertWeight(entry, in: context)
        context.saveReportingFailure("LocalRemap.save")
        reindexSpotlight(oldId: oldId, weight: entry)
    }

    static func replaceSleep(id oldId: String, with entry: SleepEntry, in context: ModelContext) {
        if let row = sleepRow(id: oldId, in: context), entry.id != oldId {
            context.delete(row)
        }
        upsertSleep(entry, in: context)
        context.saveReportingFailure("LocalRemap.save")
        reindexSpotlight(oldId: oldId, sleep: entry)
    }

    /// Re-keys the Spotlight record along with the row: a `temp_` id that
    /// stayed in the index would resolve to nothing once the queued create
    /// drained. Built straight from the record rather than through
    /// `BodyReader`, because this also runs once per row during the login
    /// migration and a store read per row would make that pass quadratic. The
    /// entry is indexed without its predecessor's delta; the launch-time
    /// backfill fills that back in.
    private static func reindexSpotlight(oldId: String, weight entry: WeightEntry) {
        IntentDonations.indexWeights([WeightEntity(entry: entry)])
        if entry.id != oldId {
            IntentDonations.removeWeights([oldId])
        }
    }

    private static func reindexSpotlight(oldId: String, sleep entry: SleepEntry) {
        IntentDonations.indexSleeps([SleepEntity(entry: entry)])
        if entry.id != oldId {
            IntentDonations.removeSleeps([oldId])
        }
    }

    static func replaceReminder(id oldId: String, with reminder: Reminder, in context: ModelContext) {
        if let row = reminderRow(id: oldId, in: context), reminder.id != oldId {
            context.delete(row)
        }
        upsertReminder(reminder, in: context)
        context.saveReportingFailure("LocalRemap.save")
    }

    static func replaceSupplement(
        id oldId: String,
        with supplement: Supplement,
        rekeyLogIds: Bool,
        in context: ModelContext
    ) {
        if let row = supplementRow(id: oldId, in: context), supplement.id != oldId {
            context.delete(row)
        }
        upsertSupplement(supplement, in: context)
        remapSupplementReferences(from: oldId, to: supplement.id, rekeyLogIds: rekeyLogIds, in: context)
        context.saveReportingFailure("LocalRemap.save")
    }

    // MARK: - Photos

    /// Puts the hosted URLs of photos that waited for the server into the row
    /// they belong to and the entries that show it. A `lost` photo is taken out.
    static func replacePhotos(
        _ hosted: [String: String],
        lost: Set<String>,
        table: String?,
        id: String,
        in context: ModelContext
    ) {
        func replaced<T: Codable>(_ record: T?) -> T? {
            guard let record else { return nil }
            do {
                let fields = try JSONPatch.dictionary(of: record).mapValues {
                    photosReplaced(in: $0, hosted, lost: lost)
                }
                return try JSONPatch.decode(T.self, from: fields)
            } catch {
                ErrorReporter.captureWarning(
                    "Replacing a waiting photo failed",
                    context: ["reason": ErrorReporter.reason(for: error)]
                )
                return nil
            }
        }

        let entries: FetchDescriptor<LocalEntry>
        switch table {
        case "foods":
            if let row = foodRow(id: id, in: context), let food = replaced(row.toFood()) { row.update(from: food) }
            entries = FetchDescriptor<LocalEntry>(predicate: #Predicate { $0.foodId == id })
        case "recipes":
            if let row = recipeRow(id: id, in: context), let recipe = replaced(row.toRecipe()) {
                row.update(from: recipe)
            }
            entries = FetchDescriptor<LocalEntry>(predicate: #Predicate { $0.recipeId == id })
        default:
            return
        }
        for row in (try? context.fetch(entries)) ?? [] {
            guard let entry = row.toEntry(), let url = entry.imageUrl, hosted[url] != nil || lost.contains(url),
                  let patched = replaced(entry)
            else { continue }
            row.jsonData = LocalStoreCoding.encode(patched)
        }
        context.saveReportingFailure("LocalRemap.save")
    }

    private static func photosReplaced(in value: Any, _ hosted: [String: String], lost: Set<String>) -> Any {
        switch value {
        case let text as String:
            if lost.contains(text) { return NSNull() }
            return hosted[text] ?? text
        case let list as [Any]:
            return list.map { photosReplaced(in: $0, hosted, lost: lost) }
        case let object as [String: Any]:
            return object.mapValues { photosReplaced(in: $0, hosted, lost: lost) }
        default:
            return value
        }
    }

    // MARK: - Reference rewriting

    /// Rewrites entry, recipe-ingredient and supplement-ingredient references
    /// to a food id (typed columns and the embedded ids inside `jsonData`).
    static func remapFoodReferences(from oldId: String, to newId: String, in context: ModelContext) {
        guard oldId != newId else { return }
        PlanStore.remapSource(from: oldId, to: newId, in: context)
        let entryDescriptor = FetchDescriptor<LocalEntry>(predicate: #Predicate { $0.foodId == oldId })
        for row in (try? context.fetch(entryDescriptor)) ?? [] {
            row.foodId = newId
            if let entry = row.toEntry() {
                do {
                    let patched = try JSONPatch.merged(Entry.self, base: entry, patch: ["foodId": newId])
                    row.jsonData = LocalStoreCoding.encode(patched)
                } catch {
                    ErrorReporter.captureWarning("Remapping an entry reference failed", context: ["reason": ErrorReporter.reason(for: error)])
                }
            }
        }
        // Recipes and supplements keep their ingredient food ids inside the
        // JSON blob, so there is no column to filter on — but a byte search for
        // the id rules a row out far more cheaply than parsing it. Without this
        // the migration's `uploadFoods` loop turned the pass into
        // O(foods × (recipes + supplements)) full JSON round trips, and
        // `normalizeOnce` paid the same before the upload even started.
        guard let needle = oldId.data(using: .utf8) else { return }
        for row in (try? context.fetch(FetchDescriptor<LocalRecipe>())) ?? [] {
            guard row.jsonData.range(of: needle) != nil else { continue }
            if let patched = patchIngredientFoodIds(in: row.jsonData, from: oldId, to: newId) {
                row.jsonData = patched
            }
        }
        for row in (try? context.fetch(FetchDescriptor<LocalSupplement>())) ?? [] {
            guard row.jsonData.range(of: needle) != nil else { continue }
            if let patched = patchIngredientFoodIds(in: row.jsonData, from: oldId, to: newId) {
                row.jsonData = patched
            }
        }
    }

    static func remapRecipeReferences(from oldId: String, to newId: String, in context: ModelContext) {
        guard oldId != newId else { return }
        PlanStore.remapSource(from: oldId, to: newId, in: context)
        let descriptor = FetchDescriptor<LocalEntry>(predicate: #Predicate { $0.recipeId == oldId })
        for row in (try? context.fetch(descriptor)) ?? [] {
            row.recipeId = newId
            if let entry = row.toEntry() {
                do {
                    let patched = try JSONPatch.merged(Entry.self, base: entry, patch: ["recipeId": newId])
                    row.jsonData = LocalStoreCoding.encode(patched)
                } catch {
                    ErrorReporter.captureWarning("Remapping an entry reference failed", context: ["reason": ErrorReporter.reason(for: error)])
                }
            }
        }
    }

    /// Rewrites supplement-log rows to a new supplement id. The synthesized
    /// log row id (`"<supplementId>-<date>"`) doubles as the uploaded-marker
    /// during migration: it is only re-keyed during normalization
    /// (`rekeyLogIds` true) or after the log itself was uploaded — NOT when
    /// the owning supplement gets its server id, so a `temp_`-prefixed log id
    /// still means "this log has not been uploaded yet".
    static func remapSupplementReferences(
        from oldId: String,
        to newId: String,
        rekeyLogIds: Bool,
        in context: ModelContext
    ) {
        guard oldId != newId else { return }
        let descriptor = FetchDescriptor<LocalSupplementLog>(predicate: #Predicate { $0.supplementId == oldId })
        for row in (try? context.fetch(descriptor)) ?? [] {
            let keptId = row.id
            let date = row.date
            let takenAt = row.takenAt
            context.delete(row)
            let replacement = LocalSupplementLog(supplementId: newId, date: date, takenAt: takenAt)
            if !rekeyLogIds {
                replacement.id = keptId
            }
            context.insert(replacement)
        }
    }

    // MARK: - Upserts

    static func upsertFood(_ food: Food, in context: ModelContext) {
        if let row = foodRow(id: food.id, in: context) {
            row.update(from: food)
        } else {
            context.insert(LocalFood(food: food))
        }
    }

    static func upsertRecipe(_ recipe: Recipe, in context: ModelContext) {
        if let row = recipeRow(id: recipe.id, in: context) {
            row.update(from: recipe)
        } else {
            context.insert(LocalRecipe(recipe: recipe))
        }
    }

    static func upsertEntry(_ entry: Entry, date: String, in context: ModelContext) {
        if let row = entryRow(id: entry.id, in: context) {
            row.update(from: entry, date: date)
        } else {
            context.insert(LocalEntry(entry: entry, date: date))
        }
    }

    static func upsertWeight(_ entry: WeightEntry, in context: ModelContext) {
        if let row = weightRow(id: entry.id, in: context) {
            row.update(from: entry)
        } else {
            context.insert(LocalWeightEntry(entry: entry))
        }
    }

    static func upsertSleep(_ entry: SleepEntry, in context: ModelContext) {
        if let row = sleepRow(id: entry.id, in: context) {
            row.update(from: entry)
        } else {
            context.insert(LocalSleepEntry(entry: entry))
        }
    }

    static func upsertReminder(_ reminder: Reminder, in context: ModelContext) {
        if let row = reminderRow(id: reminder.id, in: context) {
            row.update(from: reminder)
        } else {
            context.insert(LocalReminder(reminder: reminder))
        }
    }

    static func upsertSupplement(_ supplement: Supplement, in context: ModelContext) {
        if let row = supplementRow(id: supplement.id, in: context) {
            row.update(from: supplement)
        } else {
            context.insert(LocalSupplement(supplement: supplement))
        }
    }

    // MARK: - Row lookups

    static func foodRow(id: String, in context: ModelContext) -> LocalFood? {
        var descriptor = FetchDescriptor<LocalFood>(predicate: #Predicate { $0.id == id })
        descriptor.fetchLimit = 1
        return (try? context.fetch(descriptor))?.first
    }

    static func recipeRow(id: String, in context: ModelContext) -> LocalRecipe? {
        var descriptor = FetchDescriptor<LocalRecipe>(predicate: #Predicate { $0.id == id })
        descriptor.fetchLimit = 1
        return (try? context.fetch(descriptor))?.first
    }

    static func entryRow(id: String, in context: ModelContext) -> LocalEntry? {
        var descriptor = FetchDescriptor<LocalEntry>(predicate: #Predicate { $0.id == id })
        descriptor.fetchLimit = 1
        return (try? context.fetch(descriptor))?.first
    }

    static func weightRow(id: String, in context: ModelContext) -> LocalWeightEntry? {
        var descriptor = FetchDescriptor<LocalWeightEntry>(predicate: #Predicate { $0.id == id })
        descriptor.fetchLimit = 1
        return (try? context.fetch(descriptor))?.first
    }

    static func sleepRow(id: String, in context: ModelContext) -> LocalSleepEntry? {
        var descriptor = FetchDescriptor<LocalSleepEntry>(predicate: #Predicate { $0.id == id })
        descriptor.fetchLimit = 1
        return (try? context.fetch(descriptor))?.first
    }

    static func reminderRow(id: String, in context: ModelContext) -> LocalReminder? {
        var descriptor = FetchDescriptor<LocalReminder>(predicate: #Predicate { $0.id == id })
        descriptor.fetchLimit = 1
        return (try? context.fetch(descriptor))?.first
    }

    static func supplementRow(id: String, in context: ModelContext) -> LocalSupplement? {
        var descriptor = FetchDescriptor<LocalSupplement>(predicate: #Predicate { $0.id == id })
        descriptor.fetchLimit = 1
        return (try? context.fetch(descriptor))?.first
    }

    // MARK: - JSON ingredient patching

    /// Rewrites `ingredients[].foodId` (and the embedded `food.id`) inside an
    /// encoded recipe/supplement payload. Returns nil when nothing referenced
    /// the old id.
    private static func patchIngredientFoodIds(in data: Data, from oldId: String, to newId: String) -> Data? {
        guard var dict = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              var ingredients = dict["ingredients"] as? [[String: Any]]
        else { return nil }

        var changed = false
        for index in ingredients.indices {
            if ingredients[index]["foodId"] as? String == oldId {
                ingredients[index]["foodId"] = newId
                changed = true
            }
            if var food = ingredients[index]["food"] as? [String: Any], food["id"] as? String == oldId {
                food["id"] = newId
                ingredients[index]["food"] = food
                changed = true
            }
        }
        guard changed else { return nil }
        dict["ingredients"] = ingredients
        return try? JSONSerialization.data(withJSONObject: dict)
    }
}
