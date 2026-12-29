@testable import Bissbilanz
import Foundation
import Testing

@Suite("Food Model Tests")
struct FoodModelTests {
    @Test("Food nutrients computed properties filter nil values")
    func foodNutrientProperties() {
        let food = Food(
            id: "1", userId: "u1", name: "Test Food", brand: "Brand",
            servingSize: 100, servingUnit: .g,
            calories: 200, protein: 10, carbs: 25, fat: 8, fiber: 3,
            saturatedFat: 2.5, monounsaturatedFat: nil, polyunsaturatedFat: nil,
            transFat: 0.1, cholesterol: nil, omega3: nil, omega6: nil,
            sugar: 5, addedSugars: nil, sugarAlcohols: nil, starch: nil,
            sodium: 100, potassium: nil, calcium: 50, iron: nil,
            magnesium: nil, phosphorus: nil, zinc: nil, copper: nil,
            manganese: nil, selenium: nil, iodine: nil, fluoride: nil,
            chromium: nil, molybdenum: nil, chloride: nil,
            vitaminA: nil, vitaminC: 10, vitaminD: nil, vitaminE: nil,
            vitaminK: nil, vitaminB1: nil, vitaminB2: nil, vitaminB3: nil,
            vitaminB5: nil, vitaminB6: nil, vitaminB7: nil, vitaminB9: nil,
            vitaminB12: nil, caffeine: nil, alcohol: nil, water: nil, salt: nil,
            barcode: nil, isFavorite: true, nutriScore: "b", novaGroup: 1,
            additives: nil, ingredientsText: nil, imageUrl: nil, labels: nil,
            createdAt: nil, updatedAt: nil
        )

        #expect(food.fatBreakdownNutrients.count == 2) // saturatedFat + transFat
        #expect(food.sugarCarbNutrients.count == 1) // sugar
        #expect(food.mineralNutrients.count == 2) // sodium + calcium
        #expect(food.vitaminNutrients.count == 1) // vitaminC
        #expect(food.otherNutrients.isEmpty)
    }

    @Test("Food equality sees every field, not just the id")
    func foodEquality() {
        let food1 = makeFood(id: "1", name: "Apple")
        let food2 = makeFood(id: "1", name: "Banana")
        let food3 = makeFood(id: "2", name: "Apple")

        #expect(food1 == makeFood(id: "1", name: "Apple"))
        #expect(food1 != food2)
        #expect(food1 != food3)
    }
}

@Suite("FoodCreate Coding Tests")
struct FoodCreateCodingTests {
    private func skyr() -> FoodCreate {
        FoodCreate(
            name: "Skyr", servingSize: 150, servingUnit: .g,
            calories: 98, protein: 16, carbs: 6, fat: 0.2, fiber: 0
        )
    }

    @Test("A cleared field goes out as null, any other empty field is left out")
    func clearedFieldEncodesAsNull() throws {
        var create = skyr()
        create.clearedKeys = ["brand", "sodium"]

        let body = try JSONPatch.dictionary(of: create)

        #expect(body["brand"] is NSNull)
        #expect(body["sodium"] is NSNull)
        #expect(body["barcode"] == nil)
        #expect(body["clearedKeys"] == nil)
        #expect(body["name"] as? String == "Skyr")
    }

    @Test("A value wins over a cleared key")
    func valueWinsOverClearedKey() throws {
        var create = skyr()
        create.brand = "Emmi"
        create.clearedKeys = ["brand"]

        #expect(try JSONPatch.dictionary(of: create)["brand"] as? String == "Emmi")
    }

    @Test("A queued food edit keeps its cleared fields through the queue's coding")
    func clearedKeysSurviveTheQueue() throws {
        var create = skyr()
        create.sodium = 55
        create.clearedKeys = ["barcode", "vitaminB12"]

        let payload = LocalStoreCoding.encode(SyncOperation.updateFood(id: "f1", body: create))
        guard case let .updateFood(id, body)? = LocalStoreCoding.decode(SyncOperation.self, from: payload) else {
            Issue.record("expected updateFood to decode back to itself")
            return
        }

        #expect(id == "f1")
        #expect(body == create)
    }

    @Test("A food edit queued before cleared fields existed decodes with none")
    func legacyBodyDecodesWithoutClearedKeys() throws {
        let legacy = """
        {"name": "Skyr", "servingSize": 150, "servingUnit": "g", "calories": 98, "protein": 16,
         "carbs": 6, "fat": 0.2, "fiber": 0, "sodium": 55, "isFavorite": true}
        """

        let create = try JSONDecoder().decode(FoodCreate.self, from: Data(legacy.utf8))
        let body = try JSONPatch.dictionary(of: create)

        #expect(create.clearedKeys.isEmpty)
        #expect(create.sodium == 55)
        #expect(create.isFavorite == true)
        #expect(!body.values.contains { $0 is NSNull })
    }

    @Test("Only the brand, the barcode and the nutrients read a null as a clear")
    func onlyFormFieldsAreClearable() throws {
        let stored = """
        {"name": "Skyr", "servingSize": 150, "servingUnit": "g", "calories": 98, "protein": 16,
         "carbs": 6, "fat": 0.2, "fiber": 0, "brand": null, "barcode": null, "iron": null,
         "nutriScore": null, "novaGroup": null, "additives": null, "ingredientsText": null, "imageUrl": null}
        """

        var create = try JSONDecoder().decode(FoodCreate.self, from: Data(stored.utf8))
        #expect(create.clearedKeys == ["brand", "barcode", "iron"])

        create.clearedKeys.formUnion(["nutriScore", "imageUrl", "additives"])
        let body = try JSONPatch.dictionary(of: create)
        #expect(Set(body.filter { $0.value is NSNull }.keys) == ["brand", "barcode", "iron"])
    }
}

@Suite("Entry Model Tests")
struct EntryModelTests {
    @Test("Entry total macros multiply by servings")
    func entryTotalMacros() {
        let entry = makeListEntry(
            foodName: "Rice", calories: 130, protein: 2.7, carbs: 28, fat: 0.3, fiber: 0.4,
            servings: 2.5
        )

        #expect(entry.totalCalories == 325)
        #expect(entry.totalProtein == 6.75)
        #expect(entry.totalCarbs == 70)
        #expect(entry.totalFat == 0.75)
        #expect(entry.totalFiber == 1.0)
        #expect(entry.displayName == "Rice")
    }

