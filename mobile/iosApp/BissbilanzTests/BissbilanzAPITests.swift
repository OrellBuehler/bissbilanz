@testable import Bissbilanz
import Foundation
import Testing

struct APIErrorTests {
    @Test("Idempotency retries honor Retry-After seconds and HTTP dates")
    func inProgressRetryDelay() {
        #expect(AiTaskRequestInProgress.retryDelay(header: "10") == 10)
        #expect(AiTaskRequestInProgress.retryDelay(header: nil) == 60)
        #expect(AiTaskRequestInProgress.retryDelay(header: "invalid") == 60)
        #expect(AiTaskRequestInProgress.retryDelay(header: "-1") == 1)
        #expect(AiTaskRequestInProgress.retryDelay(header: "nan") == 60)
        #expect(AiTaskRequestInProgress.retryDelay(
            header: "Thu, 01 Jan 1970 00:01:00 GMT",
            now: Date(timeIntervalSince1970: 0)
        ) == 60)
    }

    @Test("Unauthorized error description")
    func unauthorizedDescription() {
        let error = APIError.unauthorized
        #expect(error.errorDescription == "Not authenticated")
    }

    @Test("Not found error description")
    func notFoundDescription() {
        let error = APIError.notFound
        #expect(error.errorDescription == "Not found")
    }

    @Test("Bad request with message")
    func badRequestWithMessage() {
        let error = APIError.badRequest("Invalid field")
        #expect(error.errorDescription == "Invalid field")
    }

    @Test("Bad request without message uses default")
    func badRequestNoMessage() {
        let error = APIError.badRequest(nil)
        #expect(error.errorDescription == "Bad request")
    }

    @Test("Server error with code and message")
    func serverErrorWithMessage() {
        let error = APIError.serverError(503, "Service unavailable")
        #expect(error.errorDescription == "Service unavailable")
    }

    @Test("Server error without message uses code")
    func serverErrorNoMessage() {
        let error = APIError.serverError(500, nil)
        #expect(error.errorDescription == "Server error (500)")
    }

    @Test("Network error wraps underlying error")
    func networkErrorDescription() {
        let urlError = URLError(.notConnectedToInternet)
        let error = APIError.networkError(urlError)
        #expect(error.errorDescription != nil)
    }

    @Test("Decoding error wraps underlying error")
    func decodingErrorDescription() throws {
        let json = "{}".data(using: .utf8)!
        let decodingError: any Error
        do {
            _ = try JSONDecoder().decode(FoodResponse.self, from: json)
            Issue.record("Expected decoding to fail")
            return
        } catch {
            decodingError = error
        }
        let apiError = APIError.decodingError(decodingError, statusCode: 200, body: "{}")
        #expect(apiError.errorDescription?.starts(with: "Failed to parse response") == true)
    }
}

struct APIRequestBuildingTests {
    @Test("GET request with query params builds correct URL")
    func getWithQueryParams() throws {
        var components = try #require(URLComponents(string: "https://example.com/api/foods"))
        components.queryItems = ["search": "apple", "limit": "10"].map {
            URLQueryItem(name: $0.key, value: $0.value)
        }
        let url = try #require(components.url)

        #expect(url.absoluteString.contains("search=apple"))
        #expect(url.absoluteString.contains("limit=10"))
    }

    @Test("POST request body encoding")
    func postBodyEncoding() throws {
        let entry = EntryCreate(
            foodId: "food-1",
            mealType: "lunch",
            servings: 1.5,
            date: "2026-03-12",
            eatenAt: "12:30"
        )

        let data = try JSONEncoder().encode(entry)
        let json = try #require(JSONSerialization.jsonObject(with: data) as? [String: Any])

        #expect(json["foodId"] as? String == "food-1")
        #expect(json["mealType"] as? String == "lunch")
        #expect(json["servings"] as? Double == 1.5)
        #expect(json["date"] as? String == "2026-03-12")
        #expect(json["eatenAt"] as? String == "12:30")
        #expect(json["recipeId"] == nil)
        #expect(json["quickName"] == nil)
        #expect(json["quickNutrients"] == nil)
    }

    @Test("Quick entry POST body encodes quickNutrients")
    func quickEntryCreateNutrientsEncoding() throws {
        let entry = EntryCreate(
            mealType: "snacks",
            servings: 1,
            date: "2026-03-12",
            quickName: "Energy Bar",
            quickCalories: 250,
            quickNutrients: ["saturatedFat": 3.5, "sodium": 120]
        )

        let data = try JSONEncoder().encode(entry)
        let json = try #require(JSONSerialization.jsonObject(with: data) as? [String: Any])

        let quickNutrients = try #require(json["quickNutrients"] as? [String: Any])
        #expect(quickNutrients["saturatedFat"] as? Double == 3.5)
        #expect(quickNutrients["sodium"] as? Double == 120)
    }

    @Test("Recipe create body encoding")
    func recipeCreateEncoding() throws {
        let recipe = RecipeCreate(
            name: "Oatmeal Bowl",
            totalServings: 2,
            ingredients: [
                RecipeIngredientInput(foodId: "f1", quantity: 80, servingUnit: .g),
                RecipeIngredientInput(foodId: "f2", quantity: 200, servingUnit: .ml),
            ],
            isFavorite: true
        )

        let data = try JSONEncoder().encode(recipe)
        let json = try #require(JSONSerialization.jsonObject(with: data) as? [String: Any])

        #expect(json["name"] as? String == "Oatmeal Bowl")
        #expect(json["totalServings"] as? Double == 2)
        #expect(json["isFavorite"] as? Bool == true)

        let ingredients = try #require(json["ingredients"] as? [[String: Any]])
        #expect(ingredients.count == 2)
        #expect(ingredients[0]["foodId"] as? String == "f1")
        #expect(ingredients[0]["quantity"] as? Double == 80)
        #expect(ingredients[0]["servingUnit"] as? String == "g")
    }

