@testable import Bissbilanz
import Foundation
import SwiftData
import Testing

private final class PlanFixtureToken {}

@Suite("Meal plan rules")
struct MealPlanRulesTests {
    private static func fixture(_ name: String) throws -> [String: Any] {
        let url = try #require(Bundle(for: PlanFixtureToken.self).url(forResource: name, withExtension: "json"))
        return try #require(try JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any])
    }

    private static func cases(_ file: [String: Any], _ key: String) throws -> [[String: Any]] {
        let cases = try #require(file[key] as? [[String: Any]])
        #expect(!cases.isEmpty)
        return cases
    }

    /// The fixtures leave out what the rules do not read; `PlannedMeal` needs it.
    private static func meals(_ value: Any?) throws -> [PlannedMeal] {
        let raw = try #require(value as? [[String: Any]])
        return try SharedFixtures.decode(
            [PlannedMeal].self,
            from: raw.map { $0.merging(["name": "", "logged": false]) { given, _ in given } }
        )
    }

    private static func json(_ value: some Encodable) throws -> Any {
        try JSONSerialization.jsonObject(with: JSONEncoder().encode(value), options: [.fragmentsAllowed])
    }

    private static func differences(_ actual: some Encodable, _ expected: Any?, _ label: String) throws -> [String] {
        try SharedFixtures.diff(json(actual), expected ?? NSNull(), tolerance: 1e-9, path: label)
    }

    private static func text(_ value: [String: Any], _ key: String) throws -> String {
        try #require(value[key] as? String)
    }

    @Test("Weeks, leftovers, copies, open meals and entries follow the shared fixture")
    func mealPlanFixture() throws {
        let file = try Self.fixture("meal-plan")
        var failures: [String] = []
        for item in try Self.cases(file, "calendar") {
            let week = try MealPlanRules.planWeek(meals: [], date: Self.text(item, "date"))
            #expect(week.start == item["weekStart"] as? String)
            #expect(week.isoWeek == item["isoWeek"] as? Int)
        }
        for item in try Self.cases(file, "weeks") {
            let week = try MealPlanRules.planWeek(meals: Self.meals(item["meals"]), date: Self.text(item, "date"))
            failures += try Self.differences(week, item["expected"], "weeks")
        }
        for item in try Self.cases(file, "leftovers") {
            let meals = try Self.meals(item["meals"])
            let leftovers = try MealPlanRules.openLeftovers(meals: meals, date: Self.text(item, "date"))
            failures += try Self.differences(leftovers, item["expected"], "leftovers")
            for leftover in leftovers {
                let rest = try MealPlanRules.leftoverRest(meals: meals, mealId: leftover.mealId)
                #expect(rest == leftover.servings)
            }
        }
        for item in try Self.cases(file, "copies") {
            let drafts = try MealPlanRules.copyWeek(
                meals: Self.meals(item["meals"]),
                from: Self.text(item, "from"),
                to: Self.text(item, "to"),
                ids: #require(item["ids"] as? [String])
            )
            failures += try Self.differences(drafts, item["expected"], "copies")
        }
        for item in try Self.cases(file, "open") {
            let open = try MealPlanRules.openPlannedMeals(
                meals: Self.meals(item["meals"]),
                date: Self.text(item, "date"),
                loggedMealIds: #require(item["loggedMealIds"] as? [String])
            )
            failures += try Self.differences(open, item["expected"], "open")
        }
        for item in try Self.cases(file, "entries") {
            let meal = try #require(Self.meals([#require(item["meal"])]).first)
            let draft = try MealPlanRules.plannedEntry(meal)
            failures += try Self.differences(draft, item["expected"], "entries")
            if let draft {
                #expect(draft.entryCreate().plannedMealId == meal.id)
            }
        }
        #expect(failures.isEmpty, "\(failures.joined(separator: "\n"))")
    }

    private static func planInput(_ value: Any?) throws -> ShoppingPlanInput {
        var input = try #require(value as? [String: Any])
        let raw = try #require(input["meals"] as? [[String: Any]])
        input["meals"] = raw.map { $0.merging(["name": "", "logged": false]) { given, _ in given } }
        return try SharedFixtures.decode(ShoppingPlanInput.self, from: input)
    }

