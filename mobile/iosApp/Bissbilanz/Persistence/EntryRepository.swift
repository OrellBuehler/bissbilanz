import Foundation
import Observation
import SwiftData
import TipKit

/// Local-first repository for food entries and day properties.
///
/// Reads come from SwiftData and `refresh(date:)` replaces the cached day with
/// the server response (mirroring Android's `cacheEntries`). Writes are
/// SwiftData-first: the local row is written immediately and the API call is
/// queued via the sync manager. In Synced mode the queue drains right away
/// when online and replaces optimistic `temp_` rows with server records; in
/// Local mode nothing is enqueued, refresh is a no-op and temp ids stay until
/// the login migration uploads them.
@MainActor
@Observable
final class EntryRepository {
    private let context: ModelContext
    private let api: BissbilanzAPI
    private let appMode: AppModeManager
    private let syncManager: SyncManager
    /// Used only to cancel today's meal reminder on a log — nil in tests that
    /// don't need reminder behavior.
    private let reminderRepository: ReminderRepository?
    /// Fetches a recipe with its ingredients and says whether they are here now.
    @ObservationIgnored var loadRecipe: ((String) async -> Bool)?

    /// True under any XCTest host. Mirrors `BissbilanzApp.isRunningTests`
    /// (private there, so re-derived here) — `BissbilanzTests` has no host
    /// app, so `BissbilanzApp.init()`'s `Tips.configure()` never runs for it.
    private static let isRunningUnderTests =
        ProcessInfo.processInfo.environment["XCTestConfigurationFilePath"] != nil
            || NSClassFromString("XCTestCase") != nil

    init(
        context: ModelContext, api: BissbilanzAPI, appMode: AppModeManager, syncManager: SyncManager,
        reminderRepository: ReminderRepository? = nil
    ) {
        self.context = context
        self.api = api
        self.appMode = appMode
        self.syncManager = syncManager
        self.reminderRepository = reminderRepository
    }

    // MARK: - Reads (local)