    @Test("Quick entry falls back to quick values when flat macros absent")
    func quickEntryMacros() {
        let entry = Entry(
            id: "e2", mealType: "snacks", servings: 1, notes: nil,
            foodId: nil, recipeId: nil,
            quickName: "Protein Bar", quickCalories: 200, quickProtein: 20,
            quickCarbs: 25, quickFat: 8, quickFiber: 3, quickNutrients: nil,
            foodName: nil, calories: nil, protein: nil,
            carbs: nil, fat: nil, fiber: nil,
            servingSize: nil, servingUnit: nil,
            date: "2026-03-12", eatenAt: nil, createdAt: nil, updatedAt: nil
        )

        #expect(entry.displayName == "Protein Bar")
        #expect(entry.totalCalories == 200)
        #expect(entry.totalProtein == 20)
    }
}

@Suite("Entry Decoding Tests")
struct EntryDecodingTests {
    // Regression: GET /api/entries items are flat — no `date` key, no nested
    // food/recipe. Decoding used to fail on any day with entries because the
    // model required `date`.
    @Test("Decodes GET /api/entries list item (no date key)")
    func decodesListItem() throws {
        let json = """
        {"entries":[{"id":"e1","mealType":"lunch","servings":2,"notes":null,
        "foodId":"f1","recipeId":null,"quickName":null,"quickCalories":null,
        "quickProtein":null,"quickCarbs":null,"quickFat":null,"quickFiber":null,
        "foodName":"Rice","calories":130,"protein":2.7,"carbs":28,
        "fat":0.3,"fiber":0.4,"eatenAt":"2026-06-09T12:00:00.000Z",
        "createdAt":"2026-06-09T12:00:00.000Z","servingSize":100,"servingUnit":"g"}],
        "total":1}
        """.data(using: .utf8)!

        let response = try JSONDecoder().decode(EntriesResponse.self, from: json)
        let entry = try #require(response.entries.first)
        #expect(entry.date == nil)
        #expect(entry.displayName == "Rice")
        #expect(entry.totalCalories == 260)
    }

    @Test("Decodes POST /api/entries row (no resolved macros)")
    func decodesCreatedRow() throws {
        let json = """
        {"entry":{"id":"e2","userId":"u1","foodId":"f1","recipeId":null,
        "supplementId":null,"date":"2026-06-09","mealType":"dinner","servings":1,
        "notes":null,"quickName":null,"quickCalories":null,"quickProtein":null,
        "quickCarbs":null,"quickFat":null,"quickFiber":null,
        "eatenAt":"2026-06-09T19:00:00.000Z","createdAt":"2026-06-09T19:00:00.000Z",
        "updatedAt":"2026-06-09T19:00:00.000Z"}}
        """.data(using: .utf8)!

        let response = try JSONDecoder().decode(EntryResponse.self, from: json)
        #expect(response.entry.date == "2026-06-09")
        #expect(response.entry.calories == nil)
        #expect(response.entry.quickNutrients == nil)
    }

    /// `imageUrl` must stay optional: rows cached before the server sent it
    /// decode through `LocalStoreCoding.decode`, which is `try?` — a required
    /// key would drop every one of them from the day log without a trace.
    @Test("Decodes an entry envelope without imageUrl")
    func decodesWithoutImageUrl() throws {
        let json = """
        {"entries":[{"id":"e1","mealType":"lunch","servings":1,"notes":null,
        "foodId":"f1","recipeId":null,"quickName":null,"quickCalories":null,
        "quickProtein":null,"quickCarbs":null,"quickFat":null,"quickFiber":null,
        "foodName":"Rice","calories":130,"protein":2.7,"carbs":28,
        "fat":0.3,"fiber":0.4,"eatenAt":"2026-06-09T12:00:00.000Z",
        "createdAt":"2026-06-09T12:00:00.000Z","servingSize":100,"servingUnit":"g"}],
        "total":1}
        """.data(using: .utf8)!

        let response = try JSONDecoder().decode(EntriesResponse.self, from: json)
        let entry = try #require(response.entries.first)
        #expect(entry.imageUrl == nil)
    }

    @Test("Decodes the imageUrl the entries list resolves server-side")
    func decodesImageUrl() throws {
        let json = """
        {"entries":[{"id":"e1","mealType":"lunch","servings":1,"notes":null,
        "foodId":"f1","recipeId":null,"quickName":null,"quickCalories":null,
        "quickProtein":null,"quickCarbs":null,"quickFat":null,"quickFiber":null,
        "foodName":"Rice","calories":130,"protein":2.7,"carbs":28,
        "fat":0.3,"fiber":0.4,"imageUrl":"/uploads/a1b2.webp",
        "eatenAt":"2026-06-09T12:00:00.000Z",
        "createdAt":"2026-06-09T12:00:00.000Z","servingSize":100,"servingUnit":"g"}],
        "total":1}
        """.data(using: .utf8)!

        let response = try JSONDecoder().decode(EntriesResponse.self, from: json)
        let entry = try #require(response.entries.first)
        #expect(entry.imageUrl == "/uploads/a1b2.webp")
    }

    @Test("A null imageUrl reads as no image rather than failing the row")
    func decodesNullImageUrl() throws {
        let json = """
        {"entries":[{"id":"e1","mealType":"lunch","servings":1,"notes":null,
        "foodId":"f1","recipeId":null,"quickName":null,"quickCalories":null,
        "quickProtein":null,"quickCarbs":null,"quickFat":null,"quickFiber":null,
        "foodName":"Rice","calories":130,"protein":2.7,"carbs":28,
        "fat":0.3,"fiber":0.4,"imageUrl":null,
        "eatenAt":"2026-06-09T12:00:00.000Z",
        "createdAt":"2026-06-09T12:00:00.000Z","servingSize":100,"servingUnit":"g"}],
        "total":1}
        """.data(using: .utf8)!

        let response = try JSONDecoder().decode(EntriesResponse.self, from: json)
        let entry = try #require(response.entries.first)
        #expect(entry.imageUrl == nil)
        #expect(entry.displayName == "Rice")
    }
}

@Suite("MacroTotals Tests")
struct MacroTotalsTests {
    @Test("Zero totals")
    func zeroTotals() {
        let totals = MacroTotals.zero
        #expect(totals.calories == 0)
        #expect(totals.protein == 0)
        #expect(totals.carbs == 0)
        #expect(totals.fat == 0)
        #expect(totals.fiber == 0)
    }
}

