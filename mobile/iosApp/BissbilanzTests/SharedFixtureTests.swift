@testable import Bissbilanz
import Foundation
import Testing

/// Asserts the JSON fixtures in `tests/fixtures/shared/` against the Swift implementations.
/// The web (`tests/shared-fixtures`) and Android (`SharedFixturesTest`) suites assert the same
/// files, so a rule implemented on all three platforms cannot drift apart unnoticed. Each
/// fixture lists which platforms implement a function (`implementations`) and any documented
/// known divergence (`divergences`).
@Suite("Shared cross-platform fixtures")
@MainActor
struct SharedFixtureTests {
    // MARK: - Goal rules

    @Test("Goal rules match the shared fixtures", arguments: ["goal-rules", "generated-goal-rules"])
    func goalRules(file: String) throws {
        let failures = try SharedFixtures.check(file) { fixtureCase in
            let input = fixtureCase.input
            switch fixtureCase.fn {
            case "adjustGoalsForActivity":
                let goals = try SharedFixtures.decode(Goals.self, from: input["goals"] ?? [String: Any]())
                let result = adjustGoalsForActivity(
                    goals: goals,
                    activityCalories: (input["activityCalories"] as? NSNumber)?.intValue,
                    enabled: (input["enabled"] as? Bool) ?? false,
                    creditPercent: (input["creditPercent"] as? NSNumber)?.intValue ?? 0
                )
                let adjusted: [String: Any] = [
                    "calorieGoal": result.goals.calorieGoal,
                    "proteinGoal": result.goals.proteinGoal,
                    "carbGoal": result.goals.carbGoal,
                    "fatGoal": result.goals.fatGoal,
                    "fiberGoal": result.goals.fiberGoal,
                    "sodiumGoal": SharedFixtures.orNull(result.goals.sodiumGoal),
                    "sugarGoal": SharedFixtures.orNull(result.goals.sugarGoal),
                ]
                return ["activityBonus": result.activityBonus, "goals": adjusted] as [String: Any]
            case "adjustCalorieGoalForActivity":
                let goal = adjustCalorieGoalForActivity(
                    (input["calorieGoal"] as? NSNumber)?.doubleValue,
                    activityCalories: (input["activityCalories"] as? NSNumber)?.intValue,
                    enabled: (input["enabled"] as? Bool) ?? false,
                    creditPercent: (input["creditPercent"] as? NSNumber)?.intValue ?? 0
                )
                return SharedFixtures.orNull(goal)
            default:
                throw SharedFixtureError.malformed("no Swift harness for fn \(fixtureCase.fn)")
            }
        }
        #expect(failures.isEmpty, "\(failures.joined(separator: "\n"))")
    }

    // MARK: - Recipe math

