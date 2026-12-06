@testable import Bissbilanz
import Foundation
import SwiftData
import Testing

/// The glue around the shared remaining-budget rule (the rule itself is pinned
/// by `SharedFixtureTests.budgetSuggestions`): candidates from the diary,
/// recents and favourites, what Log food shows, the row caption and the
/// background diary read.
@Suite("Fits what's left")
@MainActor
struct FitSuggestionsTests {
    private static let goals = Goals(
        calorieGoal: 2000, proteinGoal: 150, carbGoal: 250, fatGoal: 70, fiberGoal: 30,
        sodiumGoal: nil, sugarGoal: nil
    )

    private static func food(_ id: String, _ macros: [Double]) throws -> Food {
        try JSONPatch.decode(Food.self, from: [
            "id": id,
            "userId": "u1",
            "name": id,
            "servingSize": 100,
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

    private static func logged(food: String? = nil, recipe: String? = nil, _ servings: Double, _ date: String, _ createdAt: String? = nil) -> LoggedAmount {
        LoggedAmount(foodId: food, recipeId: recipe, servings: servings, date: date, createdAt: createdAt)
    }

    // MARK: - Candidates

    @Test("The usual amount and the count come from the diary, newest first")
    func usualAmountFromTheDiary() throws {
        let history = [
            Self.logged(food: "skyr", 1, "2026-06-01", "2026-06-01T08:00:00Z"),
            Self.logged(food: "skyr", 1.5, "2026-06-03", "2026-06-03T08:00:00Z"),
            Self.logged(food: "skyr", 1, "2026-06-05", "2026-06-05T07:00:00Z"),
            Self.logged(food: "skyr", 1.5, "2026-06-05", "2026-06-05T19:00:00Z"),
            Self.logged(recipe: "chili", 2, "2026-06-04"),
            Self.logged(3, "2026-06-04"),
        ]

        let candidates = try BudgetSuggestions.candidates(
            foods: [Self.food("skyr", [100, 10, 10, 2, 1])],
            recipes: [Self.recipe("chili", [100, 10, 10, 2, 1]), Self.recipe("unknown", nil)],
            history: history
        )

        // 1 and 1.5 were each logged twice; 1.5 was the latest.
        let perServing = BudgetMacros(calories: 100, protein: 10, carbs: 10, fat: 2, fiber: 1)
        #expect(candidates == [
            BudgetCandidate(key: "food:skyr", perServing: perServing, usualServings: 1.5, logCount: 4),
            BudgetCandidate(key: "recipe:chili", perServing: perServing, usualServings: 2, logCount: 1),
        ])
    }

    @Test("Without history one serving, and a food listed twice counts once")
    func withoutHistory() throws {
        let candidates = try BudgetSuggestions.candidates(
            foods: [Self.food("apple", [100, 10, 10, 2, 1]), Self.food("apple", [999, 0, 0, 0, 0])],
            recipes: [],
            history: [Self.logged(food: "other", 2, "2026-06-01")]
        )

        #expect(candidates.map(\.key) == ["food:apple"])
        #expect(candidates.first?.usualServings == 1)
        #expect(candidates.first?.perServing.calories == 100)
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
        let macros = BudgetMacros(calories: 147, protein: 24, carbs: 9, fat: 0.3, fiber: 0)
        let skyr = try FitSuggestion(
            food: Self.food("skyr", [98, 16, 6, 0.2, 0]),
            recipe: nil,
            suggestion: BudgetSuggestion(key: "food:skyr", servings: 1.5, macros: macros, helps: .protein)
        )
        let chili = try FitSuggestion(
            food: nil,
            recipe: Self.recipe("chili", [450, 35, 40, 14, 9]),
            suggestion: BudgetSuggestion(key: "recipe:chili", servings: 2, macros: macros, helps: nil)
        )

        #expect(skyr.caption == "150 g \u{00B7} +24 g protein")
        #expect(chili.caption == "2 \u{00D7}")
        #expect(chili.name == "chili")

        L10n.currentLocale = .de
        #expect(skyr.caption == "150 g \u{00B7} +24 g Protein")
        #expect(L10n.ledgerFitsHelps(.fat, grams: "0,3") == "+0,3 g Fett")
    }

    // MARK: - Reads

    @Test("The diary is read on a background context, within the days asked for")
    func readsLoggedAmounts() async throws {
        let harness = try RepositoryHarness(mode: .local)
        let inside = try harness.entry(id: "e1", date: "2026-06-09", foodId: "f1")
        let recipe = try harness.entry(id: "e2", date: "2026-06-10", recipeId: "r1")
        let quick = try harness.entry(id: "e3", date: "2026-06-10")
        let outside = try harness.entry(id: "e4", date: "2026-03-01", foodId: "f2")
        for (entry, date) in [(inside, "2026-06-09"), (recipe, "2026-06-10"), (quick, "2026-06-10"), (outside, "2026-03-01")] {
            harness.context.insert(LocalEntry(entry: entry, date: date))
        }
        try harness.context.save()

        let amounts = await LoggedAmountsReader.read(container: harness.container, from: "2026-03-12", to: "2026-06-10")

        #expect(Set(amounts.compactMap(\.key)) == ["food:f1", "recipe:r1"])
        #expect(amounts.allSatisfy { $0.servings == 1 })
    }

    @Test("Stored foods are looked up by id in one go")
    func foodsByIds() throws {
        let harness = try RepositoryHarness(mode: .local)
        try harness.context.insert(LocalFood(food: harness.food(id: "f1", name: "Oats")))
        try harness.context.insert(LocalFood(food: harness.food(id: "f2", name: "Rice")))
        try harness.context.save()

        let foods = harness.foodRepository.foods(ids: ["f2", "missing", "f2"])

        #expect(foods.map(\.name) == ["Rice"])
    }
}