@Suite("Goals Tests")
struct GoalsTests {
    @Test("Default goals have expected values")
    func defaultGoals() {
        let goals = Goals.defaults
        #expect(goals.calorieGoal == 2000)
        #expect(goals.proteinGoal == 150)
        #expect(goals.carbGoal == 250)
        #expect(goals.fatGoal == 65)
        #expect(goals.fiberGoal == 30)
        #expect(goals.sodiumGoal == nil)
        #expect(goals.sugarGoal == nil)
    }
}

@Suite("Activity Goal Adjustment Tests")
struct ActivityGoalAdjustmentTests {
    private static let baseGoals = Goals(
        calorieGoal: 2000,
        proteinGoal: 150,
        carbGoal: 250,
        fatGoal: 65,
        fiberGoal: 30,
        sodiumGoal: 2300,
        sugarGoal: 50
    )

    @Test("100% credit raises the calorie goal and scales macros proportionally")
    func fullCredit() {
        let result = adjustGoalsForActivity(
            goals: Self.baseGoals,
            activityCalories: 400,
            enabled: true,
            creditPercent: 100
        )

        #expect(result.activityBonus == 400)
        #expect(result.goals.calorieGoal == 2400)
        #expect(result.goals.proteinGoal == 180) // 150 * 1.2
        #expect(result.goals.carbGoal == 300) // 250 * 1.2
        #expect(result.goals.fatGoal == 78) // 65 * 1.2
        #expect(result.goals.fiberGoal == 36) // 30 * 1.2
        // Non-calorie-proportional goals stay untouched.
        #expect(result.goals.sodiumGoal == 2300)
        #expect(result.goals.sugarGoal == 50)
    }

    @Test("Partial credit percent scales the bonus down")
    func partialCredit() {
        let result = adjustGoalsForActivity(
            goals: Self.baseGoals,
            activityCalories: 400,
            enabled: true,
            creditPercent: 50
        )

        #expect(result.activityBonus == 200)
        #expect(result.goals.calorieGoal == 2200)
    }

    @Test("Disabled leaves goals unchanged with zero bonus")
    func disabled() {
        let result = adjustGoalsForActivity(
            goals: Self.baseGoals,
            activityCalories: 400,
            enabled: false,
            creditPercent: 100
        )

        #expect(result.activityBonus == 0)
        #expect(result.goals.calorieGoal == 2000)
        #expect(result.goals.proteinGoal == 150)
    }

    @Test("Nil activity calories leaves goals unchanged")
    func nilActivityCalories() {
        let result = adjustGoalsForActivity(
            goals: Self.baseGoals,
            activityCalories: nil,
            enabled: true,
            creditPercent: 100
        )

        #expect(result.activityBonus == 0)
        #expect(result.goals.calorieGoal == 2000)
    }

    @Test("Zero or negative activity calories leaves goals unchanged")
    func nonPositiveActivityCalories() {
        let result = adjustGoalsForActivity(
            goals: Self.baseGoals,
            activityCalories: 0,
            enabled: true,
            creditPercent: 100
        )

        #expect(result.activityBonus == 0)
        #expect(result.goals.calorieGoal == 2000)
    }

    @Test("Zero calorie goal leaves goals unchanged (avoids division by zero)")
    func zeroCalorieGoal() {
        let goals = Goals(
            calorieGoal: 0,
            proteinGoal: 150,
            carbGoal: 250,
            fatGoal: 65,
            fiberGoal: 30,
            sodiumGoal: nil,
            sugarGoal: nil
        )
        let result = adjustGoalsForActivity(
            goals: goals,
            activityCalories: 400,
            enabled: true,
            creditPercent: 100
        )

        #expect(result.activityBonus == 0)
        #expect(result.goals.calorieGoal == 0)
    }

    @Test("Zero credit percent leaves goals unchanged")
    func zeroCreditPercent() {
        let result = adjustGoalsForActivity(
            goals: Self.baseGoals,
            activityCalories: 400,
            enabled: true,
            creditPercent: 0
        )

        #expect(result.activityBonus == 0)
        #expect(result.goals.calorieGoal == 2000)
    }
}

@Suite("ServingUnit Tests")
struct ServingUnitTests {
    @Test("Display names are correct")
    func displayNames() {
        #expect(ServingUnit.g.displayName == "g")
        #expect(ServingUnit.kg.displayName == "kg")
        #expect(ServingUnit.ml.displayName == "ml")
        #expect(ServingUnit.cl.displayName == "cl")
        #expect(ServingUnit.l.displayName == "L")
        #expect(ServingUnit.flOz.displayName == "fl oz")
        #expect(ServingUnit.cup.displayName == "cup")
    }

    @Test("All cases covered")
    func allCases() {
        #expect(ServingUnit.allCases.count == 11)
    }
}

@Suite("ScheduleType Tests")
struct ScheduleTypeTests {
    @Test("Raw values for JSON encoding")
    func rawValues() {
        #expect(ScheduleType.daily.rawValue == "daily")
        #expect(ScheduleType.everyOtherDay.rawValue == "every_other_day")
        #expect(ScheduleType.weekly.rawValue == "weekly")
        #expect(ScheduleType.specificDays.rawValue == "specific_days")
    }
}

@Suite("Entry Recipe Tests")
struct EntryRecipeTests {
    @Test("Recipe entry uses server-resolved flat macros")
    func entryWithRecipe() {
        let entry = makeListEntry(
            recipeId: "r1", foodName: "Oatmeal Bowl",
            calories: 350, protein: 12, carbs: 55, fat: 8, fiber: 7,
            servings: 2
        )

        #expect(entry.displayName == "Oatmeal Bowl")
        #expect(entry.totalCalories == 700) // 350 * 2
        #expect(entry.totalProtein == 24) // 12 * 2
        #expect(entry.totalCarbs == 110) // 55 * 2
        #expect(entry.totalFat == 16) // 8 * 2
        #expect(entry.totalFiber == 14) // 7 * 2
    }

    @Test("Entry with nil macros falls back to zero")
    func entryWithRecipeNilMacros() {
        let entry = makeListEntry(
            recipeId: "r1", foodName: "Simple Recipe",
            calories: nil, protein: nil, carbs: nil, fat: nil, fiber: nil,
            servings: 1
        )

        #expect(entry.totalCalories == 0)
        #expect(entry.totalProtein == 0)
    }