    @Test(
        "Recipe math matches the shared fixtures",
        arguments: ["recipe-math", "generated-recipe-math", "generated-unit-conversion"]
    )
    func recipeMath(file: String) throws {
        let failures = try SharedFixtures.check(file) { fixtureCase in
            let input = fixtureCase.input
            switch fixtureCase.fn {
            case "convertQuantityForMacros":
                let from = try #require(ServingUnit(rawValue: input["from"] as? String ?? ""))
                let to = try #require(ServingUnit(rawValue: input["to"] as? String ?? ""))
                return convertQuantityForMacros(SharedFixtures.number(input["quantity"]) ?? 0, from: from, to: to)

            case "recipeMacros":
                let totalServings = SharedFixtures.number(input["totalServings"]) ?? 1
                let ingredients = try (input["ingredients"] as? [[String: Any]] ?? []).enumerated().map { index, raw in
                    try Self.makeIngredient(index: index, raw: raw)
                }
                // The Swift aggregation is whole-recipe (per-serving division happens at entry
                // creation), so `perServing` is derived here; the Kotlin suite asserts it natively.
                let total = RecipeRepository.recipeMacros(of: ingredients)
                let totals: [String: Any] = [
                    "calories": total.calories,
                    "protein": total.protein,
                    "carbs": total.carbs,
                    "fat": total.fat,
                    "fiber": total.fiber,
                ]
                let perServing: [String: Any] = [
                    "calories": total.calories / totalServings,
                    "protein": total.protein / totalServings,
                    "carbs": total.carbs / totalServings,
                    "fat": total.fat / totalServings,
                    "fiber": total.fiber / totalServings,
                ]
                return ["total": totals, "perServing": perServing] as [String: Any]

            case "cookedWeightServingSize":
                let recipe = try Self.makeRecipe(
                    totalServings: SharedFixtures.number(input["totalServings"]) ?? 1,
                    cookedWeight: SharedFixtures.number(input["cookedWeight"])
                )
                return SharedFixtures.orNull(recipe.cookedWeightServingSize)

            case "caloriesPerHundredGrams":
                let recipe = try Self.makeRecipe(
                    totalServings: SharedFixtures.number(input["totalServings"]) ?? 1,
                    cookedWeight: SharedFixtures.number(input["cookedWeight"]),
                    macros: ["calories": SharedFixtures.number(input["calories"]) ?? 0]
                )
                return SharedFixtures.orNull(recipe.caloriesPerHundredGrams)

            case "wholeToPerServing":
                let macros = input["macros"] as? [String: Any] ?? [:]
                let recipe = try Self.makeRecipe(
                    totalServings: SharedFixtures.number(input["totalServings"]) ?? 1,
                    cookedWeight: nil,
                    macros: macros.compactMapValues { SharedFixtures.number($0) }
                )
                return [
                    "calories": SharedFixtures.orNull(recipe.caloriesPerServing),
                    "protein": SharedFixtures.orNull(recipe.proteinPerServing),
                    "carbs": SharedFixtures.orNull(recipe.carbsPerServing),
                    "fat": SharedFixtures.orNull(recipe.fatPerServing),
                    "fiber": SharedFixtures.orNull(recipe.fiberPerServing),
                ] as [String: Any]

            case "recipeScaleFactor":
                let mode: RecipeScaleMode = (input["mode"] as? String) == "grams" ? .grams : .servings
                let factor = recipeScaleFactor(
                    totalServings: SharedFixtures.number(input["totalServings"]) ?? 0,
                    cookedWeight: SharedFixtures.number(input["cookedWeight"]),
                    amount: SharedFixtures.number(input["amount"]) ?? 0,
                    mode: mode
                )
                return SharedFixtures.orNull(factor)

            case "recipeServingAmount":
                var recipe = try Self.makeRecipe(
                    totalServings: SharedFixtures.number(input["totalServings"]) ?? 1,
                    cookedWeight: SharedFixtures.number(input["cookedWeight"])
                )
                let rows = input["ingredients"] as? [[String: Any]] ?? []
                recipe.ingredients = try rows.enumerated().map { index, raw -> RecipeIngredient in
                    guard let unit = ServingUnit(rawValue: raw["servingUnit"] as? String ?? "") else {
                        throw SharedFixtureError.malformed("unknown serving unit in \(raw)")
                    }
                    return RecipeIngredient(
                        id: nil,
                        recipeId: nil,
                        foodId: "f\(index)",
                        quantity: SharedFixtures.number(raw["quantity"]) ?? 0,
                        servingUnit: unit,
                        sortOrder: index,
                        food: nil
                    )
                }
                guard let amount = recipe.servingAmount else { return NSNull() }
                return [
                    "amount": amount.amount,
                    "unit": amount.unit.rawValue,
                    "estimated": amount.isEstimated,
                ] as [String: Any]

            case "scaleIngredients":
                let rawIngredients = input["ingredients"] as? [[String: Any]] ?? []
                let ingredients = try rawIngredients.map { raw in
                    try SharedFixtures.decode(RecipeIngredientInput.self, from: raw)
                }
                let scaled = scaleIngredients(ingredients, factor: SharedFixtures.number(input["factor"]) ?? 1)
                return scaled.map { ingredient -> [String: Any] in
                    var row: [String: Any] = [:]
                    row["foodId"] = ingredient.foodId
                    row["quantity"] = ingredient.quantity
                    row["servingUnit"] = ingredient.servingUnit.rawValue
                    return row
                }

            default:
                throw SharedFixtureError.malformed("no Swift harness for fn \(fixtureCase.fn)")
            }
        }
        #expect(failures.isEmpty, "\(failures.joined(separator: "\n"))")
    }

    private static func makeIngredient(index: Int, raw: [String: Any]) throws -> RecipeIngredient {
        var food: [String: Any] = raw["food"] as? [String: Any] ?? [:]
        food["id"] = "f\(index)"
        food["userId"] = "u1"
        food["name"] = "Food \(index)"
        food["isFavorite"] = false
        return try JSONPatch.decode(RecipeIngredient.self, from: [
            "foodId": "f\(index)",
            "quantity": raw["quantity"] ?? 0,
            "servingUnit": raw["servingUnit"] ?? "g",
            "sortOrder": index,
            "food": food,
        ])
    }

    private static func makeRecipe(
        totalServings: Double,
        cookedWeight: Double?,
        macros: [String: Double] = [:]
    ) throws -> Recipe {
        var dict: [String: Any] = [
            "id": "r1",
            "userId": "u1",
            "name": "Recipe",
            "totalServings": totalServings,
            "isFavorite": false,
        ]
        if let cookedWeight { dict["cookedWeight"] = cookedWeight }
        for (key, value) in macros { dict[key] = value }
        return try JSONPatch.decode(Recipe.self, from: dict)
    }

    // MARK: - Meal types