    @Test("Supplement create body encoding with schedule")
    func supplementCreateEncoding() throws {
        let supplement = SupplementCreate(
            name: "Vitamin D",
            scheduleType: .daily,
            timeOfDay: "morning",
            ingredients: [
                SupplementIngredientInput(
                    foodId: nil,
                    food: SupplementBackingFoodInput(
                        name: "Vitamin D3",
                        servingSize: 1,
                        servingUnit: "g",
                        calories: 0,
                        protein: 0,
                        carbs: 0,
                        fat: 0,
                        fiber: 0,
                        ingredientsText: "4000 IU"
                    ),
                    servings: 1,
                    sortOrder: 0
                ),
            ]
        )

        let data = try JSONEncoder().encode(supplement)
        let json = try #require(JSONSerialization.jsonObject(with: data) as? [String: Any])

        #expect(json["name"] as? String == "Vitamin D")
        #expect(json["scheduleType"] as? String == "daily")
        #expect(json["timeOfDay"] as? String == "morning")
        let ingredients = try #require(json["ingredients"] as? [[String: Any]])
        #expect(ingredients.count == 1)
        let food = try #require(ingredients[0]["food"] as? [String: Any])
        #expect(food["name"] as? String == "Vitamin D3")
        #expect(food["ingredientsText"] as? String == "4000 IU")
    }

    @Test("Supplement create with specific days schedule")
    func supplementSpecificDaysEncoding() throws {
        let supplement = SupplementCreate(
            name: "Iron",
            scheduleType: .specificDays,
            scheduleDays: [1, 3, 5],
            ingredients: [
                SupplementIngredientInput(
                    foodId: "00000000-0000-4000-8000-000000000001",
                    food: nil,
                    servings: 1,
                    sortOrder: 0
                ),
            ]
        )

        let data = try JSONEncoder().encode(supplement)
        let json = try #require(JSONSerialization.jsonObject(with: data) as? [String: Any])

        #expect(json["scheduleType"] as? String == "specific_days")
        #expect(json["scheduleDays"] as? [Int] == [1, 3, 5])
    }

    @Test("Weight update partial encoding")
    func weightUpdatePartialEncoding() throws {
        let update = WeightUpdate(weightKg: 74.2)

        let data = try JSONEncoder().encode(update)
        let json = try #require(JSONSerialization.jsonObject(with: data) as? [String: Any])

        #expect(json["weightKg"] as? Double == 74.2)
        #expect(json["entryDate"] == nil)
        #expect(json["notes"] == nil)
    }

    @Test("Entry update partial encoding")
    func entryUpdatePartialEncoding() throws {
        let update = EntryUpdate(mealType: "dinner", servings: 2.0)

        let data = try JSONEncoder().encode(update)
        let json = try #require(JSONSerialization.jsonObject(with: data) as? [String: Any])

        #expect(json["mealType"] as? String == "dinner")
        #expect(json["servings"] as? Double == 2.0)
        #expect(json["date"] == nil)
        #expect(json["notes"] == nil)
    }

    @Test("Entry update encodes a changed date")
    func entryUpdateDateEncoding() throws {
        let update = EntryUpdate(mealType: "dinner", servings: 1.0, date: "2026-06-05", eatenAt: "2026-06-05T18:30:00Z")

        let data = try JSONEncoder().encode(update)
        let json = try #require(JSONSerialization.jsonObject(with: data) as? [String: Any])

        #expect(json["date"] as? String == "2026-06-05")
        #expect(json["eatenAt"] as? String == "2026-06-05T18:30:00Z")
    }

    @Test("Preferences update partial encoding")
    func preferencesUpdateEncoding() throws {
        let update = PreferencesUpdate(
            showWeightWidget: false,
            visibleNutrients: ["sugar", "sodium", "vitaminC"]
        )

        let data = try JSONEncoder().encode(update)
        let json = try #require(JSONSerialization.jsonObject(with: data) as? [String: Any])

        #expect(json["showWeightWidget"] as? Bool == false)
        #expect(json["visibleNutrients"] as? [String] == ["sugar", "sodium", "vitaminC"])
        #expect(json["showChartWidget"] == nil)
    }

    @Test("Meal type create encodes name and sortOrder")
    func mealTypeCreateEncoding() throws {
        let request = MealTypeCreate(name: "Second Breakfast", sortOrder: 5)

        let data = try JSONEncoder().encode(request)
        let json = try #require(JSONSerialization.jsonObject(with: data) as? [String: Any])

        #expect(json["name"] as? String == "Second Breakfast")
        #expect(json["sortOrder"] as? Int == 5)
    }

    @Test("DayProperties set encodes camelCase with date in body")
    func dayPropertiesSetEncoding() throws {
        let props = DayPropertiesSet(date: "2026-06-28", isFastingDay: true)

        let data = try JSONEncoder().encode(props)
        let json = try #require(JSONSerialization.jsonObject(with: data) as? [String: Any])

        #expect(json["date"] as? String == "2026-06-28")
        #expect(json["isFastingDay"] as? Bool == true)
        #expect(json["is_fasting_day"] == nil)
    }

    // description/mealType/eatenAt are double optionals on AiTaskUpdate so a
    // cleared field reaches the server as an explicit JSON null rather than
    // being silently dropped by JSONEncoder — see the EntryUpdate/WeightUpdate
    // rationale.

    @Test("AI task update partial encoding omits untouched fields")
    func aiTaskUpdatePartialEncoding() throws {
        var update = AiTaskUpdate()
        update.date = "2026-06-05"
        update.photoUrls = ["/uploads/a1.webp", "/uploads/a2.webp"]

        let data = try JSONEncoder().encode(update)
        let json = try #require(JSONSerialization.jsonObject(with: data) as? [String: Any])

        #expect(json["date"] as? String == "2026-06-05")
        #expect(json["photoUrls"] as? [String] == ["/uploads/a1.webp", "/uploads/a2.webp"])
        #expect(json["status"] == nil)
        #expect(json["description"] == nil)
        #expect(json["mealType"] == nil)
        #expect(json["eatenAt"] == nil)
    }

