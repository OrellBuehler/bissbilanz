@testable import Bissbilanz
import Foundation
import SwiftData
import Testing

/// The glue around the shared remaining-budget rule (the rule itself is pinned
/// by `SharedFixtureTests.budgetSuggestions`): candidates from the diary,
/// recents and favourites, what Log food shows, the row caption, what "+"
/// logs and the background diary read.
@Suite("Fits what's left")
@MainActor
struct FitSuggestionsTests {
    private static let goals = Goals(
        calorieGoal: 2000, proteinGoal: 150, carbGoal: 250, fatGoal: 70, fiberGoal: 30,
        sodiumGoal: nil, sugarGoal: nil
    )

    private static func food(_ id: String, _ macros: [Double], servingSize: Double = 100) throws -> Food {
        try JSONPatch.decode(Food.self, from: [
            "id": id,
            "userId": "u1",
            "name": id,
            "servingSize": servingSize,
            "servingUnit": "g",
            "calories": macros[0],
            "protein": macros[1],
            "carbs": macros[2],
            "fat": macros[3],
            "fiber": macros[4],
            "isFavorite": false,
        ])
    }

    /// `macros` per serving; the recipe stores whole-recipe totals over two servings.
    private static func recipe(_ id: String, _ macros: [Double]?) throws -> Recipe {
        var dict: [String: Any] = ["id": id, "userId": "u1", "name": id, "totalServings": 2, "isFavorite": false]
        if let macros {
            dict["calories"] = macros[0] * 2
            dict["protein"] = macros[1] * 2
            dict["carbs"] = macros[2] * 2
            dict["fat"] = macros[3] * 2
            dict["fiber"] = macros[4] * 2
        }
        return try JSONPatch.decode(Recipe.self, from: dict)
    }

    /// One entry standing for what the day holds: kcal, protein, carbs, fat, fiber.
    private static func dayEntry(foodId: String? = nil, recipeId: String? = nil, mealType: String, _ macros: [Double]) throws -> Entry {
        var dict: [String: Any] = [
            "id": UUID().uuidString,
            "mealType": mealType,
            "servings": 1,
            "date": "2026-06-10",
            "calories": macros[0],
            "protein": macros[1],
            "carbs": macros[2],
            "fat": macros[3],
            "fiber": macros[4],
        ]
        if let foodId { dict["foodId"] = foodId }
        if let recipeId { dict["recipeId"] = recipeId }
        return try JSONPatch.decode(Entry.self, from: dict)
    }

    private static func logged(food: String? = nil, recipe: String? = nil, _ servings: Double, _ date: String, _ loggedAt: Double? = nil) -> LoggedAmount {
        LoggedAmount(
            id: UUID().uuidString,
            foodId: food,
            recipeId: recipe,
            servings: servings,
            date: date,
            loggedAt: loggedAt
        )
    }

    private static func fit(_ food: Food?, _ recipe: Recipe?, servings: Double, helps: BudgetMacro?) -> FitSuggestion {
        let key = food.map { "food:\($0.id)" } ?? recipe.map { "recipe:\($0.id)" } ?? ""
        let macros = BudgetMacros(calories: 147, protein: 24, carbs: 9, fat: 0.3, fiber: 0)
        return FitSuggestion(
            food: food,
            recipe: recipe,
            suggestion: BudgetSuggestion(key: key, servings: servings, macros: macros, helps: helps)
        )
    }

    // MARK: - Candidates