    @Test("Resolved flat macros take precedence over quick values")
    func flatMacrosPreferredOverQuick() {
        let entry = Entry(
            id: "e1", mealType: "snacks", servings: 1, notes: nil,
            foodId: "f1", recipeId: nil,
            quickName: nil, quickCalories: 200, quickProtein: 20,
            quickCarbs: nil, quickFat: nil, quickFiber: nil, quickNutrients: nil,
            foodName: "Apple", calories: 95, protein: 0.5,
            carbs: 25, fat: 0.3, fiber: 4.4,
            servingSize: nil, servingUnit: nil,
            date: "2026-03-12", eatenAt: nil, createdAt: nil, updatedAt: nil
        )

        #expect(entry.displayName == "Apple")
        #expect(entry.totalCalories == 95)
    }
}

@Suite("Entry Display Name Fallback Tests")
struct EntryDisplayNameTests {
    @Test("Display name falls back to Unknown when no name available")
    func displayNameFallback() {
        let entry = makeListEntry(
            foodName: nil,
            calories: nil, protein: nil, carbs: nil, fat: nil, fiber: nil,
            servings: 1
        )

        #expect(entry.displayName == "Unknown")
    }

    @Test("Quick entry with nil quick macros uses zero")
    func quickEntryNilMacros() {
        let entry = Entry(
            id: "e1", mealType: "snacks", servings: 2, notes: nil,
            foodId: nil, recipeId: nil,
            quickName: "Mystery Snack", quickCalories: nil, quickProtein: nil,
            quickCarbs: nil, quickFat: nil, quickFiber: nil, quickNutrients: nil,
            foodName: nil, calories: nil, protein: nil,
            carbs: nil, fat: nil, fiber: nil,
            servingSize: nil, servingUnit: nil,
            date: "2026-03-12", eatenAt: nil, createdAt: nil, updatedAt: nil
        )

        #expect(entry.totalCalories == 0)
        #expect(entry.totalProtein == 0)
    }

    @Test("Quick entry servings multiply quick values")
    func quickEntryServingsMultiply() {
        let entry = Entry(
            id: "e1", mealType: "snacks", servings: 3, notes: nil,
            foodId: nil, recipeId: nil,
            quickName: "Protein Bar", quickCalories: 200, quickProtein: 20,
            quickCarbs: 25, quickFat: 8, quickFiber: 3, quickNutrients: nil,
            foodName: nil, calories: nil, protein: nil,
            carbs: nil, fat: nil, fiber: nil,
            servingSize: nil, servingUnit: nil,
            date: "2026-03-12", eatenAt: nil, createdAt: nil, updatedAt: nil
        )

        #expect(entry.totalCalories == 600)
        #expect(entry.totalProtein == 60)
        #expect(entry.totalCarbs == 75)
        #expect(entry.totalFat == 24)
        #expect(entry.totalFiber == 9)
    }
}

@Suite("Food Nutrient Groups Tests")
struct FoodNutrientGroupsTests {
    @Test("Food with no optional nutrients has empty groups")
    func foodNoOptionalNutrients() {
        let food = makeFood(id: "1", name: "Simple")
        #expect(food.fatBreakdownNutrients.isEmpty)
        #expect(food.sugarCarbNutrients.isEmpty)
        #expect(food.mineralNutrients.isEmpty)
        #expect(food.vitaminNutrients.isEmpty)
        #expect(food.otherNutrients.isEmpty)
    }

    @Test("Fat breakdown includes correct nutrients and units")
    func fatBreakdownUnits() {
        let food = Food(
            id: "1", userId: "u1", name: "Oil", brand: nil,
            servingSize: 15, servingUnit: .ml,
            calories: 120, protein: 0, carbs: 0, fat: 14, fiber: 0,
            saturatedFat: 2, monounsaturatedFat: 10, polyunsaturatedFat: 1.5,
            transFat: nil, cholesterol: 0, omega3: 0.1, omega6: 1.4,
            sugar: nil, addedSugars: nil, sugarAlcohols: nil, starch: nil,
            sodium: nil, potassium: nil, calcium: nil, iron: nil,
            magnesium: nil, phosphorus: nil, zinc: nil, copper: nil,
            manganese: nil, selenium: nil, iodine: nil, fluoride: nil,
            chromium: nil, molybdenum: nil, chloride: nil,
            vitaminA: nil, vitaminC: nil, vitaminD: nil, vitaminE: nil,
            vitaminK: nil, vitaminB1: nil, vitaminB2: nil, vitaminB3: nil,
            vitaminB5: nil, vitaminB6: nil, vitaminB7: nil, vitaminB9: nil,
            vitaminB12: nil, caffeine: nil, alcohol: nil, water: nil, salt: nil,
            barcode: nil, isFavorite: false, nutriScore: nil, novaGroup: nil,
            additives: nil, ingredientsText: nil, imageUrl: nil, labels: nil,
            createdAt: nil, updatedAt: nil
        )

        #expect(food.fatBreakdownNutrients.count == 6) // sat, mono, poly, chol, omega3, omega6
        let keys = food.fatBreakdownNutrients.map(\.0)
        #expect(keys.contains("saturatedFat"))
        #expect(keys.contains("omega3"))
        #expect(!keys.contains("transFat")) // nil
    }

    @Test("Mineral nutrients use correct units")
    func mineralUnits() {
        let food = Food(
            id: "1", userId: "u1", name: "Mineral Water", brand: nil,
            servingSize: 500, servingUnit: .ml,
            calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0,
            saturatedFat: nil, monounsaturatedFat: nil, polyunsaturatedFat: nil,
            transFat: nil, cholesterol: nil, omega3: nil, omega6: nil,
            sugar: nil, addedSugars: nil, sugarAlcohols: nil, starch: nil,
            sodium: 10, potassium: nil, calcium: 50, iron: nil,
            magnesium: 20, phosphorus: nil, zinc: nil, copper: nil,
            manganese: nil, selenium: 5, iodine: nil, fluoride: nil,
            chromium: nil, molybdenum: nil, chloride: nil,
            vitaminA: nil, vitaminC: nil, vitaminD: nil, vitaminE: nil,
            vitaminK: nil, vitaminB1: nil, vitaminB2: nil, vitaminB3: nil,
            vitaminB5: nil, vitaminB6: nil, vitaminB7: nil, vitaminB9: nil,
            vitaminB12: nil, caffeine: nil, alcohol: nil, water: nil, salt: nil,
            barcode: nil, isFavorite: false, nutriScore: nil, novaGroup: nil,
            additives: nil, ingredientsText: nil, imageUrl: nil, labels: nil,
            createdAt: nil, updatedAt: nil
        )

        #expect(food.mineralNutrients.count == 4) // sodium, calcium, magnesium, selenium

        let sodiumEntry = food.mineralNutrients.first(where: { $0.0 == "sodium" })
        #expect(sodiumEntry?.2 == "mg")

        let seleniumEntry = food.mineralNutrients.first(where: { $0.0 == "selenium" })
        #expect(seleniumEntry?.2 == "\u{00B5}g")
    }
}

