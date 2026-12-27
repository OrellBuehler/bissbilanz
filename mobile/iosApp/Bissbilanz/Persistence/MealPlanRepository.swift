import Foundation
import Observation
import SwiftData

/// What a planned meal is made of; exactly one of the three.
enum PlannedMealSource: Equatable {
    case food(String)
    case recipe(String)
    case quick(
        name: String, calories: Double?, protein: Double? = nil, carbs: Double? = nil, fat: Double? = nil,
        fiber: Double? = nil
    )
}

extension PlannedMealUpsert {
    init(
        date: String,
        mealType: String,
        source: PlannedMealSource,
        servings: Double = 1,
        people: Int = 1,
        leftoverOfId: String? = nil
    ) {
        self.init(
            id: UUID().uuidString.lowercased(), date: date, mealType: mealType, servings: servings,
            people: people, leftoverOfId: leftoverOfId
        )
        switch source {
        case let .food(id):
            foodId = id
        case let .recipe(id):
            recipeId = id
        case let .quick(name, calories, protein, carbs, fat, fiber):
            quickName = name
            quickCalories = calories
            quickProtein = protein
            quickCarbs = carbs
            quickFat = fat
            quickFiber = fiber
        }
    }

    init(meal: PlannedMeal) {
        self.init(
            id: meal.id, date: meal.date, mealType: meal.mealType, foodId: meal.foodId, recipeId: meal.recipeId,
            servings: meal.servings, people: meal.people, cookedServings: meal.cookedServings,
            leftoverOfId: meal.leftoverOfId, quickName: meal.quickName, quickCalories: meal.quickCalories,
            quickProtein: meal.quickProtein, quickCarbs: meal.quickCarbs, quickFat: meal.quickFat,
            quickFiber: meal.quickFiber
        )
    }
}

extension PlannedMealUpdate {
    /// Another dish for the same slot: every other source field is cleared, and what
    /// was cooked or left over belonged to the old dish.
    static func swap(to source: PlannedMealSource) -> PlannedMealUpdate {
        let upsert = PlannedMealUpsert(date: "", mealType: "", source: source)
        return PlannedMealUpdate(
            foodId: .some(upsert.foodId), recipeId: .some(upsert.recipeId), cookedServings: .some(nil),
            leftoverOfId: .some(nil), quickName: .some(upsert.quickName),
            quickCalories: .some(upsert.quickCalories), quickProtein: .some(upsert.quickProtein),
            quickCarbs: .some(upsert.quickCarbs), quickFat: .some(upsert.quickFat),
            quickFiber: .some(upsert.quickFiber)
        )
    }
}

/// Local-first repository for the meal plan. Every write lands in SwiftData and
/// is queued; in Local mode the store is all there is.
@MainActor
@Observable
final class MealPlanRepository {
    private let context: ModelContext
    private let api: BissbilanzAPI
    private let appMode: AppModeManager
    private let syncManager: SyncManager

    /// Bumped on every change. The reads touch it, so a view that reads the plan
    /// in its body is drawn again after a write.
    private(set) var revision = 0

    init(context: ModelContext, api: BissbilanzAPI, appMode: AppModeManager, syncManager: SyncManager) {
        self.context = context
        self.api = api
        self.appMode = appMode
        self.syncManager = syncManager
    }

    // MARK: - Reads (local)

    func meals(from: String, to: String) -> [PlannedMeal] {
        _ = revision
        let meals = PlanStore.meals(from: from, to: to, in: context)
        guard !meals.isEmpty else { return [] }
        let logged = loggedMealIds(from: from, to: to)
        return meals.map { meal in
            var meal = meal
            meal.logged = meal.logged || logged.contains(meal.id)
            return meal
        }
    }

    func meal(id: String) -> PlannedMeal? {
        _ = revision
        guard let meal = PlanStore.meal(id: id, in: context) else { return nil }
        return meals(from: meal.date, to: meal.date).first { $0.id == id }
    }

    /// The meals of the week `date` is in and of the weeks around it: leftovers and
    /// copying reach across the week.
    func mealsAround(_ date: String) -> [PlannedMeal] {
        let range = Self.weeksAround(date)
        return meals(from: range.from, to: range.to)
    }