    @Test("AI task update encodes a changed meal type and eaten time")
    func aiTaskUpdateSetsMealTypeAndEatenAt() throws {
        var update = AiTaskUpdate()
        update.mealType = .some("Dinner")
        update.eatenAt = .some("2026-06-05T18:30:00Z")

        let data = try JSONEncoder().encode(update)
        let json = try #require(JSONSerialization.jsonObject(with: data) as? [String: Any])

        #expect(json["mealType"] as? String == "Dinner")
        #expect(json["eatenAt"] as? String == "2026-06-05T18:30:00Z")
    }

    @Test("AI task update encodes an explicit null for a cleared meal type")
    func aiTaskUpdateExplicitNullMealType() throws {
        var update = AiTaskUpdate()
        update.mealType = .some(nil)

        let data = try JSONEncoder().encode(update)
        let json = try #require(JSONSerialization.jsonObject(with: data) as? [String: Any])

        #expect(json.keys.contains("mealType"))
        #expect(json["mealType"] is NSNull)
    }

    @Test("AI task update encodes an explicit null for a cleared eaten time")
    func aiTaskUpdateExplicitNullEatenAt() throws {
        var update = AiTaskUpdate()
        update.eatenAt = .some(nil)

        let data = try JSONEncoder().encode(update)
        let json = try #require(JSONSerialization.jsonObject(with: data) as? [String: Any])

        #expect(json.keys.contains("eatenAt"))
        #expect(json["eatenAt"] is NSNull)
    }

    @Test("AI task update encodes an explicit null for a cleared description")
    func aiTaskUpdateExplicitNullDescription() throws {
        var update = AiTaskUpdate()
        update.description = .some(nil)

        let data = try JSONEncoder().encode(update)
        let json = try #require(JSONSerialization.jsonObject(with: data) as? [String: Any])

        #expect(json.keys.contains("description"))
        #expect(json["description"] is NSNull)
    }
}

struct APIResponseDecodingTests {
    @Test("Food response decodes from JSON")
    func foodResponseDecoding() throws {
        let json = """
        {
            "food": {
                "id": "f1",
                "userId": "u1",
                "name": "Apple",
                "brand": "Organic",
                "servingSize": 182,
                "servingUnit": "g",
                "calories": 95,
                "protein": 0.5,
                "carbs": 25.1,
                "fat": 0.3,
                "fiber": 4.4,
                "sugar": 18.9,
                "vitaminC": 8.4,
                "barcode": "012345678901",
                "isFavorite": true,
                "nutriScore": "a",
                "novaGroup": 1,
                "additives": [],
                "createdAt": "2026-01-15T10:00:00Z",
                "updatedAt": "2026-01-15T10:00:00Z"
            }
        }
        """.data(using: .utf8)!

        let response = try JSONDecoder().decode(FoodResponse.self, from: json)
        #expect(response.food.id == "f1")
        #expect(response.food.name == "Apple")
        #expect(response.food.brand == "Organic")
        #expect(response.food.servingSize == 182)
        #expect(response.food.servingUnit == .g)
        #expect(response.food.calories == 95)
        #expect(response.food.sugar == 18.9)
        #expect(response.food.vitaminC == 8.4)
        #expect(response.food.barcode == "012345678901")
        #expect(response.food.isFavorite == true)
        #expect(response.food.nutriScore == "a")
        #expect(response.food.novaGroup == 1)
    }

    @Test("Foods response decodes array")
    func foodsResponseDecoding() throws {
        let json = """
        {
            "foods": [
                {
                    "id": "f1", "userId": "u1", "name": "Apple", "servingSize": 100, "servingUnit": "g",
                    "calories": 52, "protein": 0.3, "carbs": 13.8, "fat": 0.2, "fiber": 2.4,
                    "isFavorite": false
                },
                {
                    "id": "f2", "userId": "u1", "name": "Banana", "servingSize": 118, "servingUnit": "g",
                    "calories": 89, "protein": 1.1, "carbs": 22.8, "fat": 0.3, "fiber": 2.6,
                    "isFavorite": true
                }
            ]
        }
        """.data(using: .utf8)!

        let response = try JSONDecoder().decode(FoodsResponse.self, from: json)
        #expect(response.foods.count == 2)
        #expect(response.foods[0].name == "Apple")
        #expect(response.foods[1].name == "Banana")
        #expect(response.foods[1].isFavorite == true)
    }

    @Test("Entries list response decodes flat food item")
    func entryWithFoodDecoding() throws {
        let json = """
        {
            "entries": [{
                "id": "e1",
                "mealType": "breakfast",
                "servings": 1.5,
                "notes": null,
                "foodId": "f1",
                "recipeId": null,
                "quickName": null, "quickCalories": null, "quickProtein": null,
                "quickCarbs": null, "quickFat": null, "quickFiber": null,
                "foodName": "Oats",
                "calories": 150, "protein": 5, "carbs": 27, "fat": 2.5, "fiber": 4,
                "eatenAt": "2026-03-12T08:00:00.000Z",
                "servingSize": 40, "servingUnit": "g"
            }],
            "total": 1
        }
        """.data(using: .utf8)!

        let response = try JSONDecoder().decode(EntriesResponse.self, from: json)
        let entry = try #require(response.entries.first)
        #expect(entry.id == "e1")
        #expect(entry.servings == 1.5)
        #expect(entry.displayName == "Oats")
        #expect(entry.totalCalories == 225) // 150 * 1.5
    }

    @Test("Entries list response decodes recipe item with resolved macros")
    func entryWithRecipeDecoding() throws {
        let json = """
        {
            "entries": [{
                "id": "e2",
                "mealType": "lunch",
                "servings": 1,
                "notes": null,
                "foodId": null,
                "recipeId": "r1",
                "quickName": null, "quickCalories": null, "quickProtein": null,
                "quickCarbs": null, "quickFat": null, "quickFiber": null,
                "foodName": "Pasta",
                "calories": 450, "protein": 15, "carbs": 60, "fat": 12, "fiber": 3,
                "eatenAt": "2026-03-12T12:00:00.000Z",
                "servingSize": null, "servingUnit": null
            }],
            "total": 1
        }
        """.data(using: .utf8)!

        let response = try JSONDecoder().decode(EntriesResponse.self, from: json)
        let entry = try #require(response.entries.first)
        #expect(entry.recipeId == "r1")
        #expect(entry.displayName == "Pasta")
        #expect(entry.totalCalories == 450)
    }

