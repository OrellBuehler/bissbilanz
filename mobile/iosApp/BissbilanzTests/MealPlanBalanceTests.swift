@testable import Bissbilanz
import Foundation
import SwiftData
import Testing

@Suite("Meal plan balance and gap filling", .serialized)
@MainActor
struct MealPlanBalanceTests {
    private static var nextWeek: String {
        MealPlanRepository.shifted(MealPlanRepository.weekStart(DateFormatting.today), by: 7)
    }

    private static func food(_ id: String, kind: String = "food", rating: Int? = nil) throws -> Food {
        var dict: [String: Any] = [
            "id": id, "userId": "u1", "name": "Linsen \(id)", "kind": kind, "servingSize": 100, "servingUnit": "g",
            "calories": 300, "protein": 20, "carbs": 40, "fat": 2, "fiber": 10, "isFavorite": false,
        ]
        if let rating { dict["rating"] = rating }
        return try JSONPatch.decode(Food.self, from: dict)
    }

    private static func dal(ingredient foodId: String) throws -> Recipe {
        try JSONPatch.decode(Recipe.self, from: [
            "id": "r-dal", "userId": "u1", "name": "Dal", "totalServings": 4, "isFavorite": false, "rating": 5,
            "calories": 2000, "protein": 100,
            "ingredients": [[
                "recipeId": "r-dal", "foodId": foodId, "quantity": 400, "servingUnit": "g", "sortOrder": 0,
            ]],
        ])
    }

    private static func row(_ group: String, _ value: Double, _ verdict: String) -> PlanBalanceRow {
        PlanBalanceRow(group: group, value: value, verdict: verdict)
    }

    private static func model(_ harness: RepositoryHarness) async throws -> FillGapsModel {
        try harness.context.insert(LocalFood(food: food("f1")))
        try harness.context.insert(LocalRecipe(recipe: dal(ingredient: "f1")))
        try harness.context.save()
        let model = FillGapsModel(weekStart: nextWeek, defaults: harness.defaults)
        await model.load(
            context: harness.context, repository: harness.mealPlanRepository, foods: harness.foodRepository,
            recipes: harness.recipeRepository, calorieGoal: nil
        )
        return model
    }

    @Test("Rows read as portions, times or days, with a verdict in words")
    func wording() {
        L10n.currentLocale = .en
        #expect(BalanceText.value(Self.row("produce", 2, "below"), days: 6) == "2")
        #expect(BalanceText.value(Self.row("legumes", 2, "met"), days: 6) == "2\u{00D7}")
        #expect(BalanceText.value(Self.row("nuts", 1, "below"), days: 6) == "1 of 6 days")
        #expect(BalanceText.verdict(Self.row("legumes", 2, "met")) == "met")
        #expect(BalanceText.verdict(Self.row("meat", 1, "met")) == "within the limit")
        #expect(BalanceText.verdict(Self.row("fish", 0, "below")) == "too little")
        #expect(BalanceText.verdict(Self.row("sweets", 3, "above")) == "too much")
        #expect(L10n.fillReason("leftover", leftoverDay: "Thu") == "leftover from Thu")
        #expect(L10n.fillReason("something new", leftoverDay: nil) == nil)
        #expect(L10n.balanceUncounted(1) == "1 entry without a food is left out.")
    }

    @Test("Only rows whose value or verdict changed are listed")
    func changes() {
        let before = PlanBalanceResult(
            days: 3, uncounted: 0,
            groups: [Self.row("legumes", 0, "below"), Self.row("fish", 1, "met")], met: 1
        )
        let after = PlanBalanceResult(
            days: 4, uncounted: 0,
            groups: [Self.row("legumes", 1, "met"), Self.row("fish", 1, "met")], met: 2
        )
        #expect(BalanceText.changes(from: before, to: after).map(\.group) == ["legumes"])
    }

    @Test("A week of estimates has nothing to count")
    func balanceOfEstimates() throws {
        let meal = PlannedMeal(
            id: "m1", date: "2026-12-28", mealType: "Dinner", servings: 1, people: 1, quickName: "Resten",
            name: "Resten", logged: false
        )
        let balance = try MealPlanRules.planBalance(meals: [meal], date: "2026-12-28", foods: [], recipes: [])
        #expect(balance.groups.isEmpty)
        #expect(balance.uncounted == 1)
    }