@Suite("Recipe Model Tests")
struct RecipeModelTests {
    /// The list endpoint omits keys it has no value for, so every optional on
    /// `Recipe` has to survive being absent — a throw here fails the whole
    /// list decode and recipes stop pulling entirely.
    @Test("Decodes a recipe envelope without an imageUrl key")
    func decodesRecipeWithoutImageUrl() throws {
        let json = """
        {"recipes":[{"id":"r1","name":"Bowl","totalServings":2,"isFavorite":false,
        "calories":500,"protein":30,"carbs":60,"fat":15,"fiber":8}]}
        """.data(using: .utf8)!

        let response = try JSONDecoder().decode(RecipesResponse.self, from: json)
        let recipe = try #require(response.recipes.first)
        #expect(recipe.imageUrl == nil)
        #expect(recipe.userId == nil)

        let pictured = """
        {"recipe":{"id":"r1","userId":"u1","name":"Bowl","totalServings":2,
        "isFavorite":false,"imageUrl":"/uploads/a1b2.webp"}}
        """.data(using: .utf8)!
        let single = try JSONDecoder().decode(RecipeResponse.self, from: pictured)
        #expect(single.recipe.imageUrl == "/uploads/a1b2.webp")
    }

    // A detail fetch returns the same recipe with its ingredients; SwiftUI skips
    // the redraw when the new @State value compares equal, so equality must see
    // the difference or the ingredient list never appears.
    @Test("Recipe equality sees ingredients, not just the id")
    func recipeEqualityIncludesIngredients() {
        let summary = Self.recipe(totalServings: 4, calories: 1510)
        var detail = summary
        detail.ingredients = [
            RecipeIngredient(
                id: "i1",
                recipeId: "r1",
                foodId: "f1",
                quantity: 400,
                servingUnit: .g,
                sortOrder: 0,
                food: nil
            )
        ]

        #expect(summary == summary)
        #expect(summary != detail)
        #expect(Set([summary, detail]).count == 2)
    }

    private static func recipe(
        totalServings: Double,
        calories: Double? = nil,
        cookedWeight: Double? = nil
    ) -> Recipe {
        Recipe(
            id: "r1",
            userId: "u1",
            name: "Stew",
            totalServings: totalServings,
            isFavorite: false,
            imageUrl: nil,
            calories: calories,
            protein: nil,
            carbs: nil,
            fat: nil,
            fiber: nil,
            cookedWeight: cookedWeight,
            createdAt: nil,
            updatedAt: nil,
            ingredients: nil
        )
    }

    @Test("cookedWeightServingSize divides cooked weight by total servings")
    func cookedWeightServingSizeDivides() {
        let recipe = Self.recipe(totalServings: 4, cookedWeight: 800)
        #expect(recipe.cookedWeightServingSize == 200)
    }

    @Test("cookedWeightServingSize is nil without a cooked weight")
    func cookedWeightServingSizeNilWithoutCookedWeight() {
        let recipe = Self.recipe(totalServings: 4)
        #expect(recipe.cookedWeightServingSize == nil)
    }

    private static func ingredient(_ quantity: Double, _ unit: ServingUnit) -> RecipeIngredient {
        RecipeIngredient(
            id: nil,
            recipeId: nil,
            foodId: "f1",
            quantity: quantity,
            servingUnit: unit,
            sortOrder: 0,
            food: nil
        )
    }

    private static func recipeWithIngredients(
        totalServings: Double,
        cookedWeight: Double? = nil,
        ingredients: [RecipeIngredient]?
    ) -> Recipe {
        var recipe = Self.recipe(totalServings: totalServings, cookedWeight: cookedWeight)
        recipe.ingredients = ingredients
        return recipe
    }

    @Test("servingAmount takes the cooked weight and calls it exact")
    func servingAmountPrefersCookedWeight() {
        let recipe = Self.recipeWithIngredients(
            totalServings: 7,
            cookedWeight: 1400,
            ingredients: [Self.ingredient(100, .g)]
        )
        #expect(recipe.servingAmount == RecipeServingAmount(amount: 200, unit: .g, isEstimated: false))
    }

    @Test("servingAmount estimates mixed grams and millilitres in grams")
    func servingAmountEstimatesMixedUnits() throws {
        let grams: [Double] = [500, 500, 80, 27, 10, 9, 25]
        let rows = grams.map { Self.ingredient($0, .g) } + [Self.ingredient(215, .ml)]
        let recipe = Self.recipeWithIngredients(totalServings: 7, ingredients: rows)

        let amount = try #require(recipe.servingAmount)
        #expect(abs(amount.amount - 1366.0 / 7.0) < 1e-9)
        #expect(amount.unit == .g)
        #expect(amount.isEstimated)
    }

    @Test("servingAmount answers in millilitres when every ingredient is a volume")
    func servingAmountAllVolumeIsMillilitres() throws {
        let rows = [Self.ingredient(250, .ml), Self.ingredient(2, .tbsp), Self.ingredient(1, .cup)]
        let recipe = Self.recipeWithIngredients(totalServings: 5, ingredients: rows)

        let amount = try #require(recipe.servingAmount)
        #expect(abs(amount.amount - 104) < 1e-9)
        #expect(amount.unit == .ml)
        #expect(amount.isEstimated)
    }