    /// `normalizeMealType` is `MealGrouping.canonicalKey` on iOS (lowercase keys for the four
    /// built-in meals, which the fixture spells the way the server does); the ordering is
    /// `WidgetSnapshotWriter.mealPrecedes`, the order the day log and the watch use.
    @Test("Meal types match the generated shared fixtures")
    func mealTypes() throws {
        let failures = try SharedFixtures.check("generated-meal-types") { fixtureCase in
            let input = fixtureCase.input
            switch fixtureCase.fn {
            case "normalizeMealType":
                let key = MealGrouping.canonicalKey(input["value"] as? String ?? "")
                guard MealGrouping.order.contains(key) else { return key }
                return key.prefix(1).uppercased() + key.dropFirst()

            case "mealForHour":
                let hour = (input["hour"] as? NSNumber)?.intValue ?? 0
                let components = DateComponents(year: 2026, month: 1, day: 15, hour: hour, minute: 30)
                let date = try #require(Calendar.current.date(from: components))
                return MealTiming.mealForCurrentTime(date)

            case "orderMealTypes":
                let present = input["present"] as? [String] ?? []
                return Array(Set(present)).sorted(by: WidgetSnapshotWriter.mealPrecedes)

            default:
                throw SharedFixtureError.malformed("no Swift harness for fn \(fixtureCase.fn)")
            }
        }
        #expect(failures.isEmpty, "\(failures.joined(separator: "\n"))")
    }

    // MARK: - Label parsing

    @Test("Label parsing matches the shared fixtures")
    func labelParsing() throws {
        let failures = try SharedFixtures.check("label-parsing") { fixtureCase in
            let input = fixtureCase.input
            let rows = input["rows"] as? [String] ?? []
            switch fixtureCase.fn {
            case "parseRows":
                let parsed = NutritionLabelParser.parse(rows: rows)
                return [
                    "calories": SharedFixtures.orNull(parsed.calories),
                    "protein": SharedFixtures.orNull(parsed.protein),
                    "carbs": SharedFixtures.orNull(parsed.carbs),
                    "fat": SharedFixtures.orNull(parsed.fat),
                    "fiber": SharedFixtures.orNull(parsed.fiber),
                    "sugar": SharedFixtures.orNull(parsed.sugar),
                    "saturatedFat": SharedFixtures.orNull(parsed.saturatedFat),
                    "salt": SharedFixtures.orNull(parsed.salt),
                    "sodium": SharedFixtures.orNull(parsed.sodium),
                    "isVolume": parsed.isVolume,
                ] as [String: Any]

            case "isVolumeBasis":
                return NutritionLabelParser.isVolumeBasis(rows)

            case "parseDecimal":
                return SharedFixtures.orNull(
                    NutritionLabelParser.parseDecimal(
                        input["token"] as? String ?? "",
                        energyKJ: (input["energyKJ"] as? Bool) ?? false
                    )
                )

            default:
                throw SharedFixtureError.malformed("no Swift harness for fn \(fixtureCase.fn)")
            }
        }
        #expect(failures.isEmpty, "\(failures.joined(separator: "\n"))")
    }

    // MARK: - Remaining budget suggestions

    @Test("Remaining budget suggestions match the shared fixtures")
    func budgetSuggestions() throws {
        let failures = try SharedFixtures.check("budget-suggestions") { fixtureCase in
            let input = fixtureCase.input
            switch fixtureCase.fn {
            case "suggestForRemainingBudget":
                let activity = input["activity"] as? [String: Any] ?? [:]
                let goals = try (input["goals"] as? [String: Any]).map { try SharedFixtures.decode(Goals.self, from: $0) }
                let loggedToday = (input["loggedToday"] as? [[String: Any]] ?? []).map {
                    BudgetLoggedEntry(key: $0["key"] as? String ?? "", mealType: $0["mealType"] as? String ?? "")
                }
                let candidates = (input["candidates"] as? [[String: Any]] ?? []).map { raw in
                    BudgetCandidate(
                        key: raw["key"] as? String ?? "",
                        perServing: Self.budgetMacros(raw["perServing"]),
                        usualServings: SharedFixtures.number(raw["usualServings"]) ?? 0,
                        logCount: (raw["logCount"] as? NSNumber)?.intValue ?? 0
                    )
                }
                let suggestions = BudgetSuggestions.suggest(
                    date: input["date"] as? String ?? "",
                    today: input["today"] as? String ?? "",
                    goals: goals,
                    activityCalories: (input["activityCalories"] as? NSNumber)?.intValue,
                    activityEnabled: (activity["enabled"] as? Bool) ?? false,
                    creditPercent: (activity["creditPercent"] as? NSNumber)?.intValue ?? 0,
                    eaten: Self.budgetMacros(input["eaten"]),
                    mealType: input["mealType"] as? String ?? "",
                    loggedToday: loggedToday,
                    candidates: candidates,
                    limit: (input["limit"] as? NSNumber)?.intValue ?? BudgetSuggestions.defaultLimit
                )
                return suggestions.map(Self.budgetSuggestionJSON)

            case "usualServings":
                let newestFirst = (input["newestFirst"] as? [NSNumber] ?? []).map(\.doubleValue)
                return SharedFixtures.orNull(BudgetSuggestions.usualServings(newestFirst))

            case "budgetCandidates":
                let items = (input["items"] as? [[String: Any]] ?? []).map { raw in
                    BudgetPoolItem(
                        key: raw["key"] as? String ?? "",
                        perServing: Self.budgetMacros(raw["perServing"]),
                        lastServings: SharedFixtures.number(raw["lastServings"])
                    )
                }
                let history = (input["history"] as? [[String: Any]] ?? []).map { raw in
                    BudgetHistoryEntry(
                        id: raw["id"] as? String ?? "",
                        key: raw["key"] as? String ?? "",
                        servings: SharedFixtures.number(raw["servings"]) ?? 0,
                        date: raw["date"] as? String ?? "",
                        loggedAt: SharedFixtures.number(raw["loggedAt"])
                    )
                }
                let candidates = BudgetSuggestions.candidates(
                    today: input["today"] as? String ?? "",
                    items: items,
                    history: history
                )
                return candidates.map(Self.budgetCandidateJSON)

            default:
                throw SharedFixtureError.malformed("no Swift harness for fn \(fixtureCase.fn)")
            }
        }
        #expect(failures.isEmpty, "\(failures.joined(separator: "\n"))")
    }