    nonisolated static func weeksAround(_ date: String) -> (from: String, to: String) {
        let monday = weekStart(date)
        return (shifted(monday, by: -7), shifted(monday, by: 13))
    }

    nonisolated static func weekStart(_ date: String) -> String {
        guard let day = DateFormatting.date(from: date) else { return date }
        let weekday = Calendar(identifier: .gregorian).component(.weekday, from: day)
        return shifted(date, by: -((weekday + 5) % 7))
    }

    nonisolated static func shifted(_ date: String, by days: Int) -> String {
        DateFormatting.date(from: date)?.adding(days: days).isoDateString ?? date
    }

    private func loggedMealIds(from: String, to: String) -> Set<String> {
        let descriptor = FetchDescriptor<LocalEntry>(predicate: #Predicate { $0.date >= from && $0.date <= to })
        let rows = (try? context.fetch(descriptor)) ?? []
        return Set(rows.compactMap { $0.toEntry()?.plannedMealId })
    }

    // MARK: - Refresh (API → store)

    /// Replaces the cached meals of the range, except those with a change the
    /// server does not have yet.
    func refresh(from: String, to: String) async throws {
        guard !appMode.isLocal else { return }
        let fetched = try await api.getMealPlan(from: from, to: to)
        let unsynced = syncManager.unsyncedIds(table: "meal_plan")
        let fetchedIds = Set(fetched.map(\.id))
        for meal in PlanStore.meals(from: from, to: to, in: context)
            where !fetchedIds.contains(meal.id) && !unsynced.contains(meal.id)
        {
            PlanStore.delete(.meal, key: meal.id, in: context)
        }
        for meal in fetched where !unsynced.contains(meal.id) {
            PlanStore.put(meal, in: context)
        }
        save()
    }

    // MARK: - Writes (local first + queued upload)

    @discardableResult
    func add(_ upsert: PlannedMealUpsert) -> PlannedMeal {
        var body = upsert
        if let foodId = body.foodId { body.foodId = TempIdMap.resolved(foodId) }
        if let recipeId = body.recipeId { body.recipeId = TempIdMap.resolved(recipeId) }
        body.mealType = userMealType(body.mealType)
        body.leftoverOfId = body.leftoverOfId.map(cookId)
        let meal = PlanStore.describing(Self.makeMeal(body), in: context)
        PlanStore.put(meal, in: context)
        save()
        syncManager.enqueue(.createPlannedMeal(body: body))
        return meal
    }

    @discardableResult
    func update(id: String, _ update: PlannedMealUpdate) throws -> PlannedMeal {
        guard let existing = PlanStore.meal(id: id, in: context) else { throw APIError.notFound }
        var body = update
        if case let .some(.some(foodId)) = body.foodId { body.foodId = .some(TempIdMap.resolved(foodId)) }
        if case let .some(.some(recipeId)) = body.recipeId { body.recipeId = .some(TempIdMap.resolved(recipeId)) }
        if let mealType = body.mealType { body.mealType = userMealType(mealType) }
        if case let .some(.some(cook)) = body.leftoverOfId { body.leftoverOfId = .some(cookId(cook)) }
        let patch = try JSONPatch.dictionary(of: body)
        var meal = try JSONPatch.merged(PlannedMeal.self, base: existing, patch: patch)
        let sourceKeys = [
            "foodId", "recipeId", "quickName", "quickCalories", "quickProtein", "quickCarbs", "quickFat",
            "quickFiber",
        ]
        if sourceKeys.contains(where: { patch[$0] != nil }) {
            meal = PlanStore.describing(meal, in: context)
        }
        // What was cooked or left over belongs to the old dish.
        if meal.foodId != existing.foodId || meal.recipeId != existing.recipeId
            || meal.quickName != existing.quickName
        {
            if body.leftoverOfId == nil { meal.leftoverOfId = nil }
            if body.cookedServings == nil { meal.cookedServings = nil }
            unlinkLeftovers(of: id)
        }
        meal.updatedAt = DateFormatting.isoDateTimeString(from: Date())
        PlanStore.put(meal, in: context)
        save()
        syncManager.enqueue(.updatePlannedMeal(id: id, body: body))
        return meal
    }

    func delete(id: String) {
        guard PlanStore.meal(id: id, in: context) != nil else { return }
        unlinkLeftovers(of: id)
        PlanStore.delete(.meal, key: id, in: context)
        save()
        syncManager.removeParked(table: "meal_plan", affectedId: id)
        syncManager.enqueue(.deletePlannedMeal(id: id))
    }

    /// Plans `source` where `request` points to: a new meal, or another dish for the
    /// swapped one.
    func plan(
        _ source: PlannedMealSource,
        request: PlanRequest,
        mealType: String,
        date: String? = nil,
        servings: Double = 1,
        people: Int? = nil,
        leftoverOfId: String? = nil
    ) throws {
        let date = date ?? request.date
        if let id = request.swapMealId {
            var change = PlannedMealUpdate.swap(to: source)
            change.date = date
            change.mealType = mealType
            change.servings = servings
            change.people = people
            if let leftoverOfId { change.leftoverOfId = .some(leftoverOfId) }
            try update(id: id, change)
        } else {
            add(PlannedMealUpsert(
                date: date, mealType: mealType, source: source, servings: servings, people: people ?? 1,
                leftoverOfId: leftoverOfId
            ))
        }
    }

    /// Fills the empty slots of the week of `to` with the meals of the week of
    /// `from`. Returns how many were added.
    @discardableResult
    func copyWeek(from: String, to: String) throws -> Int {
        let source = Self.weekStart(from)
        let target = Self.weekStart(to)
        let sourceMeals = meals(from: source, to: Self.shifted(source, by: 6))
        let targetMeals = meals(from: target, to: Self.shifted(target, by: 6))
        let drafts = try MealPlanRules.copyWeek(
            meals: FillGapsModel.named(
                sourceMeals + targetMeals, mealTypes: WidgetSnapshotWriter.mealTypes(context: context)
            ),
            from: source,
            to: target,
            ids: sourceMeals.map { _ in UUID().uuidString.lowercased() }
        )
        // A cook goes up before its leftovers, or the server drops the link.
        for draft in drafts.sorted(by: { $0.leftoverOfId == nil && $1.leftoverOfId != nil }) {
            add(draft)
        }
        return drafts.count
    }

    // MARK: - Helpers

    /// The user's own name of a meal type, so "lunch" does not stand beside "Lunch".
    private func userMealType(_ mealType: String) -> String {
        FillGapsModel.name(mealType, among: WidgetSnapshotWriter.mealTypes(context: context))
    }

    /// The meal that cooked what `id` eats: a leftover of a leftover points there.
    private func cookId(_ id: String) -> String {
        var cook = id
        var seen: Set<String> = []
        while seen.insert(cook).inserted, let next = PlanStore.meal(id: cook, in: context)?.leftoverOfId {
            cook = next
        }
        return cook
    }

    private func unlinkLeftovers(of id: String) {
        for var other in PlanStore.meals(in: context) where other.leftoverOfId == id {
            other.leftoverOfId = nil
            PlanStore.put(other, in: context)
        }
    }

    private static func makeMeal(_ body: PlannedMealUpsert) -> PlannedMeal {
        let now = DateFormatting.isoDateTimeString(from: Date())
        return PlannedMeal(
            id: body.id, date: body.date, mealType: body.mealType, foodId: body.foodId, recipeId: body.recipeId,
            servings: body.servings, people: body.people, cookedServings: body.cookedServings,
            leftoverOfId: body.leftoverOfId, quickName: body.quickName, quickCalories: body.quickCalories,
            quickProtein: body.quickProtein, quickCarbs: body.quickCarbs, quickFat: body.quickFat,
            quickFiber: body.quickFiber, name: body.quickName ?? "", logged: false, createdAt: now,
            updatedAt: now
        )
    }

    private func save() {
        context.saveReportingFailure("MealPlanRepository.save")
        revision += 1
    }
}