    @Test("Quick entry POST response decodes without resolved macros")
    func quickEntryDecoding() throws {
        let json = """
        {
            "entry": {
                "id": "e3",
                "userId": "u1",
                "date": "2026-03-12",
                "mealType": "snacks",
                "servings": 1,
                "quickName": "Energy Bar",
                "quickCalories": 250,
                "quickProtein": 10,
                "quickCarbs": 35,
                "quickFat": 8,
                "quickFiber": 2,
                "quickNutrients": {"saturatedFat": 3.5, "sodium": 120}
            }
        }
        """.data(using: .utf8)!

        let response = try JSONDecoder().decode(EntryResponse.self, from: json)
        #expect(response.entry.quickName == "Energy Bar")
        #expect(response.entry.displayName == "Energy Bar")
        #expect(response.entry.totalCalories == 250)
        #expect(response.entry.date == "2026-03-12")
        #expect(response.entry.calories == nil)
        #expect(response.entry.quickNutrients?["saturatedFat"] == 3.5)
        #expect(response.entry.quickNutrients?["sodium"] == 120)
    }

    @Test("Quick entry response decodes with null quickNutrients")
    func quickEntryNullNutrientsDecoding() throws {
        let json = """
        {
            "entry": {
                "id": "e4",
                "userId": "u1",
                "date": "2026-03-12",
                "mealType": "snacks",
                "servings": 1,
                "quickName": "Cracker",
                "quickCalories": 100,
                "quickProtein": 2,
                "quickCarbs": 20,
                "quickFat": 1,
                "quickFiber": 1,
                "quickNutrients": null
            }
        }
        """.data(using: .utf8)!

        let response = try JSONDecoder().decode(EntryResponse.self, from: json)
        #expect(response.entry.quickNutrients == nil)
    }

    @Test("Goals response with null goals decodes")
    func nullGoalsDecoding() throws {
        let json = """
        {"goals": null}
        """.data(using: .utf8)!

        let response = try JSONDecoder().decode(GoalsResponse.self, from: json)
        #expect(response.goals == nil)
    }

    @Test("Weight stats project a linear trend from local entries")
    func weightStatsComputed() throws {
        // 1 kg lost per 10 days, perfectly linear.
        let entries = (0 ..< 10).map { i in
            WeightEntry(
                id: "w\(i)", userId: "u1", weightKg: 80.0 - Double(i) * 0.1,
                entryDate: String(format: "2026-06-%02d", i + 1),
                loggedAt: nil, notes: nil, createdAt: nil, updatedAt: nil
            )
        }

        let stats = try #require(WeightStats.computed(from: entries))
        #expect(stats.projected14d == 77.7) // 79.1 on day 9 → -1.4 over 14 days
        #expect(stats.projected30d == 76.1)
        #expect(stats.projected60d == 73.1)
    }

    @Test("Weight stats need at least three dated entries")
    func weightStatsInsufficientData() {
        let entries = [
            WeightEntry(
                id: "w1", userId: "u1", weightKg: 80,
                entryDate: "2026-06-01",
                loggedAt: nil, notes: nil, createdAt: nil, updatedAt: nil
            ),
            WeightEntry(
                id: "w2", userId: "u1", weightKg: 79.5,
                entryDate: "2026-06-05",
                loggedAt: nil, notes: nil, createdAt: nil, updatedAt: nil
            ),
        ]

        #expect(WeightStats.computed(from: entries) == nil)
        #expect(WeightStats.computed(from: []) == nil)
    }

    @Test("Streaks response decodes")
    func streaksDecoding() throws {
        let json = """
        {"currentStreak": 14, "longestStreak": 45}
        """.data(using: .utf8)!

        let response = try JSONDecoder().decode(StreaksResponse.self, from: json)
        #expect(response.currentStreak == 14)
        #expect(response.longestStreak == 45)
    }

    @Test("Supplement checklist response decodes")
    func supplementChecklistDecoding() throws {
        let json = """
        {
            "checklist": [
                {
                    "supplement": {
                        "id": "s1", "userId": "u1", "name": "Vitamin D",
                        "scheduleType": "daily", "isActive": true, "sortOrder": 0,
                        "ingredients": []
                    },
                    "taken": true,
                    "takenAt": "2026-03-12T08:00:00Z"
                },
                {
                    "supplement": {
                        "id": "s2", "userId": "u1", "name": "Omega-3",
                        "scheduleType": "daily", "isActive": true, "sortOrder": 1,
                        "ingredients": []
                    },
                    "taken": false,
                    "takenAt": null
                }
            ]
        }
        """.data(using: .utf8)!

        let response = try JSONDecoder().decode(SupplementChecklistResponse.self, from: json)
        #expect(response.checklist.count == 2)
        #expect(response.checklist[0].supplement.name == "Vitamin D")
        #expect(response.checklist[0].taken == true)
        #expect(response.checklist[0].takenAt == "2026-03-12T08:00:00Z")
        #expect(response.checklist[1].taken == false)
        #expect(response.checklist[1].takenAt == nil)
    }

    @Test("DayProperties response decodes the server's camelCase wire shape")
    func dayPropertiesDecoding() throws {
        // Matches the actual server body: { properties: { date, isFastingDay } }
        // — camelCase, no userId.
        let json = """
        {
            "properties": {
                "date": "2026-03-12",
                "isFastingDay": true
            }
        }
        """.data(using: .utf8)!

        let response = try JSONDecoder().decode(DayPropertiesResponse.self, from: json)
        #expect(response.properties?.isFastingDay == true)
        #expect(response.properties?.date == "2026-03-12")
    }