    @Test("The reader leaves out supplements")
    func reader() async throws {
        let harness = try RepositoryHarness(mode: .local)
        try harness.context.insert(LocalFood(food: Self.food("f1", rating: 4)))
        try harness.context.insert(LocalFood(food: Self.food("s1", kind: "supplement")))
        var supplement = try harness.entry(id: "e1", date: "2026-12-20", foodId: "s1")
        supplement.supplementId = "s"
        harness.context.insert(LocalEntry(entry: supplement, date: "2026-12-20"))
        try harness.context.insert(LocalEntry(
            entry: harness.entry(id: "e2", date: "2026-12-20", foodId: "f1"), date: "2026-12-20"
        ))
        try harness.context.save()

        let data = await FillReader.read(container: harness.container, from: "2026-12-01", to: "2026-12-27")

        #expect(data.items.map(\.key) == ["food:f1"])
        #expect(data.history.map(\.key) == ["food:f1"])
        #expect(data.history.first?.calories == 100)
    }

    @Test("Accepting the suggestion plans the cook before its leftovers")
    func accept() async throws {
        let harness = try RepositoryHarness(mode: .local)
        let model = try await Self.model(harness)
        #expect(model.picks.count == 2)
        let cook = try #require(model.picks.first)
        let rest = try #require(model.picks.last)
        #expect(cook.cookedServings == 2)
        #expect(rest.leftoverOfId == cook.id)
        #expect(model.summary?.calories == 500)
        let repository = harness.mealPlanRepository
        let sunday = MealPlanRepository.shifted(Self.nextWeek, by: 6)
        #expect(repository.meals(from: Self.nextWeek, to: sunday).isEmpty)

        try model.accept(into: repository)

        let planned = repository.meals(from: Self.nextWeek, to: sunday)
        #expect(Set(planned.map(\.id)) == [cook.id, rest.id])
        #expect(planned.first { $0.id == rest.id }?.leftoverOfId == cook.id)
    }

    @Test("Swapping skips the dish for that slot and shuffling forgets it")
    func swapAndShuffle() async throws {
        let harness = try RepositoryHarness(mode: .local)
        let model = try await Self.model(harness)
        let first = try #require(model.picks.first)

        await model.swap(first)
        #expect(!model.picks.contains { $0.date == first.date && $0.mealType == first.mealType })

        await model.shuffle()
        #expect(model.picks.contains { $0.date == first.date && $0.mealType == first.mealType })
    }

    @Test("The rules are kept on the device, meals in the user's order")
    func rules() async throws {
        let harness = try RepositoryHarness(mode: .local)
        #expect(FillGapsModel.storedRules(harness.defaults) == FillRules())
        let model = try await Self.model(harness)
        var rules = model.rules
        rules.mealTypes = ["Dinner", "Breakfast"]
        rules.maxPerWeek = 3

        await model.setRules(rules)

        #expect(FillGapsModel.storedRules(harness.defaults).mealTypes == ["Breakfast", "Dinner"])
        #expect(FillGapsModel.storedRules(harness.defaults).maxPerWeek == 3)
        #expect(model.picks.allSatisfy { $0.mealType != "Lunch" })
    }

    @Test("A meal the user no longer has is not filled")
    func removedMealType() throws {
        let harness = try RepositoryHarness(mode: .local)
        var stored = FillRules()
        stored.mealTypes = ["Brunch", "Dinner"]
        harness.defaults.set(LocalStoreCoding.encode(stored), forKey: FillGapsModel.rulesKey)

        #expect(FillGapsModel.rules(harness.defaults, among: ["Lunch", "Dinner"]).mealTypes == ["Dinner"])
        #expect(FillGapsModel.rules(harness.defaults, among: ["Lunch", "Brunch"]).mealTypes == ["Brunch"])
        #expect(FillGapsModel.rules(harness.defaults, among: ["Lunch"]).mealTypes == FillRules().mealTypes)
    }

    @Test("Changing a rule keeps a stored meal this device does not know")
    func unknownMealTypeStays() async throws {
        let harness = try RepositoryHarness(mode: .local)
        var stored = FillRules()
        stored.mealTypes = ["Brunch", "Dinner"]
        harness.defaults.set(LocalStoreCoding.encode(stored), forKey: FillGapsModel.rulesKey)
        let model = try await Self.model(harness)
        #expect(model.rules.mealTypes == ["Dinner"])

        var rules = model.rules
        rules.maxPerWeek = 3
        await model.setRules(rules)

        #expect(model.rules.mealTypes == ["Dinner"])
        #expect(FillGapsModel.storedRules(harness.defaults).mealTypes == ["Dinner", "Brunch"])
    }