    @Test("The usual amount and the count come from the 90 days of diary, newest first")
    func usualAmountFromTheDiary() throws {
        let history = [
            Self.logged(food: "skyr", 1, "2026-06-01", 1_780_300_000_000),
            Self.logged(food: "skyr", 1.5, "2026-06-03", 1_780_400_000_000),
            Self.logged(food: "skyr", 1, "2026-06-05", 1_780_500_000_000),
            Self.logged(food: "skyr", 1.5, "2026-06-05", 1_780_600_000_000),
            Self.logged(food: "skyr", 3, "2026-03-12"),
            Self.logged(food: "skyr", 3, "2026-03-12"),
            Self.logged(recipe: "chili", 2, "2026-06-04"),
            Self.logged(3, "2026-06-04"),
        ]

        let candidates = try BudgetSuggestions.candidates(
            today: "2026-06-10",
            foods: [Self.food("skyr", [100, 10, 10, 2, 1])],
            recipes: [Self.recipe("chili", [100, 10, 10, 2, 1]), Self.recipe("unknown", nil)],
            history: history
        )

        // 1 and 1.5 were each logged twice in the window; 1.5 was the latest.
        let perServing = BudgetMacros(calories: 100, protein: 10, carbs: 10, fat: 2, fiber: 1)
        #expect(candidates == [
            BudgetCandidate(key: "food:skyr", perServing: perServing, usualServings: 1.5, logCount: 4),
            BudgetCandidate(key: "recipe:chili", perServing: perServing, usualServings: 2, logCount: 1),
        ])
    }

    @Test("Without history one serving, and a food listed twice counts once")
    func withoutHistory() throws {
        let candidates = try BudgetSuggestions.candidates(
            today: "2026-06-10",
            foods: [Self.food("apple", [100, 10, 10, 2, 1]), Self.food("apple", [999, 0, 0, 0, 0])],
            recipes: [],
            history: [Self.logged(food: "other", 2, "2026-06-01")]
        )

        #expect(candidates.map(\.key) == ["food:apple"])
        #expect(candidates.first?.usualServings == 1)
        #expect(candidates.first?.perServing.calories == 100)
    }

    @Test("The history window is the 90 days up to today")
    func historyWindow() {
        #expect(BudgetSuggestions.historyStart("2026-03-01") == "2025-12-02")
        #expect(BudgetSuggestions.historyStart("2026-06-10") == "2026-03-13")
        #expect(BudgetSuggestions.historyStart("June 10") == nil)
    }

    // MARK: - What Log food shows

    @Test("Ranks the day's candidates and hands back what they are")
    func ranksTheDay() throws {
        let skyr = try Self.food("skyr", [98, 16, 6, 0.2, 0])
        let pasta = try Self.food("pasta", [360, 12, 72, 1.5, 3])
        let chili = try Self.recipe("chili", [450, 35, 40, 14, 9])

        let fits = try BudgetSuggestions.fits(
            date: "2026-06-10",
            today: "2026-06-10",
            goals: Self.goals,
            activityCalories: nil,
            preferences: .defaults,
            dayEntries: [
                Self.dayEntry(foodId: "pasta", mealType: "Breakfast", [1000, 30, 150, 30, 10]),
                Self.dayEntry(mealType: "Lunch", [500, 30, 50, 20, 5]),
            ],
            mealType: "Lunch",
            foods: [skyr, pasta],
            recipes: [chili],
            history: [Self.logged(food: "skyr", 1.5, "2026-06-09")]
        )

        // 500 kcal left and protein furthest behind: the chili closes most of it.
        #expect(fits.map(\.id) == ["recipe:chili", "food:skyr", "food:pasta"])
        #expect(fits.map(\.suggestion.servings) == [1, 1.5, 1])
        #expect(fits.map(\.suggestion.helps) == [.protein, .protein, .protein])
        #expect(fits[0].recipe?.id == "chili")
        #expect(fits[1].food?.id == "skyr")
    }

    @Test("What this meal already has today is not suggested again; another day or no goals suggests nothing")
    func repeatsAndOtherDays() throws {
        let skyr = try Self.food("skyr", [98, 16, 6, 0.2, 0])
        let chili = try Self.recipe("chili", [450, 35, 40, 14, 9])
        let day = try [Self.dayEntry(recipeId: "chili", mealType: "lunch", [1500, 60, 200, 50, 15])]

        func fits(date: String = "2026-06-10", goals: Goals? = FitSuggestionsTests.goals) -> [FitSuggestion] {
            BudgetSuggestions.fits(
                date: date, today: "2026-06-10", goals: goals, activityCalories: nil, preferences: .defaults,
                dayEntries: day, mealType: "Lunch", foods: [skyr], recipes: [chili], history: []
            )
        }

        #expect(fits().map(\.id) == ["food:skyr"])
        #expect(fits(date: "2026-06-09").isEmpty)
        #expect(fits(goals: nil).isEmpty)
    }

    @Test("Activity switched on in the preferences raises the budget")
    func activityRaisesTheBudget() throws {
        let skyr = try Self.food("skyr", [98, 16, 6, 0.2, 0])
        let day = try [Self.dayEntry(mealType: "Breakfast", [1950, 100, 200, 60, 20])]
        var preferences = Preferences.defaults

        func fits() -> [FitSuggestion] {
            BudgetSuggestions.fits(
                date: "2026-06-10", today: "2026-06-10", goals: Self.goals, activityCalories: 400,
                preferences: preferences, dayEntries: day, mealType: "Lunch", foods: [skyr], recipes: [], history: []
            )
        }

        #expect(fits().isEmpty)
        preferences.activityGoalAdjustment = true
        preferences.activityCreditPercent = 50
        #expect(fits().map(\.id) == ["food:skyr"])
    }

    // MARK: - Caption

    @Test("The caption names the proposed amount and the gap it closes most")
    func caption() throws {
        let savedLocale = L10n.currentLocale
        L10n.currentLocale = .en
        defer { L10n.currentLocale = savedLocale }
        let skyr = try Self.fit(Self.food("skyr", [98, 16, 6, 0.2, 0]), nil, servings: 1.5, helps: .protein)
        let chili = try Self.fit(nil, Self.recipe("chili", [450, 35, 40, 14, 9]), servings: 2, helps: nil)
        let unsized = try Self.fit(Self.food("tea", [2, 0, 0, 0, 0], servingSize: 0), nil, servings: 1.5, helps: nil)

        #expect(skyr.caption == "150 g \u{00B7} +24 g protein")
        #expect(chili.caption == "2 \u{00D7}")
        #expect(chili.name == "chili")
        // A food without a serving size is a count, as on the web.
        #expect(unsized.caption == "1.5 \u{00D7}")
        #expect(L10n.ledgerFitsAdd(skyr.amount, name: skyr.name) == "Add skyr (150 g)")

        L10n.currentLocale = .de
        #expect(skyr.caption == "150 g \u{00B7} +24 g Protein")
        #expect(L10n.ledgerFitsHelps(.fat, grams: "0,3") == "+0,3 g Fett")
        #expect(L10n.ledgerFitsAdd("150 g", name: "Skyr") == "Skyr hinzufügen (150 g)")
    }

    // MARK: - What "+" logs

    @Test("\"+\" logs the proposed amount into the meal and day it is given")
    func addLogsTheProposedAmount() throws {
        let skyr = try Self.fit(Self.food("skyr", [98, 16, 6, 0.2, 0]), nil, servings: 1.5, helps: .protein)
        let chili = try Self.fit(nil, Self.recipe("chili", [450, 35, 40, 14, 9]), servings: 0.75, helps: nil)

        let food = try #require(skyr.entry(mealType: "Dinner", date: "2026-06-10"))
        #expect(food.foodId == "skyr")
        #expect(food.recipeId == nil)
        #expect(food.servings == 1.5)
        #expect(food.mealType == "Dinner")
        #expect(food.date == "2026-06-10")

        let recipe = try #require(chili.entry(mealType: "Lunch", date: "2026-06-09"))
        #expect(recipe.recipeId == "chili")
        #expect(recipe.foodId == nil)
        #expect(recipe.servings == 0.75)
        #expect(recipe.mealType == "Lunch")
        #expect(recipe.date == "2026-06-09")
    }

    // MARK: - Reads

    @Test("The diary and its foods are read on a background context, within the days asked for")
    func readsLoggedHistory() async throws {
        let harness = try RepositoryHarness(mode: .local)
        let tempFood = LocalStore.makeTempId()
        TempIdMap.record(from: tempFood, to: "f3")
        let entries = try [
            (harness.entry(id: "e1", date: "2026-06-09", foodId: "f1", eatenAt: "2026-06-09T08:00:00Z"), "2026-06-09"),
            (harness.entry(id: "e2", date: "2026-06-10", recipeId: "r1"), "2026-06-10"),
            (harness.entry(id: "e3", date: "2026-06-10"), "2026-06-10"),
            (harness.entry(id: "e4", date: "2026-03-01", foodId: "f2"), "2026-03-01"),
            (harness.entry(id: "e5", date: "2026-06-08", foodId: tempFood), "2026-06-08"),
        ]
        for (entry, date) in entries {
            harness.context.insert(LocalEntry(entry: entry, date: date))
        }
        for (id, name) in [("f1", "Oats"), ("f2", "Rice"), ("f3", "Skyr")] {
            try harness.context.insert(LocalFood(food: harness.food(id: id, name: name)))
        }
        try harness.context.save()

        let history = await LoggedAmountsReader.read(container: harness.container, from: "2026-03-12", to: "2026-06-10")

        #expect(Set(history.amounts.compactMap(\.key)) == ["food:f1", "recipe:r1", "food:f3"])
        #expect(history.amounts.allSatisfy { $0.servings == 1 })
        #expect(history.amounts.first { $0.id == "e1" }?.loggedAt == 1_780_992_000_000)
        #expect(history.amounts.first { $0.id == "e2" }?.loggedAt == nil)
        // Only the foods logged in the window, a temporary id under the server's.
        #expect(Set(history.foods.map(\.name)) == ["Oats", "Skyr"])
    }
}