    @Test("DayProperties response with null properties")
    func dayPropertiesNullDecoding() throws {
        let json = """
        {"properties": null}
        """.data(using: .utf8)!

        let response = try JSONDecoder().decode(DayPropertiesResponse.self, from: json)
        #expect(response.properties == nil)
    }

    @Test("Maintenance response decodes")
    func maintenanceResponseDecoding() throws {
        let json = """
        {
            "maintenanceCalories": 2350,
            "avgDailyCalories": 2100,
            "dailyDeficitSurplus": -250,
            "weightChange": -2.1,
            "startWeight": 78.5,
            "endWeight": 76.4,
            "totalDays": 60,
            "weightEntryCount": 45,
            "foodEntryDays": 55,
            "coveragePercent": 91.7,
            "fatChange": -1.5,
            "muscleChange": -0.6
        }
        """.data(using: .utf8)!

        let response = try JSONDecoder().decode(MaintenanceResponse.self, from: json)
        #expect(response.maintenanceCalories == 2350)
        #expect(response.avgDailyCalories == 2100)
        #expect(response.dailyDeficitSurplus == -250)
        #expect(response.weightChange == -2.1)
        #expect(response.coveragePercent == 91.7)
        #expect(response.fatChange == -1.5)
        #expect(response.muscleChange == -0.6)
        #expect(response.rangeLow == nil)
        #expect(response.rangeHigh == nil)
    }

    @Test("Maintenance response decodes its likely range, null without enough weigh-ins")
    func maintenanceRangeDecoding() throws {
        func decode(low: Any, high: Any) throws -> MaintenanceResponse {
            try JSONPatch.decode(MaintenanceResponse.self, from: [
                "maintenanceCalories": 2350,
                "rangeLow": low,
                "rangeHigh": high,
                "avgDailyCalories": 2100,
                "dailyDeficitSurplus": -250,
                "weightChange": -2.1,
                "startWeight": 78.5,
                "endWeight": 76.4,
                "totalDays": 60,
                "weightEntryCount": 45,
                "foodEntryDays": 55,
                "coveragePercent": 91.7,
                "fatChange": -1.5,
                "muscleChange": -0.6,
            ])
        }

        let ranged = try decode(low: 2150, high: 2550)
        #expect(ranged.rangeLow == 2150)
        #expect(ranged.rangeHigh == 2550)

        let unranged = try decode(low: NSNull(), high: NSNull())
        #expect(unranged.rangeLow == nil)
        #expect(unranged.rangeHigh == nil)
    }

    @Test("Favorites response with recipes decodes")
    func favoritesResponseDecoding() throws {
        let json = """
        {
            "foods": [
                {
                    "id": "f1", "userId": "u1", "name": "Greek Yogurt", "servingSize": 170, "servingUnit": "g",
                    "calories": 100, "protein": 17, "carbs": 6, "fat": 0.7, "fiber": 0,
                    "isFavorite": true
                }
            ],
            "recipes": [
                {
                    "id": "r1", "userId": "u1", "name": "Smoothie", "totalServings": 1,
                    "isFavorite": true, "calories": 280, "protein": 15, "carbs": 45, "fat": 5, "fiber": 6
                }
            ]
        }
        """.data(using: .utf8)!

        let response = try JSONDecoder().decode(FavoritesResponse.self, from: json)
        #expect(response.foods?.count == 1)
        #expect(response.foods?[0].name == "Greek Yogurt")
        #expect(response.recipes?.count == 1)
        #expect(response.recipes?[0].name == "Smoothie")
    }

    @Test("Top foods response decodes")
    func topFoodsDecoding() throws {
        let json = """
        {
            "data": [
                {
                    "foodId": "f1", "foodName": "Rice",
                    "count": 12, "calories": 1560, "protein": 32.4,
                    "carbs": 336, "fat": 3.6, "fiber": 4.8
                },
                {
                    "recipeId": "r1", "foodName": "Chicken Stir Fry",
                    "count": 8, "calories": 3600, "protein": 240,
                    "carbs": 160, "fat": 96, "fiber": 24
                }
            ]
        }
        """.data(using: .utf8)!

        let response = try JSONDecoder().decode(TopFoodsResponse.self, from: json)
        #expect(response.data.count == 2)
        #expect(response.data[0].id == "f1")
        #expect(response.data[1].id == "r1")
        #expect(response.data[0].count == 12)
    }

    @Test("Calendar response decodes")
    func calendarDecoding() throws {
        // Mirrors the real GET /api/stats/calendar payload: a date-keyed map,
        // not an array — the array shape was an invented contract that made
        // the calendar silently empty.
        let json = """
        {
            "days": {
                "2026-03-01": {"calories": 2100, "hasEntries": true},
                "2026-03-02": {"calories": 1800, "hasEntries": true}
            }
        }
        """.data(using: .utf8)!

        let response = try JSONDecoder().decode(CalendarResponse.self, from: json)
        #expect(response.days.count == 2)
        #expect(response.days["2026-03-01"]?.calories == 2100)
        #expect(response.days["2026-03-02"]?.hasEntries == true)
    }

    @Test("Meal breakdown response decodes")
    func mealBreakdownDecoding() throws {
        let json = """
        {
            "data": [
                {"mealType": "breakfast", "calories": 450, "protein": 25, "carbs": 55, "fat": 15, "fiber": 8},
                {"mealType": "lunch", "calories": 650, "protein": 35, "carbs": 70, "fat": 22, "fiber": 10}
            ]
        }
        """.data(using: .utf8)!

        let response = try JSONDecoder().decode(MealBreakdownResponse.self, from: json)
        #expect(response.data.count == 2)
        #expect(response.data[0].mealType == "breakfast")
        #expect(response.data[0].calories == 450)
    }