    private static func budgetMacros(_ raw: Any?) -> BudgetMacros {
        let object = raw as? [String: Any] ?? [:]
        return BudgetMacros(
            calories: SharedFixtures.number(object["calories"]) ?? 0,
            protein: SharedFixtures.number(object["protein"]) ?? 0,
            carbs: SharedFixtures.number(object["carbs"]) ?? 0,
            fat: SharedFixtures.number(object["fat"]) ?? 0,
            fiber: SharedFixtures.number(object["fiber"]) ?? 0
        )
    }

    private static func budgetSuggestionJSON(_ suggestion: BudgetSuggestion) -> [String: Any] {
        var json: [String: Any] = [:]
        json["key"] = suggestion.key
        json["servings"] = suggestion.servings
        json["calories"] = suggestion.macros.calories
        json["protein"] = suggestion.macros.protein
        json["carbs"] = suggestion.macros.carbs
        json["fat"] = suggestion.macros.fat
        json["fiber"] = suggestion.macros.fiber
        json["helps"] = suggestion.helps.map { $0.rawValue as Any } ?? NSNull()
        return json
    }

    private static func budgetCandidateJSON(_ candidate: BudgetCandidate) -> [String: Any] {
        var perServing: [String: Any] = [:]
        perServing["calories"] = candidate.perServing.calories
        perServing["protein"] = candidate.perServing.protein
        perServing["carbs"] = candidate.perServing.carbs
        perServing["fat"] = candidate.perServing.fat
        perServing["fiber"] = candidate.perServing.fiber
        var json: [String: Any] = [:]
        json["key"] = candidate.key
        json["perServing"] = perServing
        json["usualServings"] = candidate.usualServings
        json["logCount"] = candidate.logCount
        return json
    }

    // MARK: - Today's big number

    @Test("Today's big number matches the shared fixtures")
    func todayHero() throws {
        let failures = try SharedFixtures.check("today-hero") { fixtureCase in
            let input = fixtureCase.input
            switch fixtureCase.fn {
            case "todayHero":
                let hero = TodayHero.resolve(
                    mode: input["mode"] as? String,
                    eaten: SharedFixtures.number(input["eaten"]) ?? 0,
                    goal: SharedFixtures.number(input["goal"]),
                    activityBonus: (input["activityBonus"] as? NSNumber)?.intValue ?? 0
                )
                return Self.todayHeroJSON(hero)
            default:
                throw SharedFixtureError.malformed("no Swift harness for fn \(fixtureCase.fn)")
            }
        }
        let fixture = try SharedFixtures.load("today-hero")
        #expect(!fixture.cases.isEmpty, "swift is missing from the fixture's implementations")
        #expect(failures.isEmpty, "\(failures.joined(separator: "\n"))")
    }

    private static func todayHeroJSON(_ hero: TodayHero) -> [String: Any] {
        var json: [String: Any] = [:]
        json["eaten"] = hero.eaten
        json["goal"] = SharedFixtures.orNull(hero.goal.map { Double($0) })
        json["figure"] = hero.figure
        json["label"] = hero.label.rawValue
        json["tone"] = hero.tone.rawValue
        json["over"] = hero.over
        json["progress"] = SharedFixtures.orNull(hero.progress)
        json["leftCaption"] = todayHeroCaptionJSON(hero.leftCaption)
        json["rightCaption"] = todayHeroCaptionJSON(hero.rightCaption)
        json["activityNote"] = SharedFixtures.orNull(hero.activityNote.map { Double($0) })
        return json
    }

    private static func todayHeroCaptionJSON(_ caption: TodayHero.Caption?) -> Any {
        guard let caption else { return NSNull() }
        var json: [String: Any] = [:]
        json["kind"] = caption.kind.rawValue
        json["value"] = caption.value
        return json
    }

    // MARK: - Supplement schedules

