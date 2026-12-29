@testable import Bissbilanz
import Foundation
import Testing

@MainActor
@Suite("Meal plan and shopping wording", .serialized)
struct MealPlanTextTests {
    private func meal(
        id: String = "meal",
        date: String = "2026-06-10",
        mealType: String = "Dinner",
        servings: Double = 1,
        people: Int = 1,
        cooked: Double? = nil,
        leftoverOfId: String? = nil,
        quickName: String? = nil,
        quickCalories: Double? = nil,
        calories: Double? = 500,
        logged: Bool = false,
        createdAt: String? = nil
    ) -> PlannedMeal {
        PlannedMeal(
            id: id, date: date, mealType: mealType, recipeId: quickName == nil ? "recipe" : nil,
            servings: servings, people: people, cookedServings: cooked, leftoverOfId: leftoverOfId,
            quickName: quickName, quickCalories: quickCalories, name: quickName ?? "Curry", calories: calories,
            logged: logged, createdAt: createdAt
        )
    }

    private func item(
        name: String = "Carrots",
        amount: Double? = 230,
        category: String = "produce",
        fromPlan: Bool = true,
        checked: Bool = false,
        uses: [ShoppingUse] = []
    ) -> ShoppingItem {
        ShoppingItem(
            id: name, name: name, key: name.lowercased(), amount: amount, unit: amount == nil ? nil : "g",
            category: category, fromPlan: fromPlan, uses: uses, checked: checked
        )
    }

    @Test("A range of one day names it once")
    func range() {
        let monday = MealPlanText.dayMonth("2026-06-08")
        let sunday = MealPlanText.dayMonth("2026-06-14")
        #expect(MealPlanText.range(from: "2026-06-08", to: "2026-06-08") == monday)
        #expect(MealPlanText.range(from: "2026-06-08", to: "2026-06-14")
            == L10n.mealPlanRange(from: monday, to: sunday))
    }

    @Test("A caption lists only what applies, in order")
    func caption() {
        L10n.currentLocale = .en
        #expect(MealPlanText.caption(meal(), rest: 0, leftoverDay: nil) == "")
        #expect(
            MealPlanText.caption(meal(servings: 2, people: 3, cooked: 8), rest: 2, leftoverDay: nil)
                == "2 servings, for 3 people, cooks 8, 2 left over"
        )
        #expect(
            MealPlanText.caption(meal(leftoverOfId: "cook"), rest: 0, leftoverDay: "2026-06-09")
                == "Leftovers from Tue"
        )
        #expect(
            MealPlanText.caption(
                meal(quickName: "Out", quickCalories: 900, logged: true), rest: 0, leftoverDay: nil
            ) == "estimated, logged"
        )
    }

    @Test("Meals follow the meal order, then their creation")
    func order() {
        let meals = [
            meal(id: "b", mealType: "Dinner", createdAt: "2"),
            meal(id: "c", mealType: "Brunch"),
            meal(id: "a", mealType: "Dinner", createdAt: "1"),
            meal(id: "d", mealType: "Breakfast"),
        ]
        let sorted = MealPlanText.sorted(meals, mealOrder: ["Breakfast", "Lunch", "Dinner"])
        #expect(sorted.map(\.id) == ["d", "a", "b", "c"])
    }

    @Test("Days from today offer the default meals still to choose")
    func sections() throws {
        L10n.currentLocale = .en
        let meals = [meal(id: "past", date: "2026-06-08"), meal(id: "today", date: "2026-06-10")]
        let week = try MealPlanRules.planWeek(meals: meals, date: "2026-06-10")
        let sections = MealPlanText.sections(
            week: week, meals: meals, today: "2026-06-10", mealOrder: ["Breakfast", "Lunch", "Dinner", "Snacks"]
        )
        #expect(sections.count == 7)
        #expect(sections[0].rows.map(\.id) == ["past"])
        #expect(sections[1].rows.isEmpty)
        #expect(sections[2].rows.map(\.id) == ["2026-06-10-breakfast", "2026-06-10-lunch", "today"])
        #expect(sections[2].calories == 500)
    }

    @Test("What leftovers eat counts to the cook")
    func eaten() {
        let cook = meal(id: "cook", servings: 1, people: 2, cooked: 5)
        let leftover = meal(id: "left", servings: 2, leftoverOfId: "cook")
        #expect(MealPlanText.eaten(of: cook, servings: 1, people: 2, meals: [cook, leftover]) == 4)
        #expect(MealPlanText.thenLeft(left: 1704, planned: 1163.5) == 540)
    }

    @Test("A day joins eaten and planned meals in one order")
    func daySections() {
        let planned = [meal(id: "p", mealType: "Lunch", calories: 300), meal(id: "q", mealType: "Lunch", calories: nil)]
        let sections = DayMealSection.merge(entries: [], planned: planned + [meal(mealType: "Breakfast")])
        #expect(sections.map(\.mealType) == ["breakfast", "lunch"])
        #expect(sections[1].plannedCalories == 300)
        #expect(sections[1].entries.isEmpty)
    }

    @Test("An item's caption names its first three uses")
    func itemCaption() {
        L10n.currentLocale = .en
        let uses = ["Curry", "Curry", "Soup", "Stew", "Salad"].map {
            ShoppingUse(date: "2026-06-10", mealType: "Dinner", name: $0)
        }
        #expect(ShoppingText.caption(item(uses: uses)) == "Curry, Soup, Stew \u{2026}")
        #expect(
            ShoppingText.caption(item(uses: [ShoppingUse(date: "2026-06-08", mealType: "Dinner")])) == "Mon Dinner"
        )
        #expect(ShoppingText.caption(item(fromPlan: false)) == "added by you")
    }

    @Test("Shared text holds the open items by department")
    func shareText() {
        L10n.currentLocale = .en
        let sections = [
            ShoppingListSection(category: "order:every", items: [item(name: "Dal", amount: nil)]),
            ShoppingListSection(category: "produce", items: [item()]),
            ShoppingListSection(category: "pantry", items: [item(name: "Rice", checked: true)]),
        ]
        #expect(
            ShoppingText.shareText(sections)
                == "Shopping list\n\nOrder from every\n- Dal\n\nFruit and vegetables\n- Carrots, 230 g"
        )
    }

    @Test("The period depends on where the sheet was opened")
    func createRange() {
        let week = ShoppingText.createRange(weekStart: "2026-06-08", fromList: false, today: "2026-06-10")
        #expect(week.from == "2026-06-10")
        #expect(week.to == "2026-06-14")
        let next = ShoppingText.createRange(weekStart: "2026-06-15", fromList: false, today: "2026-06-10")
        #expect(next.from == "2026-06-15")
        #expect(next.to == "2026-06-21")
        let weekend = ShoppingText.createRange(weekStart: "2026-06-08", fromList: true, today: "2026-06-13")
        #expect(weekend.from == "2026-06-13")
        #expect(weekend.to == "2026-06-21")
    }
}