    @Test("servingAmount converts non-base units to grams and millilitres first")
    func servingAmountConvertsNonBaseUnits() throws {
        let mass = Self.recipeWithIngredients(
            totalServings: 4,
            ingredients: [Self.ingredient(1.5, .kg), Self.ingredient(0.5, .l)]
        )
        let massAmount = try #require(mass.servingAmount)
        #expect(abs(massAmount.amount - 500) < 1e-9)
        #expect(massAmount.unit == .g)

        let volume = Self.recipeWithIngredients(totalServings: 2, ingredients: [Self.ingredient(0.5, .l)])
        let volumeAmount = try #require(volume.servingAmount)
        #expect(abs(volumeAmount.amount - 250) < 1e-9)
        #expect(volumeAmount.unit == .ml)
    }

    @Test("servingAmount is nil without a cooked weight and without ingredients")
    func servingAmountNilWithoutAnySource() {
        #expect(Self.recipeWithIngredients(totalServings: 4, ingredients: nil).servingAmount == nil)
        #expect(Self.recipeWithIngredients(totalServings: 4, ingredients: []).servingAmount == nil)
    }

    @Test("servingAmount is nil for a non-positive totalServings or an empty sum")
    func servingAmountNilForDegenerateInput() {
        let rows = [Self.ingredient(100, .g)]
        #expect(Self.recipeWithIngredients(totalServings: 0, cookedWeight: 800, ingredients: rows).servingAmount == nil)
        #expect(Self.recipeWithIngredients(totalServings: -2, ingredients: rows).servingAmount == nil)
        let empty = Self.recipeWithIngredients(totalServings: 4, ingredients: [Self.ingredient(0, .g)])
        #expect(empty.servingAmount == nil)
    }

    @Test("caloriesPerHundredGrams scales whole-recipe calories down to a per-100g rate")
    func caloriesPerHundredGramsScales() {
        let recipe = Self.recipe(totalServings: 4, calories: 1600, cookedWeight: 800)
        #expect(recipe.caloriesPerHundredGrams == 200)

        let withoutCookedWeight = Self.recipe(totalServings: 4, calories: 1600)
        #expect(withoutCookedWeight.caloriesPerHundredGrams == nil)
    }
}

@Suite("Supplement Model Tests")
struct SupplementModelTests {
    @Test("SupplementChecklist id uses supplement id")
    func supplementChecklistId() {
        let supplement = Supplement(
            id: "s1", userId: "u1", name: "Vitamin D",
            scheduleType: .daily, scheduleDays: nil,
            scheduleStartDate: nil, isActive: true, sortOrder: 0,
            timeOfDay: "morning", reminderTimes: nil, createdAt: nil, updatedAt: nil,
            ingredients: []
        )
        let checklist = SupplementChecklist(supplement: supplement, taken: false, takenAt: nil)
        #expect(checklist.id == "s1")
    }

    @Test("a supplement decodes with, without and with an unreadable scheduleRule")
    func supplementScheduleRuleDecoding() throws {
        func decode(rule: Any?) throws -> Supplement {
            var object: [String: Any] = [
                "id": "s1", "userId": "u1", "name": "Vitamin D", "scheduleType": "specific_days",
                "scheduleDays": [1, 4], "isActive": true, "sortOrder": 0, "ingredients": [Any](),
            ]
            if let rule { object["scheduleRule"] = rule }
            return try JSONDecoder().decode(Supplement.self, from: JSONSerialization.data(withJSONObject: object))
        }

        let ruled = try decode(rule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH")
        #expect(ruled.scheduleRule == "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH")
        #expect(SupplementSchedule.rule(for: ruled)?.format() == "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH")

        let older = try [decode(rule: nil), decode(rule: NSNull())]
        for supplement in older {
            #expect(supplement.scheduleRule == nil)
            #expect(SupplementSchedule.rule(for: supplement)?.format() == "FREQ=WEEKLY;BYDAY=MO,TH")
        }

        let unreadable = try decode(rule: "FREQ=YEARLY;BYMONTH=1")
        #expect(unreadable.scheduleRule == "FREQ=YEARLY;BYMONTH=1")
        #expect(SupplementSchedule.rule(for: unreadable)?.format() == "FREQ=WEEKLY;BYDAY=MO,TH")
    }

    @Test("a decoded supplement keeps its rule when it is encoded again")
    func supplementScheduleRuleRoundTrip() throws {
        let json = """
        {"id":"s1","userId":"u1","name":"Vitamin D","scheduleType":"daily","scheduleRule":"FREQ=DAILY;INTERVAL=3",
        "scheduleStartDate":"2026-12-21","isActive":true,"sortOrder":0,"ingredients":[]}
        """
        let supplement = try JSONDecoder().decode(Supplement.self, from: Data(json.utf8))
        let again = try JSONDecoder().decode(Supplement.self, from: JSONEncoder().encode(supplement))
        #expect(again.scheduleRule == "FREQ=DAILY;INTERVAL=3")
        #expect(again.scheduleStartDate == "2026-12-21")
    }

    @Test("the create and update bodies send the rule only when there is one")
    func supplementBodiesCarryTheRule() throws {
        func object(_ body: some Encodable) throws -> [String: Any] {
            try #require(JSONSerialization.jsonObject(with: JSONEncoder().encode(body)) as? [String: Any])
        }

        let create = SupplementCreate(
            name: "Vitamin D", scheduleType: .specificDays, scheduleDays: [1, 4],
            scheduleStartDate: "2026-12-21", scheduleRule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH", ingredients: []
        )
        let created = try object(create)
        #expect(created["scheduleRule"] as? String == "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH")
        #expect(created["scheduleType"] as? String == "specific_days")
        #expect(created["scheduleDays"] as? [Int] == [1, 4])
        #expect(created["scheduleStartDate"] as? String == "2026-12-21")
        let plain = try object(SupplementCreate(name: "Vitamin D", scheduleType: .daily, ingredients: []))
        #expect(plain["scheduleRule"] == nil)

        let update = try object(SupplementUpdate(scheduleType: .daily, scheduleRule: "FREQ=MONTHLY;BYMONTHDAY=1"))
        #expect(update["scheduleRule"] as? String == "FREQ=MONTHLY;BYMONTHDAY=1")
        let renamed = try object(SupplementUpdate(name: "Vitamin D"))
        #expect(renamed["scheduleRule"] == nil)
    }

    @Test("SupplementHistoryItem id combines supplement + date")
    func supplementHistoryItemId() {
        let item = SupplementHistoryItem(
            supplementId: "s2", supplementName: "Omega-3",
            date: "2026-03-12", takenAt: "2026-03-12T08:00:00Z"
        )
        #expect(item.id == "s2-2026-03-12")
    }
}

@Suite("TopFoodEntry ID Tests")
struct TopFoodEntryTests {
    @Test("TopFoodEntry id uses foodId when present")
    func topFoodEntryFoodId() {
        let entry = TopFoodEntry(
            foodId: "f1", recipeId: nil, foodName: "Apple",
            count: 5, calories: 475, protein: 1.5,
            carbs: 69, fat: 1.5, fiber: 12
        )
        #expect(entry.id == "f1")
    }