    @Test("A meal planned elsewhere is no gap any more when the plan is read again")
    func plannedMeanwhile() async throws {
        let harness = try RepositoryHarness(mode: .local)
        let model = try await Self.model(harness)
        let gaps = model.slots.count
        let slot = try #require(model.slots.first)

        harness.mealPlanRepository.add(PlannedMealUpsert(
            date: slot.date, mealType: slot.mealType, source: .quick(name: "Resten", calories: nil)
        ))
        await model.load(
            context: harness.context, repository: harness.mealPlanRepository, foods: harness.foodRepository,
            recipes: harness.recipeRepository, calorieGoal: nil
        )

        #expect(model.slots.count == gaps - 1)
        #expect(!model.picks.contains { $0.date == slot.date && $0.mealType == slot.mealType })
    }

    @Test("The last meal stays ticked, and an empty stored list reads as the default")
    func emptyRules() async throws {
        let harness = try RepositoryHarness(mode: .local)
        var empty = FillRules()
        empty.mealTypes = []
        empty.maxPerWeek = 3
        harness.defaults.set(LocalStoreCoding.encode(empty), forKey: FillGapsModel.rulesKey)
        #expect(FillGapsModel.storedRules(harness.defaults).mealTypes == ["Lunch", "Dinner"])
        #expect(FillGapsModel.storedRules(harness.defaults).maxPerWeek == 3)

        let model = try await Self.model(harness)
        await model.setRules(empty)

        #expect(model.rules.mealTypes == ["Lunch", "Dinner"])
    }

    @Test("Another dish drops what was cooked and unlinks the leftovers")
    func changedSource() throws {
        let harness = try RepositoryHarness(mode: .local)
        let repo = harness.mealPlanRepository
        var cookBody = PlannedMealUpsert(date: "2026-12-28", mealType: "dinner", source: .quick(name: "A", calories: 1))
        cookBody.cookedServings = 3
        let cook = repo.add(cookBody)
        let rest = repo.add(PlannedMealUpsert(
            date: "2026-12-29", mealType: "lunch", source: .quick(name: "A", calories: 1), leftoverOfId: cook.id
        ))
        let second = repo.add(PlannedMealUpsert(
            date: "2026-12-30", mealType: "Lunch", source: .quick(name: "A", calories: 1), leftoverOfId: rest.id
        ))
        #expect(cook.mealType == "Dinner")
        #expect(rest.mealType == "Lunch")
        #expect(second.leftoverOfId == cook.id)

        try repo.update(id: cook.id, PlannedMealUpdate(quickName: .some("B")))

        #expect(repo.meal(id: cook.id)?.cookedServings == nil)
        #expect(repo.meal(id: rest.id)?.leftoverOfId == nil)
        #expect(repo.meal(id: second.id)?.leftoverOfId == nil)
    }

    @Test("Swapping in a leftover keeps its link")
    func swapToLeftover() throws {
        let harness = try RepositoryHarness(mode: .local)
        let repo = harness.mealPlanRepository
        let cook = repo.add(PlannedMealUpsert(
            date: "2026-12-28", mealType: "Dinner", source: .quick(name: "A", calories: 1)
        ))
        let other = repo.add(PlannedMealUpsert(
            date: "2026-12-29", mealType: "Lunch", source: .quick(name: "B", calories: 1)
        ))

        try repo.plan(
            .quick(name: "A", calories: 1),
            request: PlanRequest(date: other.date, mealType: "lunch", swapMealId: other.id),
            mealType: "lunch", leftoverOfId: cook.id
        )

        #expect(repo.meal(id: other.id)?.leftoverOfId == cook.id)
        #expect(repo.meal(id: other.id)?.mealType == "Lunch")
    }

    @Test("Copying a week finds a slot taken whatever the spelling")
    func copyIntoTakenSlot() throws {
        let harness = try RepositoryHarness(mode: .local)
        let repo = harness.mealPlanRepository
        repo.add(PlannedMealUpsert(date: "2026-12-21", mealType: "Dinner", source: .quick(name: "A", calories: 1)))
        repo.add(PlannedMealUpsert(date: "2026-12-28", mealType: "dinner", source: .quick(name: "B", calories: 1)))

        let added = try repo.copyWeek(from: "2026-12-21", to: "2026-12-28")

        #expect(added == 0)
    }
}