    @Test("Supplement schedules match the shared fixtures")
    func supplementSchedule() throws {
        let failures = try SharedFixtures.check("supplement-schedule") { fixtureCase in
            let input = fixtureCase.input
            let rule = ScheduleRule.parse(input["rule"] as? String)
            let days = input["scheduleDays"] as? [Int]
            let type = (input["scheduleType"] as? String).flatMap { ScheduleType(rawValue: $0) }
            switch fixtureCase.fn {
            case "normalizeScheduleRule":
                return Self.orNull(ScheduleRule.normalize(input["rule"] as? String))
            case "isScheduleDue":
                return SupplementSchedule.isScheduleDue(
                    rule,
                    startDate: input["startDate"] as? String,
                    day: input["day"] as? String ?? ""
                )
            case "scheduleRuleFromLegacy":
                guard let type else { return NSNull() }
                return Self.orNull(ScheduleRule.fromLegacy(scheduleType: type, scheduleDays: days)?.format())
            case "legacyScheduleFromRule":
                guard let legacy = rule?.legacySchedule else { return NSNull() }
                return [
                    "scheduleType": legacy.scheduleType.rawValue,
                    "scheduleDays": Self.orNull(legacy.scheduleDays),
                ] as [String: Any]
            case "supplementScheduleRule":
                let text = input["scheduleRule"] as? String
                guard let type else { return Self.orNull(ScheduleRule.normalize(text)) }
                let resolved = SupplementSchedule.rule(scheduleRule: text, scheduleType: type, scheduleDays: days)
                return Self.orNull(resolved?.format())
            case "nextScheduleDay":
                return Self.orNull(SupplementSchedule.nextScheduleDay(
                    rule,
                    startDate: input["startDate"] as? String,
                    from: input["from"] as? String ?? ""
                ))
            default:
                throw SharedFixtureError.malformed("no Swift harness for fn \(fixtureCase.fn)")
            }
        }
        let fixture = try SharedFixtures.load("supplement-schedule")
        #expect(!fixture.cases.isEmpty, "swift is missing from the fixture's implementations")
        #expect(failures.isEmpty, "\(failures.joined(separator: "\n"))")
    }

    private static func orNull(_ value: Any?) -> Any {
        value ?? NSNull()
    }

    // MARK: - Server address

    @Test("Server addresses and versions match the shared fixtures")
    func serverUrl() throws {
        let failures = try SharedFixtures.check("server-url") { fixtureCase in
            let input = fixtureCase.input
            switch fixtureCase.fn {
            case "serverUrl":
                let result = ServerUrl.normalize(
                    input["text"] as? String ?? "",
                    allowHttp: input["allowHttp"] as? Bool ?? false
                )
                switch result {
                case let .success(url): return ["url": url] as [String: Any]
                case let .failure(error): return ["error": Self.serverUrlErrorName(error)] as [String: Any]
                }
            case "serverVersionSupported":
                return ServerUrl.versionSupported(
                    input["version"] as? String ?? "",
                    minimum: input["minimum"] as? String ?? ""
                )
            default:
                throw SharedFixtureError.malformed("no Swift harness for fn \(fixtureCase.fn)")
            }
        }
        let fixture = try SharedFixtures.load("server-url")
        #expect(!fixture.cases.isEmpty, "swift is missing from the fixture's implementations")
        #expect(failures.isEmpty, "\(failures.joined(separator: "\n"))")
    }

    private static func serverUrlErrorName(_ error: ServerUrlError) -> String {
        switch error {
        case .empty: "empty"
        case .invalid: "invalid"
        case .insecure: "insecure"
        }
    }

    // MARK: - Yearly review

    @Test("The dates of the yearly review match the shared fixtures")
    func recapDates() throws {
        let failures = try SharedFixtures.check("recap-dates") { fixtureCase in
            guard fixtureCase.fn == "recapDates" else {
                throw SharedFixtureError.malformed("no Swift harness for fn \(fixtureCase.fn)")
            }
            let year = fixtureCase.input["year"] as? Int ?? 0
            let today = fixtureCase.input["today"] as? String ?? ""
            return [
                "unlocked": RecapCalendar.isUnlocked(year, today: today),
                "settled": RecapCalendar.isSettled(year, today: today),
                "announced": Self.orNull(RecapCalendar.announcedYear(today: today)),
            ] as [String: Any]
        }
        let fixture = try SharedFixtures.load("recap-dates")
        #expect(!fixture.cases.isEmpty, "swift is missing from the fixture's implementations")
        #expect(failures.isEmpty, "\(failures.joined(separator: "\n"))")
    }

    // MARK: - Ratings

    @Test("What Today asks a rating for matches the shared fixtures")
    func ratingPrompt() throws {
        let failures = try SharedFixtures.check("rating-prompt") { fixtureCase in
            guard fixtureCase.fn == "ratingPrompt" else {
                throw SharedFixtureError.malformed("no Swift harness for fn \(fixtureCase.fn)")
            }
            let input = fixtureCase.input
            let yesterday = (input["yesterday"] as? [[String: Any]] ?? []).map { raw in
                RatingPromptEntry(
                    id: raw["id"] as? String ?? "",
                    itemId: raw["itemId"] as? String,
                    kcal: SharedFixtures.number(raw["kcal"]) ?? 0
                )
            }
            let picked = RatingPrompt.pick(RatingPromptInput(
                today: input["today"] as? String ?? "",
                answeredOn: input["answeredOn"] as? String,
                asked: Set(input["asked"] as? [String] ?? []),
                hasRatings: input["hasRatings"] as? Bool ?? false,
                unrated: Set(input["unrated"] as? [String] ?? []),
                yesterday: yesterday
            ))
            return Self.orNull(picked)
        }
        let fixture = try SharedFixtures.load("rating-prompt")
        #expect(!fixture.cases.isEmpty, "swift is missing from the fixture's implementations")
        #expect(failures.isEmpty, "\(failures.joined(separator: "\n"))")
    }