    @Test("Supplement with ingredients decodes")
    func supplementWithIngredientsDecoding() throws {
        let json = """
        {
            "supplement": {
                "id": "s1", "userId": "u1", "name": "Multivitamin",
                "scheduleType": "daily", "isActive": true, "sortOrder": 0,
                "timeOfDay": "morning",
                "ingredients": [
                    {
                        "id": "i1", "supplementId": "s1", "foodId": "f1",
                        "servings": 1, "sortOrder": 0,
                        "food": {
                            "id": "f1", "name": "Vitamin A", "brand": null, "kind": "supplement",
                            "servingSize": 1, "servingUnit": "piece",
                            "calories": 0, "protein": 0, "carbs": 0, "fat": 0, "fiber": 0,
                            "ingredientsText": null
                        }
                    },
                    {
                        "id": "i2", "supplementId": "s1", "foodId": "f2",
                        "servings": 2, "sortOrder": 1,
                        "food": {
                            "id": "f2", "name": "Vitamin C", "brand": null, "kind": "supplement",
                            "servingSize": 1, "servingUnit": "piece",
                            "calories": 0, "protein": 0, "carbs": 0, "fat": 0, "fiber": 0,
                            "ingredientsText": null
                        }
                    }
                ]
            }
        }
        """.data(using: .utf8)!

        let response = try JSONDecoder().decode(SupplementResponse.self, from: json)
        #expect(response.supplement.name == "Multivitamin")
        #expect(response.supplement.timeOfDay == "morning")
        #expect(response.supplement.ingredients.count == 2)
        #expect(response.supplement.ingredients[0].food.name == "Vitamin A")
        #expect(response.supplement.ingredients[1].servings == 2)
    }

    @Test("Supplement history response decodes")
    func supplementHistoryDecoding() throws {
        let json = """
        {
            "history": [
                {
                    "supplementId": "s1",
                    "supplementName": "Vitamin D",
                    "date": "2026-03-12",
                    "takenAt": "2026-03-12T08:00:00Z"
                }
            ]
        }
        """.data(using: .utf8)!

        let response = try JSONDecoder().decode(SupplementHistoryResponse.self, from: json)
        #expect(response.history.count == 1)
        #expect(response.history[0].date == "2026-03-12")
        #expect(response.history[0].supplementName == "Vitamin D")
        #expect(response.history[0].id == "s1-2026-03-12")
    }

    @Test("Recipe with ingredients decodes")
    func recipeWithIngredientsDecoding() throws {
        let json = """
        {
            "recipe": {
                "id": "r1", "userId": "u1", "name": "Oatmeal Bowl",
                "totalServings": 2, "isFavorite": false,
                "calories": 350, "protein": 12, "carbs": 55, "fat": 8, "fiber": 7,
                "ingredients": [
                    {
                        "id": "ri1", "recipeId": "r1", "foodId": "f1",
                        "quantity": 80, "servingUnit": "g", "sortOrder": 0,
                        "food": {
                            "id": "f1", "userId": "u1", "name": "Rolled Oats",
                            "servingSize": 40, "servingUnit": "g",
                            "calories": 150, "protein": 5, "carbs": 27, "fat": 2.5, "fiber": 4,
                            "isFavorite": false
                        }
                    }
                ]
            }
        }
        """.data(using: .utf8)!

        let response = try JSONDecoder().decode(RecipeResponse.self, from: json)
        #expect(response.recipe.name == "Oatmeal Bowl")
        #expect(response.recipe.totalServings == 2)
        #expect(response.recipe.ingredients?.count == 1)
        #expect(response.recipe.ingredients?[0].food?.name == "Rolled Oats")
    }

    @Test("Preferences round-trip encoding")
    func preferencesRoundTrip() throws {
        let prefs = Preferences(
            showChartWidget: true,
            showFavoritesWidget: false,
            showSupplementsWidget: true,
            showWeightWidget: true,
            showMealBreakdownWidget: false,
            showTopFoodsWidget: true,
            showSleepWidget: false,
            widgetOrder: ["chart", "weight", "supplements"],
            startPage: "dashboard",
            favoriteTapAction: "instant",
            favoriteMealAssignmentMode: "time_based",
            visibleNutrients: ["sugar", "sodium"],
            locale: "de",
            timeZone: "Europe/Zurich"
        )

        let data = try JSONEncoder().encode(prefs)
        let decoded = try JSONDecoder().decode(Preferences.self, from: data)

        #expect(decoded.showFavoritesWidget == false)
        #expect(decoded.showSleepWidget == false)
        #expect(decoded.widgetOrder == ["chart", "weight", "supplements"])
        #expect(decoded.visibleNutrients == ["sugar", "sodium"])
        #expect(decoded.locale == "de")
    }

    @Test("Preferences decode from the server's wrapped wire shape")
    func preferencesEnvelopeDecoding() throws {
        // The server wraps preferences as { preferences: {...} } and the inner
        // object carries showSleepWidget (NOT showSummary/DayLog/Streak) plus keys
        // iOS doesn't model (mealOrder, favoriteMealTimeframes, updatedAt) — the
        // decode must succeed via the envelope and ignore the extras. This
        // payload also predates showFastingWidget/showDayPropertiesWidget/
        // showRecipeSuggestionsWidget and the split showWater/Activity/NotesWidget
        // — all must default to true rather than fail the whole decode.
        let json = """
        {
            "preferences": {
                "showChartWidget": true,
                "showFavoritesWidget": false,
                "showSupplementsWidget": true,
                "showWeightWidget": true,
                "showMealBreakdownWidget": true,
                "showTopFoodsWidget": true,
                "showSleepWidget": false,
                "widgetOrder": ["chart", "sleep"],
                "mealOrder": ["Breakfast", "Lunch"],
                "startPage": "dashboard",
                "favoriteTapAction": "instant",
                "favoriteMealAssignmentMode": "time_based",
                "visibleNutrients": ["sugar"],
                "locale": null,
                "timeZone": "Europe/Zurich",
                "updatedAt": "2026-06-28T00:00:00.000Z",
                "favoriteMealTimeframes": []
            }
        }
        """.data(using: .utf8)!

        let response = try JSONDecoder().decode(PreferencesResponse.self, from: json)
        #expect(response.preferences.showFavoritesWidget == false)
        #expect(response.preferences.showSleepWidget == false)
        #expect(response.preferences.widgetOrder == ["chart", "sleep"])
        #expect(response.preferences.locale == nil)
        #expect(response.preferences.timeZone == "Europe/Zurich")
        #expect(response.preferences.showFastingWidget == true)
        #expect(response.preferences.showDayPropertiesWidget == true)
        #expect(response.preferences.showWaterWidget == true)
        #expect(response.preferences.showActivityWidget == true)
        #expect(response.preferences.showNotesWidget == true)
        #expect(response.preferences.showRecipeSuggestionsWidget == true)
    }