    @Test("TopFoodEntry id uses recipeId when no foodId")
    func topFoodEntryRecipeId() {
        let entry = TopFoodEntry(
            foodId: nil, recipeId: "r1", foodName: "Pasta Dish",
            count: 3, calories: 1350, protein: 45,
            carbs: 180, fat: 36, fiber: 9
        )
        #expect(entry.id == "r1")
    }

    @Test("TopFoodEntry id falls back to foodName")
    func topFoodEntryNameFallback() {
        let entry = TopFoodEntry(
            foodId: nil, recipeId: nil, foodName: "Unknown Food",
            count: 1, calories: 100, protein: 5,
            carbs: 15, fat: 3, fiber: 2
        )
        #expect(entry.id == "Unknown Food")
    }
}

@Suite("Preferences Defaults Tests")
struct PreferencesDefaultsTests {
    @Test("Default preferences have expected values")
    func defaultPreferences() {
        let prefs = Preferences.defaults
        #expect(prefs.showChartWidget == true)
        #expect(prefs.showFavoritesWidget == true)
        #expect(prefs.showSupplementsWidget == true)
        #expect(prefs.showWeightWidget == true)
        #expect(prefs.showFastingWidget == true)
        #expect(prefs.showDayPropertiesWidget == true)
        #expect(prefs.showWaterWidget == true)
        #expect(prefs.showActivityWidget == true)
        #expect(prefs.showNotesWidget == true)
        #expect(prefs.showRecipeSuggestionsWidget == true)
        #expect(prefs.startPage == "dashboard")
        #expect(prefs.favoriteTapAction == "instant")
        #expect(prefs.favoriteMealAssignmentMode == "time_based")
        #expect(prefs.visibleNutrients.isEmpty)
        #expect(prefs.locale == nil)
    }
}

@Suite("Weight Model Tests")
struct WeightModelTests {
    @Test("WeightEntry round-trip encoding")
    func weightEntryRoundTrip() throws {
        let entry = WeightEntry(
            id: "w1", userId: "u1", weightKg: 75.5,
            entryDate: "2026-03-12", loggedAt: "2026-03-12T08:00:00Z",
            notes: "Morning weight", createdAt: "2026-03-12T08:00:00Z",
            updatedAt: "2026-03-12T08:00:00Z"
        )

        let data = try JSONEncoder().encode(entry)
        let decoded = try JSONDecoder().decode(WeightEntry.self, from: data)

        #expect(decoded.id == "w1")
        #expect(decoded.weightKg == 75.5)
        #expect(decoded.entryDate == "2026-03-12")
        #expect(decoded.notes == "Morning weight")
    }

    @Test("WeightCreate with nil notes")
    func weightCreateNilNotes() throws {
        let create = WeightCreate(weightKg: 74.0, entryDate: "2026-03-13")

        let data = try JSONEncoder().encode(create)
        let json = try #require(JSONSerialization.jsonObject(with: data) as? [String: Any])

        #expect(json["weightKg"] as? Double == 74.0)
        #expect(json["notes"] == nil)
    }

    // notes is a double optional on WeightUpdate so a cleared note reaches the
    // server as an explicit JSON null rather than being silently dropped by
    // JSONEncoder — see the EntryUpdate/DayPropertiesPatch rationale.

    @Test("WeightUpdate encodes an explicit null for a cleared note")
    func weightUpdateExplicitNullNote() throws {
        var update = WeightUpdate(weightKg: 74.0)
        update.notes = .some(nil)

        let data = try JSONEncoder().encode(update)
        let json = try #require(JSONSerialization.jsonObject(with: data) as? [String: Any])

        #expect(json["weightKg"] as? Double == 74.0)
        #expect(json.keys.contains("notes"))
        #expect(json["notes"] is NSNull)
    }

    @Test("WeightUpdate omits an untouched note")
    func weightUpdateOmitsUntouchedNote() throws {
        let update = WeightUpdate(weightKg: 74.0)

        let data = try JSONEncoder().encode(update)
        let json = try #require(JSONSerialization.jsonObject(with: data) as? [String: Any])

        #expect(json["weightKg"] as? Double == 74.0)
        #expect(json["notes"] == nil)
    }
}

@Suite("Sleep Model Tests")
struct SleepModelTests {
    // bedtime/wakeTime/wakeUps/notes are double optionals on SleepUpdate so a
    // cleared field reaches the server as an explicit JSON null rather than
    // being silently dropped by JSONEncoder — see the EntryUpdate/
    // DayPropertiesPatch rationale.

    @Test("SleepUpdate encodes an explicit null for a cleared bedtime")
    func sleepUpdateExplicitNullBedtime() throws {
        var update = SleepUpdate(durationMinutes: 420, quality: 7)
        update.bedtime = .some(nil)

        let data = try JSONEncoder().encode(update)
        let json = try #require(JSONSerialization.jsonObject(with: data) as? [String: Any])

        #expect(json["durationMinutes"] as? Int == 420)
        #expect(json.keys.contains("bedtime"))
        #expect(json["bedtime"] is NSNull)
    }

    @Test("SleepUpdate omits an untouched bedtime")
    func sleepUpdateOmitsUntouchedBedtime() throws {
        let update = SleepUpdate(durationMinutes: 420, quality: 7)

        let data = try JSONEncoder().encode(update)
        let json = try #require(JSONSerialization.jsonObject(with: data) as? [String: Any])

        #expect(json["durationMinutes"] as? Int == 420)
        #expect(json["bedtime"] == nil)
    }
}

@Suite("DayProperties Model Tests")
struct DayPropertiesModelTests {
    // activityCaloriesSource is a double optional on DayPropertiesPatch, same
    // rationale as the Weight/Sleep updates above: "manual" | "apple_health" |
    // "health_connect" | an explicit null to clear it, distinct from "omitted".