    func entries(date: String) -> [Entry] {
        let descriptor = FetchDescriptor<LocalEntry>(predicate: #Predicate { $0.date == date })
        let rows = (try? context.fetch(descriptor)) ?? []
        return rows.compactMap { $0.toEntry() }.sorted { lhs, rhs in
            let l = lhs.createdAt ?? lhs.eatenAt ?? ""
            let r = rhs.createdAt ?? rhs.eatenAt ?? ""
            if l != r { return l < r }
            return lhs.id < rhs.id
        }
    }

    /// A whole date span in one fetch, grouped by day. The dashboard's trend
    /// and top-foods cards walk a week at a time and used to run one
    /// `entries(date:)` per day — seven synchronous SwiftData fetches on the
    /// main actor for the app's most-used screen. Unsorted: both callers
    /// aggregate rather than list.
    func entriesByDate(from startDate: String, to endDate: String) -> [String: [Entry]] {
        let descriptor = FetchDescriptor<LocalEntry>(
            predicate: #Predicate { $0.date >= startDate && $0.date <= endDate }
        )
        let rows = (try? context.fetch(descriptor)) ?? []
        return Dictionary(grouping: rows, by: \.date).mapValues { dayRows in
            dayRows.compactMap { $0.toEntry() }
        }
    }

    /// Local month aggregation for the calendar (used in Local mode, where
    /// the local store holds every entry). Each day is judged against its
    /// goal raised by its activity, as `CalendarDay.days(from:)` does for the
    /// server's month.
    func calendarDays(
        year: Int,
        month: Int,
        calorieGoal: Double?,
        preferences: Preferences = .defaults
    ) -> [CalendarDay] {
        let monthPrefix = String(format: "%04d-%02d-", year, month)
        let start = monthPrefix + "01"
        let end = monthPrefix + "31"
        let descriptor = FetchDescriptor<LocalEntry>(predicate: #Predicate { $0.date >= start && $0.date <= end })
        let rows = (try? context.fetch(descriptor)) ?? []
        let activity = activityCaloriesByDate(from: start, to: end)
        var wire: [String: CalendarDayData] = [:]
        for (date, dayRows) in Dictionary(grouping: rows, by: \.date) {
            wire[date] = CalendarDayData(
                calories: dayRows.reduce(0.0) { $0 + $1.calories * $1.servings },
                hasEntries: true,
                activityCalories: activity[date]
            )
        }
        return CalendarDay.days(from: wire, calorieGoal: calorieGoal, preferences: preferences)
    }

    // MARK: - Refresh (API → store)

    func refresh(date: String) async throws {
        guard !appMode.isLocal else {
            // No server to pull from, but the local store may have changed
            // outside the repository (widget quick-adds) — re-sync Health so
            // those entries aren't lost until the next in-app mutation.
            syncDayToHealth(date)
            return
        }
        let fetched = try await api.getEntries(date: date)
        // Preserve local rows the server response must not clobber: any row
        // with an un-uploaded queued write, which covers optimistic `temp_`
        // creates (their queued create carries the temp id as affectedId). A
        // forced refresh right after an edit (see DayLogView.loadEntries) races
        // the async sync-queue upload, so the still-stale server row would
        // otherwise overwrite the edit until the next manual refresh.
        //
        // Temp rows are deliberately NOT exempt on their own: once the queue
        // has dropped a create (404 on its food reference, 409, max retries)
        // nothing will ever upload it, and keeping the row made the entry live
        // on in the day log forever while the server never had it (Sentry
        // BISSBILANZ-33). Android's `cacheEntries` keeps only pending ids for
        // the same reason.
        let pendingIds = syncManager.pendingAffectedIds(table: "entries")
        let descriptor = FetchDescriptor<LocalEntry>(predicate: #Predicate { $0.date == date })
        // Keyed off the bulk fetch the delete pass already needs, so the upsert
        // below doesn't run a `fetchRow(id:)` of its own per server row.
        var rowsById = Dictionary(
            ((try? context.fetch(descriptor)) ?? []).map { ($0.id, $0) },
            uniquingKeysWith: { first, _ in first }
        )
        for (id, row) in rowsById where !pendingIds.contains(id) {
            context.delete(row)
            rowsById.removeValue(forKey: id)
        }
        for entry in fetched where !pendingIds.contains(entry.id) {
            if let row = rowsById[entry.id] {
                row.update(from: entry, date: date)
            } else {
                let row = LocalEntry(entry: entry, date: date)
                context.insert(row)
                rowsById[entry.id] = row
            }
        }
        save()
        // Entries logged outside this device (web, MCP, Android) only reach the
        // app through this refresh — push the day to Health here too, or its
        // totals stay frozen at the last in-app mutation. The unchanged-day
        // guard in syncNutrition keeps repeated refreshes free.
        syncDayToHealth(date)
        IntentDonations.dayChanged([date])
    }

    /// Replaces the cached entries for a whole date span in one request.
    ///
    /// `refresh(date:)` pulls a single day, which is all the day log needs; the
    /// insights screen needs up to 90 days at once and would otherwise compute
    /// over whichever days the user happened to have visited. Conflict handling
    /// matches the per-day refresh exactly — optimistic `temp_` rows and rows
    /// with an un-uploaded queued write survive the server response.
    ///
    /// Deliberately does not push to Health: that is a per-day diff, and running
    /// it 90 times for a backfill would cost far more than it is worth. Days the
    /// user actually opens still sync through `refresh(date:)`.
    func refreshRange(startDate: String, endDate: String) async throws {
        guard !appMode.isLocal else { return }
        let fetched = try await api.getEntriesRange(startDate: startDate, endDate: endDate)

        let pendingIds = syncManager.pendingAffectedIds(table: "entries")
        let descriptor = FetchDescriptor<LocalEntry>(
            predicate: #Predicate { $0.date >= startDate && $0.date <= endDate }
        )
        var rowsById = Dictionary(
            ((try? context.fetch(descriptor)) ?? []).map { ($0.id, $0) },
            uniquingKeysWith: { first, _ in first }
        )
        for (id, row) in rowsById where !pendingIds.contains(id) {
            context.delete(row)
            rowsById.removeValue(forKey: id)
        }
        for entry in fetched where !pendingIds.contains(entry.id) {
            // The range endpoint carries the date on each entry; skip anything
            // that somehow lacks one rather than filing it under the wrong day.
            guard let date = entry.date else { continue }
            if let row = rowsById[entry.id] {
                row.update(from: entry, date: date)
            } else {
                let row = LocalEntry(entry: entry, date: date)
                context.insert(row)
                rowsById[entry.id] = row
            }
        }
        save()
        // Only the days the response actually carried entries for: a 90-day
        // backfill must not rebuild a Spotlight entry for every empty day in
        // the window.
        IntentDonations.dayChanged(Set(fetched.compactMap(\.date)))
    }

    /// Dates with a locally cached entry pointing at any of `foodIds` — used
    /// after a food goes missing server-side (deleted, or merged into
    /// another food via `mergeFoods`) to know which days to re-pull so the
    /// entry's `foodId` and (for a merge) rescaled servings catch up with the
    /// server's repoint. See `SyncManager.onFoodReferenceMissing`.
    func localDates(referencingFoodIds foodIds: Set<String>) -> Set<String> {
        guard !foodIds.isEmpty else { return [] }
        let descriptor = FetchDescriptor<LocalEntry>(predicate: #Predicate { $0.foodId != nil })
        let rows = (try? context.fetch(descriptor)) ?? []
        return Set(rows.compactMap { row in
            guard let foodId = row.foodId, foodIds.contains(foodId) else { return nil }
            return row.date
        })
    }

    /// The same for recipes: days whose cached entries log one of `recipeIds`,
    /// whose macros come from the recipe's ingredients.
    func localDates(referencingRecipeIds recipeIds: Set<String>) -> Set<String> {
        guard !recipeIds.isEmpty else { return [] }
        let descriptor = FetchDescriptor<LocalEntry>(predicate: #Predicate { $0.recipeId != nil })
        let rows = (try? context.fetch(descriptor)) ?? []
        return Set(rows.compactMap { row in
            guard let recipeId = row.recipeId, recipeIds.contains(recipeId) else { return nil }
            return row.date
        })
    }

    // MARK: - Writes (local first + queued upload)

    @discardableResult
    func createEntry(_ create: EntryCreate, food: Food? = nil, recipe: Recipe? = nil) async throws -> Entry {
        var create = create.stampingEatenAt()
        if let foodId = create.foodId { create.foodId = TempIdMap.resolved(foodId) }
        if let recipeId = create.recipeId { create.recipeId = TempIdMap.resolved(recipeId) }
        let food = food.map { resolvedFood($0) }
        let recipe = recipe.map { resolvedRecipe($0) }
        let temp = Self.makeEntry(from: create, id: LocalStore.makeTempId(), food: food, recipe: recipe)
        upsert(temp, date: create.date)
        if let mealId = create.plannedMealId {
            PlanStore.setLogged(true, mealId: mealId, in: context)
        }
        save()
        syncManager.enqueue(.createEntry(body: create, localId: temp.id))
        syncDayToHealth(create.date, knownFood: food)
        // Feed Siri suggestions / Spotlight when a known food or recipe was
        // logged. No-op outside the app (e.g. in tests) — see IntentDonations.
        if food != nil || recipe != nil {
            IntentDonations.donateLog(food: food, recipe: recipe, mealType: create.mealType)
        }
        IntentDonations.dayChanged([create.date])
        // Single funnel for every successful log (search, favorites, quick
        // entry, recipes, Siri/Shortcuts, the Apple Watch relay) — feeds the
        // `FavoritesLoggingTip` / `WidgetsTip` donation-count rules. Skipped
        // under `BissbilanzTests`: that target has no host app, so
        // `BissbilanzApp.init()` (and its `Tips.configure()`) never runs, and
        // `Tip.Event.donate()` fatalErrors without it — see `isRunningUnderTests`.
        if !Self.isRunningUnderTests {
            Task { await TipEvents.foodLogged.donate() }
        }
        // See `WeightRepository.createEntry` for why this has to happen here.
        if let reminderRepository {
            await ReminderScheduler.cancelToday(
                repository: reminderRepository, kind: .meal, mealType: create.mealType,
                on: DateFormatting.date(from: create.date) ?? Date()
            )
        }
        return temp
    }

    /// A missing local row means the record is gone (deleted elsewhere, or
    /// never cached) — the failure is reported without also queueing an upload
    /// for it. Enqueuing first and throwing afterwards told the caller the edit
    /// had failed while it was already on its way to the server, so the next
    /// refresh brought back the change the UI had just reported as failed.
    @discardableResult
    func updateEntry(id: String, _ update: EntryUpdate) async throws -> Entry {
        guard let row = fetchRow(id: id), let existing = row.toEntry() else {
            throw APIError.notFound
        }
        let previousDate = row.date
        var patch = (try? JSONPatch.dictionary(of: update)) ?? [:]
        if existing.foodId == nil, existing.recipeId == nil {
            patch = Self.resolvingQuickValues(patch)
        }
        let updated = (try? JSONPatch.merged(Entry.self, base: existing, patch: patch)) ?? existing
        row.update(from: updated, date: update.date ?? row.date)
        save()
        if LocalStore.isTempId(id) {
            // The row hasn't been uploaded — rewrite the queued create instead.
            coalesceQueuedCreate(tempId: id, update: update)
        } else {
            syncManager.enqueue(.updateEntry(id: id, body: update), before: PendingChangeBefore(entry: existing))
        }
        // Re-sync the affected day — both days when the entry moved dates.
        let currentDate = update.date ?? previousDate
        syncDayToHealth(currentDate)
        if previousDate != currentDate {
            syncDayToHealth(previousDate)
        }
        IntentDonations.dayChanged([currentDate, previousDate])
        return updated
    }

    /// `/api/entries` resolves a quick entry's name and macros into `foodName`,
    /// `calories`, … and the totals prefer those, so a quick value in the patch
    /// rewrites its resolved field too, a cleared macro as 0 like the server.
    nonisolated static func resolvingQuickValues(_ patch: [String: Any]) -> [String: Any] {
        let resolvedKeys = [
            "quickName": "foodName", "quickCalories": "calories", "quickProtein": "protein",
            "quickCarbs": "carbs", "quickFat": "fat", "quickFiber": "fiber",
        ]
        var resolved = patch
        for (quickKey, resolvedKey) in resolvedKeys {
            guard let value = patch[quickKey] else { continue }
            if value is NSNull, quickKey != "quickName" {
                resolved[resolvedKey] = 0
            } else {
                resolved[resolvedKey] = value
            }
        }
        return resolved
    }

    func deleteEntry(id: String) async throws {
        let row = fetchRow(id: id)
        let date = row?.date
        let plannedMealId = row?.toEntry()?.plannedMealId
        deleteRow(id: id)
        if let plannedMealId {
            PlanStore.setLogged(false, mealId: plannedMealId, in: context)
        }
        save()
        if LocalStore.isTempId(id) {
            syncManager.removeQueued(table: "entries", affectedId: id)
        } else {
            syncManager.enqueue(.deleteEntry(id: id))
        }
        if let date {
            syncDayToHealth(date)
            IntentDonations.dayChanged([date])
        }
    }

    /// Client-side copy (mirrors the Android repository): each source entry is
    /// re-created locally for the target day and queued for upload, so the
    /// copy works offline and in Local mode. Returns the number copied.
    @discardableResult
    func copyEntries(fromDate: String, toDate: String) async throws -> Int {
        let source = entries(date: fromDate)
        // Right after an upgrade the local store may not hold the source day
        // yet — in Synced mode fall back to the server-side copy (main
        // parity) and cache the results.
        if source.isEmpty, !appMode.isLocal {
            let serverCopies = try await api.copyEntries(fromDate: fromDate, toDate: toDate)
            for entry in serverCopies {
                upsert(entry, date: entry.date ?? toDate)
            }
            save()
            syncDayToHealth(toDate)
            IntentDonations.dayChanged([toDate])
            return serverCopies.count
        }
        var copied = 0
        for entry in source {
            let eatenAt = DateFormatting.eatenAt(entry.eatenAt, onDate: toDate)
            let create = EntryCreate(
                foodId: entry.foodId,
                recipeId: entry.recipeId,
                mealType: entry.mealType,
                servings: entry.servings,
                date: toDate,
                notes: entry.notes,
                quickName: entry.quickName,
                quickCalories: entry.quickCalories,
                quickProtein: entry.quickProtein,
                quickCarbs: entry.quickCarbs,
                quickFat: entry.quickFat,
                quickFiber: entry.quickFiber,
                quickNutrients: entry.quickNutrients,
                eatenAt: eatenAt
            )
            // Patch the source entry instead of rebuilding so resolved display
            // macros survive the copy.
            let tempId = LocalStore.makeTempId()
            var patch: [String: Any] = [
                "id": tempId,
                "date": toDate,
                "createdAt": DateFormatting.isoDateTimeString(from: Date()),
                "plannedMealId": NSNull(),
            ]
            if let eatenAt { patch["eatenAt"] = eatenAt }
            let copy = (try? JSONPatch.merged(Entry.self, base: entry, patch: patch)) ?? Self.makeEntry(from: create, id: tempId, food: nil, recipe: nil)
            upsert(copy, date: toDate)
            syncManager.enqueue(.createEntry(body: create, localId: copy.id))
            copied += 1
        }
        // One transaction for the whole day, not one per entry.
        if copied > 0 {
            save()
            syncDayToHealth(toDate)
            IntentDonations.dayChanged([toDate])
        }
        return copied
    }

    /// Rewrites the still-queued create for a temp-id entry so the eventual
    /// upload carries the edited values. If the create has already drained
    /// (no queued op found), the edit stays local-only — the temp id is
    /// unknown server-side.
    private func coalesceQueuedCreate(tempId: String, update: EntryUpdate) {
        for row in syncManager.queuedOperations(table: "entries", affectedId: tempId) {
            guard let operation = row.operation(),
                  case let .createEntry(body, localId) = operation
            else { continue }
            let patch = (try? JSONPatch.dictionary(of: update)) ?? [:]
            let merged = (try? JSONPatch.merged(EntryCreate.self, base: body, patch: patch)) ?? body
            syncManager.replace(row, with: .createEntry(body: merged, localId: localId))
        }
    }

    // MARK: - Apple Health write-back

    /// Health and Spotlight for days whose entries changed outside this repository: a food
    /// edit rewrote the entries that log it (`FoodRepository.onEntriesRewritten`).
    func entriesChanged(_ days: Set<String>) {
        for day in days {
            syncDayToHealth(day)
        }
        IntentDonations.dayChanged(days)
    }

    /// Rewrites the day's nutrition totals and its water in Apple Health after
    /// a mutation. Fire-and-forget like the weight and sleep write-backs —
    /// Health errors never surface as logging failures.
    func syncDayToHealth(_ date: String, knownFood: Food? = nil) {
        let healthKit = HealthKitService.shared
        let nutrients = HealthNutrient.all.filter(\.isEnabled)
        guard healthKit.isAvailable, !nutrients.isEmpty || HealthKitService.isWaterWriteEnabled else { return }
        let dayEntries = entries(date: date)
        let recipes = Set(dayEntries.compactMap(\.recipeId)).compactMap { LocalRemap.recipeRow(id: $0, in: context)?.toRecipe() }
        var sources = healthSources(foodIds: dayEntries.compactMap(\.foodId), recipes: recipes)
        if let knownFood {
            sources.add(knownFood)
        }
        if HealthNutrition.needsIngredients(nutrients) {
            loadIngredients(of: recipes, thenSync: date)
        }
        healthKit.syncNutrition(
            date: date,
            entries: dayEntries,
            sources: sources,
            waterMl: dayProperties(date: date)?.waterMl
        )
    }

    func healthSources(foodIds: [String], recipes: [Recipe]) -> HealthNutrition.Sources {
        var sources = HealthNutrition.Sources()
        recipes.forEach { sources.add($0) }
        var missing: Set<String> = []
        for id in Set(foodIds + recipes.flatMap { ($0.ingredients ?? []).map(\.foodId) }) {
            if let food = fetchFoodRow(id: id)?.toFood() {
                sources.add(food)
            } else {
                missing.insert(id)
            }
        }
        if !missing.isEmpty {
            let supplements = ((try? context.fetch(FetchDescriptor<LocalSupplement>())) ?? []).compactMap { $0.toSupplement() }
            for ingredient in supplements.flatMap(\.ingredients) where missing.contains(ingredient.foodId) {
                sources.add(ingredient.food)
            }
        }
        return sources
    }

    /// The recipe list comes without ingredients, so those of a recipe never
    /// opened here are asked for and the day is written again once they came.
    private func loadIngredients(of recipes: [Recipe], thenSync date: String) {
        let incomplete = recipes.filter { $0.ingredients == nil }
        guard let loadRecipe, !incomplete.isEmpty else { return }
        Task {
            var loaded = false
            for recipe in incomplete {
                let isHere = await loadRecipe(recipe.id)
                loaded = loaded || isHere
            }
            if loaded {
                syncDayToHealth(date)
            }
        }
    }

    private func resolvedFood(_ food: Food) -> Food {
        let id = TempIdMap.resolved(food.id)
        guard id != food.id else { return food }
        return fetchFoodRow(id: id)?.toFood() ?? food
    }

    private func resolvedRecipe(_ recipe: Recipe) -> Recipe {
        let id = TempIdMap.resolved(recipe.id)
        guard id != recipe.id else { return recipe }
        return LocalRemap.recipeRow(id: id, in: context)?.toRecipe() ?? recipe
    }

    private func fetchFoodRow(id: String) -> LocalFood? {
        var descriptor = FetchDescriptor<LocalFood>(predicate: #Predicate { $0.id == id })
        descriptor.fetchLimit = 1
        return (try? context.fetch(descriptor))?.first
    }

    // MARK: - Day properties

    func isFastingDay(date: String) -> Bool {
        fetchDayPropertiesRow(date: date)?.isFastingDay ?? false
    }

    /// The fasting-day flags for a whole span in one fetch. The Siri day
    /// summaries walk up to a year at a time and would otherwise need one
    /// `isFastingDay` fetch per day — the same reason `entriesByDate` exists.
    func fastingDays(from startDate: String, to endDate: String) -> Set<String> {
        let descriptor = FetchDescriptor<LocalDayProperties>(
            predicate: #Predicate { $0.date >= startDate && $0.date <= endDate && $0.isFastingDay == true }
        )
        return Set(((try? context.fetch(descriptor)) ?? []).map(\.date))
    }

    /// The activity calories stored for each day of a span, in one fetch, for
    /// the per-day activity-adjusted goals of the Siri summaries and calendars.
    /// Days without activity are left out.
    func activityCaloriesByDate(from startDate: String, to endDate: String) -> [String: Int] {
        var result: [String: Int] = [:]
        for row in fetchDayPropertiesRows(from: startDate, to: endDate) {
            if let calories = row.toDayProperties()?.activityCalories {
                result[row.date] = calories
            }
        }
        return result
    }

    /// The full stored row for a date (water/activity/notes/fasting), or nil
    /// when nothing has been recorded for that day yet.
    func dayProperties(date: String) -> DayProperties? {
        fetchDayPropertiesRow(date: date)?.toDayProperties()
    }

    func refreshDayProperties(date: String) async throws {
        guard !appMode.isLocal else { return }
        if let properties = try await api.getDayProperties(date: date) {
            upsertDayProperties(properties)
        } else if let row = fetchDayPropertiesRow(date: date) {
            context.delete(row)
        }
        save()
        syncWaterToHealth([date])
        IntentDonations.dayChanged([date])
    }

    private func syncWaterToHealth(_ dates: Set<String>) {
        guard HealthKitService.isWaterWriteEnabled else { return }
        for date in dates {
            syncDayToHealth(date)
        }
    }

    /// The stored rows of a span by date, days without one left out.
    func dayProperties(from startDate: String, to endDate: String) -> [String: DayProperties] {
        var result: [String: DayProperties] = [:]
        for row in fetchDayPropertiesRows(from: startDate, to: endDate) {
            result[row.date] = row.toDayProperties()
        }
        return result
    }

    /// `refreshDayProperties(date:)` for a span, in one request. A day whose
    /// own change still waits to upload keeps its local row.
    func refreshDayProperties(from startDate: String, to endDate: String) async throws {
        guard !appMode.isLocal else { return }
        let fetched = try await api.getDayPropertiesRange(startDate: startDate, endDate: endDate)
        let pendingDays = syncManager.pendingAffectedIds(table: "day_properties")
        let serverDays = Set(fetched.map(\.date))
        let stored = dayProperties(from: startDate, to: endDate)
        var changedDays = Set<String>()
        for row in fetchDayPropertiesRows(from: startDate, to: endDate)
            where !serverDays.contains(row.date) && !pendingDays.contains(row.date)
        {
            changedDays.insert(row.date)
            context.delete(row)
        }
        for properties in fetched where !pendingDays.contains(properties.date) && stored[properties.date] != properties {
            changedDays.insert(properties.date)
            upsertDayProperties(properties)
        }
        guard !changedDays.isEmpty else { return }
        save()
        syncWaterToHealth(changedDays.filter { stored[$0]?.waterMl != dayProperties(date: $0)?.waterMl })
        IntentDonations.dayChanged(changedDays)
    }

    /// Applies a partial patch to a day's properties: an omitted field keeps
    /// its current value, an explicit null clears it (see `DayPropertiesPatch`).
    /// The merge onto the current local value happens the same way
    /// `PreferencesRepository.update` merges a `PreferencesUpdate`.
    func setDayProperties(date: String, patch: DayPropertiesPatch) async throws {
        let current = fetchDayPropertiesRow(date: date)?.toDayProperties()
            ?? DayProperties(date: date, isFastingDay: false)
        let dict = (try? JSONPatch.dictionary(of: patch)) ?? [:]
        let merged = (try? JSONPatch.merged(DayProperties.self, base: current, patch: dict)) ?? current
        upsertDayProperties(merged)
        save()
        if merged.waterMl != current.waterMl {
            syncWaterToHealth([date])
        }
        syncManager.enqueue(.setDayProperties(date: date, patch: patch))
        IntentDonations.dayChanged([date])
    }

    /// Convenience for the fasting-day toggle and the fasting timer's
    /// end-of-fast mark, which only ever touch that one field and must not
    /// disturb any notes/water/activity already stored for the day.
    func setFastingDay(date: String, isFastingDay: Bool) async throws {
        try await setDayProperties(date: date, patch: DayPropertiesPatch(isFastingDay: isFastingDay))
    }

    func deleteDayProperties(date: String) async throws {
        if let row = fetchDayPropertiesRow(date: date) {
            context.delete(row)
            save()
            syncWaterToHealth([date])
        }
        syncManager.enqueue(.deleteDayProperties(date: date))
        IntentDonations.dayChanged([date])
    }

    // MARK: - Conversion helpers

    static func makeEntry(from create: EntryCreate, id: String, food: Food?, recipe: Recipe?) -> Entry {
        EntryFactory.makeEntry(from: create, id: id, food: food, recipe: recipe)
    }

    /// Server rows win where present; resolved display fields missing from raw
    /// POST/PATCH responses fall back to the optimistic local entry.
    static func merge(server: Entry, local: Entry) -> Entry {
        Entry(
            id: server.id,
            mealType: server.mealType,
            servings: server.servings,
            notes: server.notes ?? local.notes,
            foodId: server.foodId ?? local.foodId,
            recipeId: server.recipeId ?? local.recipeId,
            supplementId: server.supplementId ?? local.supplementId,
            plannedMealId: server.plannedMealId ?? local.plannedMealId,
            quickName: server.quickName ?? local.quickName,
            quickCalories: server.quickCalories ?? local.quickCalories,
            quickProtein: server.quickProtein ?? local.quickProtein,
            quickCarbs: server.quickCarbs ?? local.quickCarbs,
            quickFat: server.quickFat ?? local.quickFat,
            quickFiber: server.quickFiber ?? local.quickFiber,
            quickNutrients: server.quickNutrients ?? local.quickNutrients,
            foodName: server.foodName ?? local.foodName,
            calories: server.calories ?? local.calories,
            protein: server.protein ?? local.protein,
            carbs: server.carbs ?? local.carbs,
            fat: server.fat ?? local.fat,
            fiber: server.fiber ?? local.fiber,
            imageUrl: server.imageUrl ?? local.imageUrl,
            servingSize: server.servingSize ?? local.servingSize,
            servingUnit: server.servingUnit ?? local.servingUnit,
            date: server.date ?? local.date,
            eatenAt: server.eatenAt ?? local.eatenAt,
            createdAt: server.createdAt ?? local.createdAt,
            updatedAt: server.updatedAt ?? local.updatedAt
        )
    }

    // MARK: - Store helpers

    private func fetchRow(id: String) -> LocalEntry? {
        var descriptor = FetchDescriptor<LocalEntry>(predicate: #Predicate { $0.id == id })
        descriptor.fetchLimit = 1
        return (try? context.fetch(descriptor))?.first
    }

    private func upsert(_ entry: Entry, date: String) {
        if let row = fetchRow(id: entry.id) {
            row.update(from: entry, date: date)
        } else {
            context.insert(LocalEntry(entry: entry, date: date))
        }
    }

    private func deleteRow(id: String) {
        if let row = fetchRow(id: id) {
            context.delete(row)
        }
    }

    private func fetchDayPropertiesRow(date: String) -> LocalDayProperties? {
        var descriptor = FetchDescriptor<LocalDayProperties>(predicate: #Predicate { $0.date == date })
        descriptor.fetchLimit = 1
        return (try? context.fetch(descriptor))?.first
    }

    private func fetchDayPropertiesRows(from startDate: String, to endDate: String) -> [LocalDayProperties] {
        let descriptor = FetchDescriptor<LocalDayProperties>(
            predicate: #Predicate { $0.date >= startDate && $0.date <= endDate }
        )
        return (try? context.fetch(descriptor)) ?? []
    }

    private func upsertDayProperties(_ properties: DayProperties) {
        if let row = fetchDayPropertiesRow(date: properties.date) {
            row.update(from: properties)
        } else {
            context.insert(LocalDayProperties(properties: properties))
        }
    }

    private func save() {
        context.saveReportingFailure("EntryRepository.save")
        WidgetSnapshotWriter.scheduleUpdate(context: context)
    }
}