    @Test("Split day-card toggles fall back to the legacy day-properties toggle")
    func preferencesSplitTogglesFallBackToLegacy() throws {
        func decode(_ extra: String) throws -> Preferences {
            let json = """
            {
                "showChartWidget": true,
                "showFavoritesWidget": true,
                "showSupplementsWidget": true,
                "showWeightWidget": true,
                "showMealBreakdownWidget": true,
                "showTopFoodsWidget": true,
                "showSleepWidget": true,
                \(extra)
                "widgetOrder": [],
                "startPage": "dashboard",
                "favoriteTapAction": "instant",
                "favoriteMealAssignmentMode": "time_based",
                "visibleNutrients": [],
                "locale": null,
                "timeZone": null
            }
            """.data(using: .utf8)!
            return try JSONDecoder().decode(Preferences.self, from: json)
        }

        let legacyOff = try decode(#""showDayPropertiesWidget": false,"#)
        #expect(legacyOff.showWaterWidget == false)
        #expect(legacyOff.showActivityWidget == false)
        #expect(legacyOff.showNotesWidget == false)

        let explicit = try decode(
            #""showDayPropertiesWidget": false, "showWaterWidget": true, "showActivityWidget": false, "showNotesWidget": true,"#
        )
        #expect(explicit.showWaterWidget == true)
        #expect(explicit.showActivityWidget == false)
        #expect(explicit.showNotesWidget == true)
    }

    @Test("Today's big number decodes when sent and stays unset when a cached copy lacks it")
    func preferencesTodayHeroFigureDecoding() throws {
        func decode(_ extra: String) throws -> Preferences {
            let json = """
            {
                "showChartWidget": true,
                "showFavoritesWidget": true,
                "showSupplementsWidget": true,
                "showWeightWidget": true,
                "showMealBreakdownWidget": true,
                "showTopFoodsWidget": true,
                "showSleepWidget": true,
                \(extra)
                "widgetOrder": [],
                "startPage": "dashboard",
                "favoriteTapAction": "instant",
                "favoriteMealAssignmentMode": "time_based",
                "visibleNutrients": [],
                "locale": null,
                "timeZone": null
            }
            """.data(using: .utf8)!
            return try JSONDecoder().decode(Preferences.self, from: json)
        }

        let budget = try decode(#""todayHeroFigure": "budget","#)
        #expect(budget.todayHeroFigure == "budget")
        #expect(TodayHeroFigure(stored: budget.todayHeroFigure) == .budget)

        let future = try decode(#""todayHeroFigure": "zz_future_value","#)
        #expect(future.todayHeroFigure == "zz_future_value")
        #expect(TodayHeroFigure(stored: future.todayHeroFigure) == .remaining)

        let cached = try decode("")
        #expect(cached.todayHeroFigure == nil)
        #expect(TodayHeroFigure(stored: cached.todayHeroFigure) == .remaining)

        let roundTripped = try JSONDecoder().decode(Preferences.self, from: JSONEncoder().encode(budget))
        #expect(roundTripped.todayHeroFigure == "budget")
    }

    @Test("Preferences update sends today's big number only when set")
    func preferencesUpdateTodayHeroFigureEncoding() throws {
        var update = PreferencesUpdate()
        update.todayHeroFigure = "eaten"
        let set = try #require(JSONSerialization.jsonObject(with: JSONEncoder().encode(update)) as? [String: Any])
        #expect(set["todayHeroFigure"] as? String == "eaten")

        let unset = try #require(
            JSONSerialization.jsonObject(with: JSONEncoder().encode(PreferencesUpdate(showWeightWidget: false))) as? [String: Any]
        )
        #expect(unset["todayHeroFigure"] == nil)
    }

    @Test("Reference values decode tolerantly and never cost the rest of the preferences")
    func preferencesNutrientReferencesDecoding() throws {
        func decode(_ extra: String) throws -> Preferences {
            let json = """
            {
                "showChartWidget": false,
                "showFavoritesWidget": true,
                "showSupplementsWidget": true,
                "showWeightWidget": true,
                "showMealBreakdownWidget": true,
                "showTopFoodsWidget": true,
                "showSleepWidget": true,
                \(extra)
                "widgetOrder": [],
                "startPage": "dashboard",
                "favoriteTapAction": "instant",
                "favoriteMealAssignmentMode": "time_based",
                "visibleNutrients": [],
                "locale": null,
                "timeZone": null
            }
            """.data(using: .utf8)!
            return try JSONDecoder().decode(Preferences.self, from: json)
        }

        let swiss = try decode(#""nutrientReferenceSet": "ch", "customNutrientReferences": null,"#)
        #expect(NutrientReferenceSet(stored: swiss.nutrientReferenceSet) == .ch)
        #expect(swiss.customNutrientReferences == nil)

        let custom = try decode(
            #""nutrientReferenceSet": "custom", "customNutrientReferences": {"sodium": 1500, "vitaminD": 20.5},"#
        )
        #expect(NutrientReferenceSet(stored: custom.nutrientReferenceSet) == .custom)
        #expect(custom.customNutrientReferences == ["sodium": 1500, "vitaminD": 20.5])

        let mixed = try decode(
            #""customNutrientReferences": {"sodium": "a lot", "iron": 18, "zinc": null, "calcium": [1]},"#
        )
        #expect(mixed.customNutrientReferences == ["iron": 18])
        #expect(mixed.showChartWidget == false)

        let notAMap = try decode(#""nutrientReferenceSet": 7, "customNutrientReferences": [1500],"#)
        #expect(notAMap.nutrientReferenceSet == nil)
        #expect(notAMap.customNutrientReferences == nil)
        #expect(NutrientReferenceSet(stored: notAMap.nutrientReferenceSet) == .us)
        #expect(notAMap.showChartWidget == false)

        for stored in ["CH", "", "zz_future_value"] {
            let other = try decode(#""nutrientReferenceSet": "\#(stored)","#)
            #expect(other.nutrientReferenceSet == stored)
            #expect(NutrientReferenceSet(stored: other.nutrientReferenceSet) == .us)
        }

        let cached = try decode("")
        #expect(cached.nutrientReferenceSet == nil)
        #expect(cached.customNutrientReferences == nil)
        #expect(NutrientReferenceSet(stored: cached.nutrientReferenceSet) == .us)

        let roundTripped = try JSONDecoder().decode(Preferences.self, from: JSONEncoder().encode(custom))
        #expect(roundTripped.nutrientReferenceSet == "custom")
        #expect(roundTripped.customNutrientReferences == ["sodium": 1500, "vitaminD": 20.5])
    }

    @Test("Preferences update sends the reference set, a whole custom map or null, only when set")
    func preferencesUpdateNutrientReferencesEncoding() throws {
        func json(_ update: PreferencesUpdate) throws -> [String: Any] {
            try #require(JSONSerialization.jsonObject(with: JSONEncoder().encode(update)) as? [String: Any])
        }

        var update = PreferencesUpdate()
        update.nutrientReferenceSet = NutrientReferenceSet.ch.rawValue
        update.customNutrientReferences = .some(["sodium": 1500, "iron": 9])
        let set = try json(update)
        #expect(set["nutrientReferenceSet"] as? String == "ch")
        let map = try #require(set["customNutrientReferences"] as? [String: Double])
        #expect(map == ["sodium": 1500, "iron": 9])

        var cleared = PreferencesUpdate()
        cleared.customNutrientReferences = .some(nil)
        let clearedJSON = try json(cleared)
        #expect(clearedJSON["customNutrientReferences"] is NSNull)
        #expect(clearedJSON["nutrientReferenceSet"] == nil)

        let unset = try json(PreferencesUpdate(showWeightWidget: false))
        #expect(unset["nutrientReferenceSet"] == nil)
        #expect(unset["customNutrientReferences"] == nil)

        let decoded = try JSONDecoder().decode(PreferencesUpdate.self, from: JSONEncoder().encode(cleared))
        #expect(decoded.customNutrientReferences == .some(nil))
    }

    @Test("Preferences update encodes the split day-card toggles only when set")
    func preferencesUpdateSplitToggleEncoding() throws {
        var update = PreferencesUpdate()
        update.showWaterWidget = false
        update.widgetOrder = ["water", "day-properties"]

        let data = try JSONEncoder().encode(update)
        let json = try #require(JSONSerialization.jsonObject(with: data) as? [String: Any])

        #expect(json["showWaterWidget"] as? Bool == false)
        #expect(json["showActivityWidget"] == nil)
        #expect(json["showNotesWidget"] == nil)
        #expect(json["showDayPropertiesWidget"] == nil)
        #expect(json["widgetOrder"] as? [String] == ["water", "day-properties"])
    }

    @Test("Daily stats response decodes")
    func dailyStatsDecoding() throws {
        let json = """
        {
            "data": [
                {"date": "2026-03-10", "calories": 2100, "protein": 150, "carbs": 250, "fat": 65, "fiber": 30},
                {"date": "2026-03-11", "calories": 1800, "protein": 130, "carbs": 210, "fat": 55, "fiber": 25}
            ],
            "goals": {
                "calorieGoal": 2000, "proteinGoal": 150, "carbGoal": 250, "fatGoal": 65, "fiberGoal": 30
            }
        }
        """.data(using: .utf8)!

        let response = try JSONDecoder().decode(DailyStatsResponse.self, from: json)
        #expect(response.data.count == 2)
        #expect(response.goals?.calorieGoal == 2000)
    }

    @Test("Food with all extended nutrients decodes")
    func foodExtendedNutrientsDecoding() throws {
        let json = """
        {
            "food": {
                "id": "f1", "userId": "u1", "name": "Complete Food",
                "servingSize": 100, "servingUnit": "g",
                "calories": 200, "protein": 10, "carbs": 25, "fat": 8, "fiber": 3,
                "saturatedFat": 2.5, "monounsaturatedFat": 3.0, "polyunsaturatedFat": 1.5,
                "transFat": 0.1, "cholesterol": 30, "omega3": 0.5, "omega6": 1.0,
                "sugar": 5, "addedSugars": 2, "sugarAlcohols": 0, "starch": 15,
                "sodium": 200, "potassium": 350, "calcium": 100, "iron": 2,
                "magnesium": 30, "phosphorus": 150, "zinc": 1.5, "copper": 0.1,
                "manganese": 0.3, "selenium": 15, "iodine": 50, "fluoride": 0.5,
                "chromium": 10, "molybdenum": 20, "chloride": 100,
                "vitaminA": 300, "vitaminC": 15, "vitaminD": 5, "vitaminE": 2,
                "vitaminK": 20, "vitaminB1": 0.3, "vitaminB2": 0.4, "vitaminB3": 4,
                "vitaminB5": 1, "vitaminB6": 0.3, "vitaminB7": 10, "vitaminB9": 50,
                "vitaminB12": 1.5, "caffeine": 0, "alcohol": 0, "water": 60, "salt": 0.5,
                "isFavorite": false
            }
        }
        """.data(using: .utf8)!

        let response = try JSONDecoder().decode(FoodResponse.self, from: json)
        let food = response.food

        #expect(food.fatBreakdownNutrients.count == 7)
        #expect(food.sugarCarbNutrients.count == 4)
        #expect(food.mineralNutrients.count == 15)
        #expect(food.vitaminNutrients.count == 13)
        #expect(food.otherNutrients.count == 4)
    }
}