    @Test("When Today says that the assistant was enabled matches the shared fixtures")
    func aiUnlock() throws {
        let failures = try SharedFixtures.check("ai-unlock") { fixtureCase in
            guard fixtureCase.fn == "aiUnlock" else {
                throw SharedFixtureError.malformed("no Swift harness for fn \(fixtureCase.fn)")
            }
            let input = fixtureCase.input
            let capability = (input["capability"] as? [String: Any]).map { raw in
                ChatCapability(
                    available: raw["available"] as? Bool ?? false, blockedReason: raw["blockedReason"] as? String
                )
            }
            let result = AiUnlock.resolve(pending: input["pending"] as? Bool ?? false, capability: capability)
            return ["pending": result.pending, "visible": result.visible]
        }
        let fixture = try SharedFixtures.load("ai-unlock")
        #expect(!fixture.cases.isEmpty, "swift is missing from the fixture's implementations")
        #expect(failures.isEmpty, "\(failures.joined(separator: "\n"))")
    }

    // MARK: - Sign in with Apple

    @Test("The server-bound Apple nonce matches the shared fixtures")
    func appleBoundNonce() throws {
        let failures = try SharedFixtures.check("apple-nonce") { fixtureCase in
            let input = fixtureCase.input
            switch fixtureCase.fn {
            case "appleBoundNonce":
                return AuthManager.appleNonce(
                    rawNonce: input["rawNonce"] as? String ?? "",
                    boundTo: input["serverOrigin"] as? String ?? ""
                )
            default:
                throw SharedFixtureError.malformed("no Swift harness for fn \(fixtureCase.fn)")
            }
        }
        let fixture = try SharedFixtures.load("apple-nonce")
        #expect(!fixture.cases.isEmpty, "swift is missing from the fixture's implementations")
        #expect(failures.isEmpty, "\(failures.joined(separator: "\n"))")
    }

    // MARK: - Sync scenarios

    /// Every case queues a few changes, scripts the server's answers over the stubbed
    /// `URLProtocol` and checks what the real `SyncManager` drain did: the requests it sent and
    /// what became of each row (removed, parked, or still queued with its retry count).
    @Test("Sync scenarios match the shared fixtures")
    func syncScenarios() async throws {
        let fixture = try SharedFixtures.load("sync-scenarios")
        var failures: [String] = []
        for fixtureCase in fixture.cases {
            do {
                let actual = try await Self.runSyncScenario(fixtureCase.input)
                failures += SharedFixtures.diff(
                    actual, fixtureCase.expected, tolerance: fixture.tolerance, path: fixtureCase.label
                ).map { "sync-scenarios \($0)" }
            } catch {
                failures.append("sync-scenarios \(fixtureCase.label): threw \(error)")
            }
        }
        #expect(!fixture.cases.isEmpty)
        #expect(failures.isEmpty, "\(failures.joined(separator: "\n"))")
    }

    private static func runSyncScenario(_ input: [String: Any]) async throws -> [String: Any] {
        // Offline while the queue is built, so the repositories enqueue instead of uploading.
        let harness = try RepositoryHarness(online: false)
        let server = input["server"] as? [String: [[String: Any]]] ?? [:]
        for (signature, script) in server {
            let parts = signature.split(separator: " ", maxSplits: 1).map(String.init)
            let responses = script.map { stubbedResponse($0, signature: signature) }
            guard let last = responses.last else { continue }
            harness.stub(parts[0], parts[1], status: last.status, json: last.json, headers: last.headers)
            if responses.count > 1 {
                harness.stubSequence(parts[0], parts[1], Array(responses.dropLast()))
            }
        }

        let steps = input["queue"] as? [[String: Any]] ?? []
        var foods: [String: Food] = [:]
        for step in steps {
            let ref = step["ref"] as? String ?? ""
            switch step["op"] as? String ?? "" {
            case "createFood":
                foods[ref] = try await harness.foodRepository.createFood(scenarioFoodCreate())

            case "createEntry":
                if let foodRef = step["food"] as? String, let food = foods[foodRef] {
                    let body = EntryCreate(foodId: food.id, mealType: "lunch", servings: 1, date: "2026-06-01")
                    _ = try await harness.entryRepository.createEntry(body, food: food)
                } else {
                    let body = EntryCreate(
                        foodId: step["foodId"] as? String, mealType: "lunch", servings: 1, date: "2026-06-01"
                    )
                    harness.syncManager.enqueue(.createEntry(body: body, localId: LocalStore.makeTempId()))
                }

            case "deleteEntry":
                harness.syncManager.enqueue(.deleteEntry(id: step["id"] as? String ?? ""))

            default:
                throw SharedFixtureError.malformed("unknown op in \(step)")
            }
        }
        // Rows come back in enqueue order; ref i is the i-th row.
        let rowIds = harness.syncManager.queuedRows().map(\.id)
        guard rowIds.count == steps.count else {
            throw SharedFixtureError.malformed("queued \(rowIds.count) rows for \(steps.count) steps")
        }

        harness.connectivity.isOnline = true
        let drains = (input["drains"] as? NSNumber)?.intValue ?? 1
        let reset = (input["resetBackoffBetweenDrains"] as? Bool) ?? true
        for n in 0 ..< drains {
            if n > 0, reset { harness.syncManager.resetBackoffForTesting() }
            await harness.syncManager.drainPendingQueue()
        }

        var remaining: [UUID: PendingSyncOperation] = [:]
        for row in harness.syncManager.queuedRows() { remaining[row.id] = row }
        var rows: [String: Any] = [:]
        var retryCounts: [String: Any] = [:]
        for (index, step) in steps.enumerated() {
            let ref = step["ref"] as? String ?? ""
            let row = remaining[rowIds[index]]
            if let row {
                rows[ref] = row.failedAt == nil ? "live" : "parked"
            } else {
                rows[ref] = "removed"
            }
            retryCounts[ref] = row?.retryCount ?? 0
        }

        let requests = harness.recordedRequests
        var stableKeys = true
        for signature in Set(requests) {
            let parts = signature.split(separator: " ", maxSplits: 1).map(String.init)
            let keys = harness.recordedHeaders(parts[0], parts[1]).map { $0["Idempotency-Key"] ?? "" }
            if Set(keys).count > 1 { stableKeys = false }
        }
        let entryFoodIds = try harness.recordedBodies("POST", "/api/entries").map {
            try JSONDecoder().decode(EntryCreate.self, from: $0).foodId ?? ""
        }
        return [
            "requests": requests,
            "rows": rows,
            "retryCounts": retryCounts,
            "entryFoodIds": entryFoodIds,
            "stableKeys": stableKeys,
        ]
    }