    @Test("Cooking, needs, rebuilds, groups, amounts and typed items follow the shared fixture")
    func shoppingFixture() throws {
        let file = try Self.fixture("shopping-list")
        var failures: [String] = []
        for item in try Self.cases(file, "cooking") {
            let input = try #require(item["input"] as? [String: Any])
            let rows = try MealPlanRules.cookingRows(
                from: Self.text(input, "from"), to: Self.text(input, "to"), meals: Self.meals(input["meals"])
            )
            failures += try Self.differences(rows, item["expected"], "cooking")
        }
        for item in try Self.cases(file, "needs") {
            let needs = try MealPlanRules.shoppingNeeds(Self.planInput(item["input"]))
            failures += try Self.differences(needs, item["expected"], "needs")
        }
        for item in try Self.cases(file, "rebuilds") {
            let input = try #require(item["input"] as? [String: Any])
            let changes = try MealPlanRules.rebuildShoppingList(
                Self.planInput(input),
                today: Self.text(input, "today"),
                items: SharedFixtures.decode([ShoppingItem].self, from: #require(input["items"])),
                ids: #require(input["ids"] as? [String])
            )
            failures += try Self.differences(changes, item["expected"], "rebuilds")
        }
        for item in try Self.cases(file, "groups") {
            let items = try SharedFixtures.decode([ShoppingItem].self, from: #require(item["items"]))
            let sections = try MealPlanRules.groupShoppingItems(items)
            let expected = try #require(item["expected"] as? [[String: Any]])
            #expect(sections.map(\.category) == expected.map { $0["category"] as? String ?? "" })
            #expect(sections.map { $0.items.map(\.id) } == expected.map { $0["ids"] as? [String] ?? [] })
        }
        for item in try Self.cases(file, "amounts") {
            let parts = try MealPlanRules.shoppingAmount(
                amount: SharedFixtures.number(item["amount"]),
                unit: item["unit"] as? String,
                count: SharedFixtures.number(item["count"])
            )
            failures += try Self.differences(parts, item["expected"], "amounts")
        }
        for item in try Self.cases(file, "parse") {
            let text = try Self.text(item, "text")
            let typed = try MealPlanRules.ownShoppingItem(text: text, id: "x", prefs: [])
            failures += try Self.differences(typed, item["expected"], "parse \(text)")
        }
        #expect(failures.isEmpty, "\(failures.joined(separator: "\n"))")
    }
}

@Suite("Meal plan and shopping list storage")
@MainActor
struct MealPlanRepositoryTests {
    private static let monday = "2026-12-28"
    private static let sunday = "2027-01-03"

    private static func quickMeal(date: String = monday, name: String = "Resten") -> PlannedMealUpsert {
        PlannedMealUpsert(date: date, mealType: "Dinner", source: .quick(name: name, calories: 500))
    }

    private static func queued(_ harness: RepositoryHarness) -> [String] {
        harness.syncManager.queuedRows().map(\.type)
    }

    private static func item(_ id: String, name: String = "Milch", checked: Bool = false) -> ShoppingItem {
        ShoppingItem(
            id: id, name: name, key: name.lowercased(), category: "chilled", fromPlan: false, uses: [],
            checked: checked
        )
    }

    @Test("A planned meal is written locally and queued, and deleting it frees its leftovers")
    func addUpdateDelete() throws {
        let harness = try RepositoryHarness()
        harness.syncManager.autoDrain = false
        let repo = harness.mealPlanRepository
        let cook = repo.add(Self.quickMeal())
        let rest = repo.add(PlannedMealUpsert(
            date: "2026-12-29", mealType: "Lunch", source: .quick(name: "Rest", calories: nil),
            leftoverOfId: cook.id
        ))
        #expect(cook.name == "Resten")
        #expect(cook.calories == 500)
        #expect(cook.id == cook.id.lowercased())

        try repo.update(id: cook.id, PlannedMealUpdate(people: 3))
        #expect(repo.meal(id: cook.id)?.people == 3)

        try repo.update(id: cook.id, .swap(to: .quick(name: "Suppe", calories: 200)))
        #expect(repo.meal(id: cook.id)?.name == "Suppe")
        #expect(repo.meal(id: cook.id)?.calories == 200)

        let removed = try #require(repo.delete(id: cook.id))
        #expect(removed.leftoverIds == [rest.id])
        #expect(repo.meal(id: rest.id)?.leftoverOfId == nil)

        repo.restore(removed)
        #expect(repo.meal(id: rest.id)?.leftoverOfId == cook.id)
        #expect(Self.queued(harness).first == "create_planned_meal")
        #expect(Self.queued(harness).contains("delete_planned_meal"))
    }

    @Test("Copying a week fills only empty slots and keeps leftovers linked")
    func copyWeek() throws {
        let harness = try RepositoryHarness()
        harness.syncManager.autoDrain = false
        let repo = harness.mealPlanRepository
        let cook = repo.add(Self.quickMeal(date: "2026-12-21"))
        repo.add(PlannedMealUpsert(
            date: "2026-12-22", mealType: "Lunch", source: .quick(name: "Rest", calories: 300),
            leftoverOfId: cook.id
        ))
        #expect(try repo.copyWeek(from: "2026-12-21", to: Self.monday) == 2)
        let copies = repo.meals(from: Self.monday, to: Self.sunday)
        #expect(copies.map(\.date) == ["2026-12-28", "2026-12-29"])
        #expect(copies.last?.leftoverOfId == copies.first?.id)
        #expect(try repo.copyWeek(from: "2026-12-21", to: Self.monday) == 0)
    }

    @Test("Logging a planned meal marks it, and deleting the entry opens it again")
    func loggedFollowsEntries() async throws {
        let harness = try RepositoryHarness()
        harness.syncManager.autoDrain = false
        let repo = harness.mealPlanRepository
        let meal = repo.add(Self.quickMeal())
        let draft = try #require(try MealPlanRules.plannedEntry(meal))
        let entries = harness.entryRepository
        let entry = try await entries.createEntry(draft.entryCreate())
        #expect(repo.meal(id: meal.id)?.logged == true)
        try await entries.deleteEntry(id: entry.id)
        #expect(repo.meal(id: meal.id)?.logged == false)
    }

    @Test("A refresh replaces the range but keeps meals the server does not have yet")
    func refreshKeepsPending() async throws {
        let harness = try RepositoryHarness()
        harness.syncManager.autoDrain = false
        let repo = harness.mealPlanRepository
        let pending = repo.add(Self.quickMeal())
        var stale = pending
        stale.id = "b1a00000-0000-4000-8000-000000000001"
        PlanStore.put(stale, in: harness.context)
        harness.stub("GET", "/api/meal-plan", json: #"{"meals": []}"#)
        try await repo.refresh(from: Self.monday, to: Self.sunday)
        #expect(repo.meals(from: Self.monday, to: Self.sunday).map(\.id) == [pending.id])
    }

    @Test("Queued meals drain to the meal plan routes")
    func drain() async throws {
        let harness = try RepositoryHarness()
        harness.syncManager.autoDrain = false
        let repo = harness.mealPlanRepository
        let meal = repo.add(Self.quickMeal())
        let response = try String(
            decoding: JSONEncoder().encode(PlannedMealResponse(meal: meal)), as: UTF8.self
        )
        harness.stub("POST", "/api/meal-plan", status: 201, json: response)
        harness.stub("DELETE", "/api/meal-plan/\(meal.id)", status: 404)
        repo.delete(id: meal.id)
        var synced: Set<String> = []
        harness.syncManager.onMealPlanSynced = { synced = $0 }
        await harness.syncManager.drainPendingQueue()
        #expect(harness.syncManager.queuedRows().isEmpty)
        #expect(harness.recordedBodies("POST", "/api/meal-plan").count == 1)
        #expect(synced == [Self.monday])
    }

    @Test("Remapping a temp food id reaches the planned meals and the queue")
    func remap() throws {
        let body = PlannedMealUpsert(date: Self.monday, mealType: "Lunch", source: .food("temp_plan_a"))
        let remapped = SyncOperation.createPlannedMeal(body: body).remappingReferences(from: "temp_plan_a", to: "f1")
        guard case let .createPlannedMeal(patched)? = remapped else {
            Issue.record("expected a create")
            return
        }
        #expect(patched.foodId == "f1")

        let harness = try RepositoryHarness()
        harness.syncManager.autoDrain = false
        let meal = harness.mealPlanRepository.add(body)
        LocalRemap.remapFoodReferences(from: "temp_plan_a", to: "f1", in: harness.context)
        #expect(harness.mealPlanRepository.meal(id: meal.id)?.foodId == "f1")
    }

    @Test("Shopping writes are local first and queued")
    func shoppingWrites() throws {
        let harness = try RepositoryHarness()
        harness.syncManager.autoDrain = false
        let repo = harness.shoppingRepository
        repo.add(Self.item("s1"))
        repo.add(Self.item("s2", name: "Brot"))
        repo.setChecked(true, id: "s1")
        #expect(repo.items().map(\.name) == ["Brot", "Milch"])
        repo.removeDone()
        #expect(repo.items().map(\.id) == ["s2"])
        repo.setPref(ShoppingPrefSet(key: "name:brot", category: .some("bakery")))
        repo.setPref(ShoppingPrefSet(key: "name:brot", pantry: .some(true)))
        #expect(repo.prefs() == [ShoppingPref(key: "name:brot", category: "bakery", pantry: true)])
        repo.apply(ShoppingListChanges(create: [Self.item("s3", name: "Reis")], update: [], remove: ["s2"], open: 1))
        #expect(repo.items().map(\.id) == ["s3"])
        repo.clear()
        #expect(repo.items().isEmpty)
        #expect(Self.queued(harness).filter { $0 == "upsert_shopping_item" }.count == 3)
        #expect(Self.queued(harness).filter { $0 == "delete_shopping_item" }.count == 3)
        #expect(Self.queued(harness).filter { $0 == "set_shopping_pref" }.count == 2)
    }

    @Test("Signing in uploads the plan and the list, cooks before their leftovers")
    func migration() async throws {
        let harness = try RepositoryHarness(mode: .local)
        let repo = harness.mealPlanRepository
        let cook = repo.add(Self.quickMeal())
        repo.add(PlannedMealUpsert(
            date: "2026-12-29", mealType: "Lunch", source: .quick(name: "Rest", calories: 300),
            leftoverOfId: cook.id
        ))
        #expect(harness.syncManager.queuedRows().isEmpty)
        #expect(harness.migrator.plan().planDocuments == 2)

        let orphan = PlannedMealUpsert(date: Self.monday, mealType: "Lunch", source: .food("temp_gone"))
        var meal = repo.add(orphan)
        meal.name = "Brot"
        let body = try #require(LocalDataMigrator.plannedMealUpsert(from: meal))
        #expect(body.foodId == nil)
        #expect(body.quickName == "Brot")
    }
}