    @Test("DayPropertiesPatch encodes an explicit null for a cleared activity source")
    func dayPropertiesPatchExplicitNullActivitySource() throws {
        var patch = DayPropertiesPatch(activityCalories: .some(nil))
        patch.activityCaloriesSource = .some(nil)

        let data = try JSONEncoder().encode(patch)
        let json = try #require(JSONSerialization.jsonObject(with: data) as? [String: Any])

        #expect(json.keys.contains("activityCaloriesSource"))
        #expect(json["activityCaloriesSource"] is NSNull)
    }

    @Test("DayPropertiesPatch omits an untouched activity source")
    func dayPropertiesPatchOmitsUntouchedActivitySource() throws {
        let patch = DayPropertiesPatch(activityCalories: .some(400))

        let data = try JSONEncoder().encode(patch)
        let json = try #require(JSONSerialization.jsonObject(with: data) as? [String: Any])

        #expect(json["activityCalories"] as? Int == 400)
        #expect(json["activityCaloriesSource"] == nil)
    }

    @Test("DayPropertiesPatch round-trips an apple_health source")
    func dayPropertiesPatchRoundTripsActivitySource() throws {
        let patch = DayPropertiesPatch(
            activityCalories: .some(400),
            activityCaloriesSource: .some("apple_health")
        )

        let data = try JSONEncoder().encode(patch)
        let decoded = try JSONDecoder().decode(DayPropertiesPatch.self, from: data)

        // activityCalories/activityCaloriesSource are double optionals
        // (`Int??`/`String??`) — one #require unwraps "the key was present",
        // a second unwraps "the value wasn't JSON null".
        let outerCalories = try #require(decoded.activityCalories)
        let calories = try #require(outerCalories)
        let outerSource = try #require(decoded.activityCaloriesSource)
        let source = try #require(outerSource)
        #expect(calories == 400)
        #expect(source == "apple_health")
    }
}

@Suite("AppLocale Tests")
struct AppLocaleTests {
    @Test("AppLocale display names")
    func localeDisplayNames() {
        #expect(AppLocale.en.displayName == "English")
        #expect(AppLocale.de.displayName == "Deutsch")
    }

    @Test("AppLocale all cases")
    func localeAllCases() {
        #expect(AppLocale.allCases.count == 2)
    }

    @Test("AppLocale raw values")
    func localeRawValues() {
        #expect(AppLocale.en.rawValue == "en")
        #expect(AppLocale.de.rawValue == "de")
    }
}

@Suite("FavoriteMealTimeframe Tests")
struct FavoriteMealTimeframeTests {
    @Test("FavoriteMealTimeframe round-trip encoding")
    func timeframeRoundTrip() throws {
        let timeframe = FavoriteMealTimeframe(
            mealType: "breakfast",
            startTime: "06:00",
            endTime: "10:00"
        )

        let data = try JSONEncoder().encode(timeframe)
        let decoded = try JSONDecoder().decode(FavoriteMealTimeframe.self, from: data)

        #expect(decoded.mealType == "breakfast")
        #expect(decoded.startTime == "06:00")
        #expect(decoded.endTime == "10:00")
    }
}

@Suite("MealType Model Tests")
struct MealTypeModelTests {
    @Test("MealType round-trip encoding")
    func mealTypeRoundTrip() throws {
        let mealType = MealType(
            id: "mt1", userId: "u1", name: "Pre-Workout",
            sortOrder: 4, createdAt: "2026-03-12T10:00:00Z"
        )

        let data = try JSONEncoder().encode(mealType)
        let decoded = try JSONDecoder().decode(MealType.self, from: data)

        #expect(decoded.id == "mt1")
        #expect(decoded.name == "Pre-Workout")
        #expect(decoded.sortOrder == 4)
    }
}

// MARK: - Test Helpers

private func makeFood(
    id: String = "1",
    name: String = "Test Food",
    calories: Double = 100,
    protein: Double = 5,
    carbs: Double = 15,
    fat: Double = 3,
    fiber: Double = 2
) -> Food {
    Food(
        id: id, userId: "u1", name: name, brand: nil,
        servingSize: 100, servingUnit: .g,
        calories: calories, protein: protein, carbs: carbs, fat: fat, fiber: fiber,
        saturatedFat: nil, monounsaturatedFat: nil, polyunsaturatedFat: nil,
        transFat: nil, cholesterol: nil, omega3: nil, omega6: nil,
        sugar: nil, addedSugars: nil, sugarAlcohols: nil, starch: nil,
        sodium: nil, potassium: nil, calcium: nil, iron: nil,
        magnesium: nil, phosphorus: nil, zinc: nil, copper: nil,
        manganese: nil, selenium: nil, iodine: nil, fluoride: nil,
        chromium: nil, molybdenum: nil, chloride: nil,
        vitaminA: nil, vitaminC: nil, vitaminD: nil, vitaminE: nil,
        vitaminK: nil, vitaminB1: nil, vitaminB2: nil, vitaminB3: nil,
        vitaminB5: nil, vitaminB6: nil, vitaminB7: nil, vitaminB9: nil,
        vitaminB12: nil, caffeine: nil, alcohol: nil, water: nil, salt: nil,
        barcode: nil, isFavorite: false, nutriScore: nil, novaGroup: nil,
        additives: nil, ingredientsText: nil, imageUrl: nil, labels: nil,
        createdAt: nil, updatedAt: nil
    )
}

/// Entry as it arrives from GET /api/entries: flat per-serving macros, no `date`.
private func makeListEntry(
    id: String = "e1",
    mealType: String = "lunch",
    foodId: String? = "f1",
    recipeId: String? = nil,
    foodName: String? = "Test Food",
    calories: Double? = 100,
    protein: Double? = 5,
    carbs: Double? = 15,
    fat: Double? = 3,
    fiber: Double? = 2,
    servings: Double = 1
) -> Entry {
    Entry(
        id: id, mealType: mealType, servings: servings, notes: nil,
        foodId: foodId, recipeId: recipeId,
        quickName: nil, quickCalories: nil,
        quickProtein: nil, quickCarbs: nil, quickFat: nil, quickFiber: nil, quickNutrients: nil,
        foodName: foodName, calories: calories, protein: protein,
        carbs: carbs, fat: fat, fiber: fiber,
        servingSize: nil, servingUnit: nil,
        date: nil, eatenAt: nil, createdAt: nil, updatedAt: nil
    )
}