    private static func scenarioFoodCreate() -> FoodCreate {
        FoodCreate(
            name: "Skyr", servingSize: 150, servingUnit: .g,
            calories: 98, protein: 16, carbs: 6, fat: 0.2, fiber: 0
        )
    }

    private static func stubbedResponse(
        _ raw: [String: Any], signature: String
    ) -> (status: Int, json: String, headers: [String: String]) {
        let status = (raw["status"] as? NSNumber)?.intValue ?? 200
        let headers = raw["headers"] as? [String: String] ?? [:]
        let result = raw["result"] as? String
        if status == 204 { return (status, "", headers) }
        if result == "unreadable" {
            return (status, #"{"food": {"id": "f-server"}}"#, headers)
        }
        if let result, result.hasPrefix("created:") {
            let id = String(result.dropFirst("created:".count))
            if signature.contains("/api/entries") {
                return (status, """
                {"entry": {"id": "\(id)", "userId": "u1", "date": "2026-06-01", "mealType": "lunch", "servings": 1}}
                """, headers)
            }
            return (status, """
            {"food": {
                "id": "\(id)", "userId": "u1", "name": "Skyr", "servingSize": 150, "servingUnit": "g",
                "calories": 98, "protein": 16, "carbs": 6, "fat": 0.2, "fiber": 0, "isFavorite": false
            }}
            """, headers)
        }
        return (status, #"{"error": "x"}"#, headers)
    }

    // MARK: - Sync conflict handling

    /// Every case queues one write, answers it with one server response and checks what the
    /// real `SyncManager` drain did with it: removed, parked, retried with backoff, or left
    /// untouched (426).
    @Test("Sync conflict handling matches the shared fixtures")
    func conflictResolution() async throws {
        let fixture = try SharedFixtures.load("conflict-resolution")
        var failures: [String] = []

        for fixtureCase in fixture.cases {
            let input = fixtureCase.input
            let op = input["op"] as? String ?? ""
            let status = (input["status"] as? NSNumber)?.intValue ?? 0
            let conflictHeader = input["conflictHeader"] as? String
            let expected = fixtureCase.expected as? [String: Any] ?? [:]

            let harness = try RepositoryHarness()
            let headers = conflictHeader.map { ["X-Sync-Conflict": $0] } ?? [:]
            let body = status == 204 ? "" : #"{"error": "x"}"#

            switch op {
            case "update":
                harness.stub("PATCH", "/api/weight/w1", status: status, json: body, headers: headers)
                harness.syncManager.enqueue(.updateWeight(id: "w1", body: WeightUpdate(weightKg: 80)))
            case "delete":
                harness.stub("DELETE", "/api/entries/e1", status: status, json: body, headers: headers)
                harness.syncManager.enqueue(.deleteEntry(id: "e1"))
            case "create":
                harness.stub("POST", "/api/entries", status: status, json: body, headers: headers)
                harness.syncManager.enqueue(.createEntry(
                    body: EntryCreate(foodId: "real-food-id", mealType: "lunch", servings: 1, date: "2026-06-01"),
                    localId: LocalStore.makeTempId()
                ))
            default:
                failures.append("\(fixtureCase.label): unknown op \(op)")
                continue
            }

            await harness.syncManager.drainPendingQueue()

            let rows = harness.syncManager.queuedRows()
            let parked = rows.filter { $0.failedAt != nil }
            let live = rows.filter { $0.failedAt == nil }
            let queue: String
            if rows.isEmpty {
                queue = "removed"
            } else if parked.count == 1, live.isEmpty {
                queue = "parked"
            } else if live.count == 1, parked.isEmpty {
                queue = live[0].retryCount == 0 ? "kept" : "retry"
            } else {
                queue = "unexpected(live=\(live.count), parked=\(parked.count))"
            }
            let notice = !harness.syncManager.conflictNotices.isEmpty

            let expectedQueue = expected["queue"] as? String ?? ""
            if queue != expectedQueue {
                failures.append("\(fixtureCase.label): expected queue \(expectedQueue), got \(queue)")
            }
            if expectedQueue == "retry", live.first?.retryCount != 1 {
                failures.append("\(fixtureCase.label): expected retryCount 1, got \(String(describing: live.first?.retryCount))")
            }
            if let expectedNotice = expected["conflictNotice"] as? Bool, expectedNotice != notice {
                failures.append("\(fixtureCase.label): expected conflictNotice \(expectedNotice), got \(notice)")
            }
        }
        #expect(!fixture.cases.isEmpty)
        #expect(failures.isEmpty, "\(failures.joined(separator: "\n"))")
    }

    // MARK: - Chat steps

    /// `working` is a run writing the answer now (`ChatMessageActivity.streaming`); an answer in
    /// progress that is not worked on is read as waiting for a confirmation, where a step still
    /// marked running runs on (Kotlin's rule; iOS also knows a run that is over, `settled`). The
    /// fixture keys a group without the message id the app puts in front.
    @Test("Chat step groups match the shared fixtures")
    func chatSteps() throws {
        let failures = try SharedFixtures.check("chat-steps") { fixtureCase in
            let input = fixtureCase.input
            guard fixtureCase.fn == "chatTurn" else {
                throw SharedFixtureError.malformed("unknown fn \(fixtureCase.fn)")
            }
            let message = try ChatMessage(
                id: "m",
                role: "assistant",
                status: input["status"] as? String ?? "",
                reason: input["reason"] as? String,
                parts: SharedFixtures.decode([ChatMessagePart].self, from: input["parts"] ?? [Any]())
            )
            let activity: ChatMessageActivity = (input["working"] as? Bool) == true ? .streaming : .waiting
            let items = ChatMessageLayout.items(for: message, activity: activity).map(Self.chatStepsItem)
            return ["items": items]
        }
        #expect(failures.isEmpty, "\(failures.joined(separator: "\n"))")
    }

    @Test("Waiting chat messages match the shared fixtures")
    func chatQueue() throws {
        let failures = try SharedFixtures.check("chat-queue") { fixtureCase in
            let input = fixtureCase.input
            guard fixtureCase.fn == "chatQueue" else {
                throw SharedFixtureError.malformed("unknown fn \(fixtureCase.fn)")
            }
            var transcript = try ChatTranscript(detail: SharedFixtures.decode(
                ChatConversationDetailResponse.self, from: input["detail"] ?? [String: Any]()
            ))
            for step in input["steps"] as? [[String: Any]] ?? [] {
                if let event = step["event"] {
                    _ = try transcript.apply(SharedFixtures.decode(ChatEvent.self, from: event))
                } else {
                    try transcript.accept(SharedFixtures.decode(
                        ChatMessageQueuedResponse.self, from: step["response"] ?? [String: Any]()
                    ))
                }
            }
            let queued = transcript.queued.map { message -> [String: Any] in
                ["id": message.id, "holdReason": (message.holdReason as Any?) ?? NSNull()]
            }
            let result: [String: Any] = [
                "messages": transcript.messages.map(\.id),
                "queued": queued,
                "activeRun": (transcript.activeRun?.id as Any?) ?? NSNull(),
                "follows": transcript.isFollowed
            ]
            return result
        }
        #expect(failures.isEmpty, "\(failures.joined(separator: "\n"))")
    }

    private static func chatStepsItem(_ item: ChatMessageItem) -> [String: Any] {
        switch item {
        case .text:
            return ["kind": "text", "key": item.id]
        case .action:
            return ["kind": "action", "key": item.id]
        case .image:
            return ["kind": "image", "key": item.id]
        case .notice:
            return ["kind": "notice", "key": item.id]
        case let .steps(group):
            return [
                "kind": "steps",
                "key": String(group.id.dropFirst("m/".count)),
                "state": chatStepState(group.phase),
                "headline": group.label,
                "steps": group.stepCount,
                "failed": group.failedCount,
                "failure": (group.failure as Any?) ?? NSNull(),
                "lines": group.lines.map { line -> [String: Any] in
                    [
                        "label": line.label,
                        "state": chatStepState(line.phase),
                        "count": line.count,
                        "failure": (line.failure as Any?) ?? NSNull()
                    ]
                }
            ]
        }
    }

    private static func chatStepState(_ phase: ChatStepPhase) -> String {
        switch phase {
        case .running: "running"
        case .done: "done"
        case .failed: "failed"
        }
    }
}
