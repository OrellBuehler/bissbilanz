@testable import Bissbilanz
import Foundation
import SwiftData
import Testing

@Suite("Local data migrator")
@MainActor
struct MigratorTests {
    // MARK: - Seeding helpers

    /// Seeds one row of every entity, all `temp_`-keyed, with an entry and a
    /// recipe ingredient referencing the temp food and a log referencing the
    /// temp supplement.
    private func seedLocalData(
        _ harness: RepositoryHarness,
        foodId: String = "temp_food1",
        supplementId: String = "temp_supp1"
    ) throws {
        try harness.context.insert(LocalFood(food: harness.food(id: foodId, name: "Local Rice")))
        try harness.context.insert(LocalRecipe(recipe: harness.recipe(
            id: "temp_recipe1",
            name: "Bowl",
            ingredientFoodId: foodId
        )))
        try harness.context.insert(LocalEntry(
            entry: harness.entry(id: "temp_entry1", date: "2026-06-01", foodId: foodId),
            date: "2026-06-01"
        ))
        try harness.context.insert(LocalWeightEntry(entry: harness.weight(
            id: "temp_weight1",
            date: "2026-06-01",
            kg: 74
        )))
        try harness.context.insert(LocalSupplement(supplement: harness.supplement(
            id: supplementId,
            name: "Vitamin D"
        )))
        harness.context.insert(LocalSupplementLog(
            supplementId: supplementId,
            date: "2026-06-01",
            takenAt: "2026-06-01T08:00:00Z"
        ))
        harness.context.insert(LocalGoals(goals: .defaults))
        harness.context.insert(LocalPreferences(preferences: .defaults))
        harness.context.insert(LocalDayProperties(properties: DayProperties(
            date: "2026-06-01",
            isFastingDay: true
        )))
        try harness.context.save()
    }

    static let preferencesJSON = """
    {"preferences": {
        "showChartWidget": true, "showFavoritesWidget": true, "showSupplementsWidget": true,
        "showWeightWidget": true, "showMealBreakdownWidget": true, "showTopFoodsWidget": true,
        "showSleepWidget": true,
        "widgetOrder": [], "startPage": "dashboard", "favoriteTapAction": "instant",
        "favoriteMealAssignmentMode": "time_based", "visibleNutrients": []
    }}
    """

    private func stubAllCreates(_ harness: RepositoryHarness) {
        harness.stub("POST", "/api/foods", json: """
        {"food": {
            "id": "f-server", "userId": "u1", "name": "Local Rice", "servingSize": 100, "servingUnit": "g",
            "calories": 100, "protein": 10, "carbs": 20, "fat": 5, "fiber": 3, "isFavorite": false
        }}
        """)
        harness.stub("POST", "/api/recipes", json: """
        {"recipe": {"id": "r-server", "userId": "u1", "name": "Bowl", "totalServings": 2, "isFavorite": false}}
        """)
        harness.stub("POST", "/api/entries", json: """
        {"entry": {"id": "e-server", "userId": "u1", "date": "2026-06-01", "mealType": "lunch", "servings": 1}}
        """)
        harness.stub("POST", "/api/weight", json: """
        {"entry": {"id": "w-server", "userId": "u1", "weightKg": 74, "entryDate": "2026-06-01"}}
        """)
        harness.stub("POST", "/api/supplements", json: """
        {"supplement": {
            "id": "s-server", "userId": "u1", "name": "Vitamin D",
            "scheduleType": "daily", "isActive": true, "sortOrder": 0, "ingredients": []
        }}
        """)
        harness.stub("POST", "/api/supplements/s-server/log", json: """
        {"log": {"supplementId": "s-server", "date": "2026-06-01", "takenAt": "2026-06-01T08:00:00Z", "entryIds": []}}
        """)
        harness.stub("POST", "/api/goals", json: "{}")
        harness.stub("PATCH", "/api/preferences", json: Self.preferencesJSON)
        harness.stub("PUT", "/api/day-properties", json: """
        {"properties": {"date": "2026-06-01", "isFastingDay": true}}
        """)
    }

    // MARK: - Plan / preflight

    @Test("plan counts every local entity")
    func planCountsLocalRows() throws {
        let harness = try RepositoryHarness(mode: .local)
        try seedLocalData(harness)

        let plan = harness.migrator.plan()

        #expect(plan.foods == 1)
        #expect(plan.recipes == 1)
        #expect(plan.entries == 1)
        #expect(plan.weights == 1)
        #expect(plan.supplements == 1)
        #expect(plan.supplementLogs == 1)
        #expect(plan.dayProperties == 1)
        #expect(plan.hasGoals)
        #expect(plan.hasPreferences)
        #expect(plan.total == 9)
    }

    @Test("serverHasData checks foods, then recent foods")
    func serverHasDataChecks() async throws {
        let harness = try RepositoryHarness(mode: .local)
        harness.stub("GET", "/api/foods", json: """
        {"foods": [{
            "id": "f1", "userId": "u1", "name": "Existing", "servingSize": 100, "servingUnit": "g",
            "calories": 1, "protein": 0, "carbs": 0, "fat": 0, "fiber": 0, "isFavorite": false
        }]}
        """)
        #expect(try await harness.migrator.serverHasData() == true)

        let empty = try RepositoryHarness(mode: .local)
        empty.stub("GET", "/api/foods", json: #"{"foods": []}"#)
        empty.stub("GET", "/api/foods/recent", json: #"{"foods": []}"#)
        #expect(try await empty.migrator.serverHasData() == false)
    }

    // MARK: - Migration

    @Test("migrate uploads in dependency order, remaps references and flips the mode")
    func migrateUploadsInDependencyOrder() async throws {
        let harness = try RepositoryHarness(mode: .local)
        try seedLocalData(harness)
        stubAllCreates(harness)
        // A stale queued op must be cleared, not double-applied.
        harness.context.insert(PendingSyncOperation(seq: 1, operation: .deleteFood(id: "f-x", force: false)))
        try harness.context.save()

        let migrator = harness.migrator
        await migrator.migrate()

        #expect(migrator.state == .completed)
        #expect(harness.appMode.mode == .synced)
        #expect(harness.syncManager.queuedRows().isEmpty)

        // Dependency order: foods → recipes → entries → weights →
        // supplements → supplement logs → goals → preferences → day props.
        let posts = harness.recordedRequests
        #expect(posts == [
            "POST /api/foods",
            "POST /api/recipes",
            "POST /api/entries",
            "POST /api/weight",
            "POST /api/supplements",
            "POST /api/supplements/s-server/log",
            "POST /api/goals",
            "PATCH /api/preferences",
            "PUT /api/day-properties",
        ])

        // The uploaded recipe and entry already carried the server food id.
        let recipeBody = try #require(harness.recordedBodies("POST", "/api/recipes").first)
        let recipeCreate = try JSONDecoder().decode(RecipeCreate.self, from: recipeBody)
        #expect(recipeCreate.ingredients.map(\.foodId) == ["f-server"])
        let entryBody = try #require(harness.recordedBodies("POST", "/api/entries").first)
        let entryCreate = try JSONDecoder().decode(EntryCreate.self, from: entryBody)
        #expect(entryCreate.foodId == "f-server")

        // Every local row is re-keyed to its server record.
        #expect(harness.foodRepository.food(id: "f-server") != nil)
        #expect(harness.recipeRepository.recipe(id: "r-server") != nil)
        #expect(harness.entryRepository.entries(date: "2026-06-01").map(\.id) == ["e-server"])
        #expect(harness.weightRepository.entries().map(\.id) == ["w-server"])
        #expect(harness.supplementRepository.supplements().map(\.id) == ["s-server"])
        #expect(harness.supplementRepository.loggedSupplementIds(date: "2026-06-01") == ["s-server"])
    }

    @Test("First sign-in sends today's big number only when it was chosen on the device")
    func preferencesUploadSendsTodayHeroFigureOnlyWhenSet() throws {
        var chosen = Preferences.defaults
        chosen.todayHeroFigure = "eaten"
        #expect(LocalDataMigrator.preferencesUpdate(from: chosen).todayHeroFigure == "eaten")

        #expect(LocalDataMigrator.preferencesUpdate(from: .defaults).todayHeroFigure == nil)
        let unset = try #require(
            JSONSerialization.jsonObject(
                with: JSONEncoder().encode(LocalDataMigrator.preferencesUpdate(from: .defaults))
            ) as? [String: Any]
        )
        #expect(unset["todayHeroFigure"] == nil)

        var unknown = Preferences.defaults
        unknown.todayHeroFigure = "zz_future_value"
        #expect(LocalDataMigrator.preferencesUpdate(from: unknown).todayHeroFigure == nil)
    }

    @Test("First sign-in never sends the chat's approvals, which are the account's")
    func preferencesUploadLeavesChatApprovalsOut() throws {
        var preferences = Preferences.defaults
        preferences.chatAutoApproveAll = true
        let sent = try JSONPatch.dictionary(of: LocalDataMigrator.preferencesUpdate(from: preferences))
        #expect(sent.keys.contains { $0.hasPrefix("chatAutoApprove") } == false)
    }

    @Test("The migration's preferences upload carries the device's big number")
    func migrateUploadsTodayHeroFigure() async throws {
        let harness = try RepositoryHarness(mode: .local)
        var preferences = Preferences.defaults
        preferences.todayHeroFigure = "budget"
        harness.context.insert(LocalPreferences(preferences: preferences))
        try harness.context.save()
        stubAllCreates(harness)

        let migrator = harness.migrator
        await migrator.migrate()

        #expect(migrator.state == .completed)
        let body = try #require(harness.recordedBodies("PATCH", "/api/preferences").first)
        let sent = try #require(JSONSerialization.jsonObject(with: body) as? [String: Any])
        #expect(sent["todayHeroFigure"] as? String == "budget")
    }

    @Test("First sign-in sends the reference values only when they were set on the device")
    func preferencesUploadSendsNutrientReferencesOnlyWhenSet() throws {
        var chosen = Preferences.defaults
        chosen.nutrientReferenceSet = "custom"
        chosen.customNutrientReferences = ["sodium": 1500, "iron": -1, "unknownKey": 5, "vitaminC": 1_000_000]
        let update = try #require(LocalDataMigrator.referencesUpdate(from: chosen))
        #expect(update.nutrientReferenceSet == "custom")
        #expect(update.customNutrientReferences == .some(["sodium": 1500]))
        let main = try #require(
            JSONSerialization.jsonObject(
                with: JSONEncoder().encode(LocalDataMigrator.preferencesUpdate(from: chosen))
            ) as? [String: Any]
        )
        #expect(main["nutrientReferenceSet"] == nil)
        #expect(main["customNutrientReferences"] == nil)

        #expect(LocalDataMigrator.referencesUpdate(from: .defaults) == nil)

        var unknown = Preferences.defaults
        unknown.nutrientReferenceSet = "CH"
        unknown.customNutrientReferences = ["iron": 0]
        #expect(LocalDataMigrator.referencesUpdate(from: unknown) == nil)

        var customOnly = Preferences.defaults
        customOnly.customNutrientReferences = ["iron": 12]
        let values = try #require(LocalDataMigrator.referencesUpdate(from: customOnly))
        #expect(values.nutrientReferenceSet == nil)
        #expect(values.customNutrientReferences == .some(["iron": 12]))
    }

    @Test("The migration sends the device's reference values in a PATCH after the other preferences")
    func migrateUploadsNutrientReferences() async throws {
        let harness = try RepositoryHarness(mode: .local)
        var preferences = Preferences.defaults
        preferences.nutrientReferenceSet = "ch"
        preferences.customNutrientReferences = ["vitaminD": 20]
        harness.context.insert(LocalPreferences(preferences: preferences))
        try harness.context.save()
        stubAllCreates(harness)

        let migrator = harness.migrator
        await migrator.migrate()

        #expect(migrator.state == .completed)
        let bodies = harness.recordedBodies("PATCH", "/api/preferences")
        #expect(bodies.count == 2)
        let main = try #require(JSONSerialization.jsonObject(with: bodies[0]) as? [String: Any])
        #expect(main["nutrientReferenceSet"] == nil)
        #expect(main["customNutrientReferences"] == nil)
        #expect(main["startPage"] != nil)
        let sent = try #require(JSONSerialization.jsonObject(with: bodies[1]) as? [String: Any])
        #expect(Set(sent.keys) == ["nutrientReferenceSet", "customNutrientReferences"])
        #expect(sent["nutrientReferenceSet"] as? String == "ch")
        #expect(sent["customNutrientReferences"] as? [String: Double] == ["vitaminD": 20])
    }

    @Test("The place of the workout card goes in a PATCH of its own, which an older server may reject")
    func migrateUploadsTheTrainingCard() async throws {
        let harness = try RepositoryHarness(mode: .local)
        var choice = PreferencesUpdate()
        choice.trainingEnabled = true
        choice.showTrainingWidget = true
        choice.widgetOrder = ["training", "chart", "daylog"]
        _ = try await harness.preferencesRepository.update(choice)
        stubAllCreates(harness)
        harness.stubSequence("PATCH", "/api/preferences", [
            (status: 200, json: Self.preferencesJSON, headers: [:]),
            (status: 400, json: #"{"error": "Invalid option"}"#, headers: [:]),
        ])

        let migrator = harness.migrator
        await migrator.migrate()

        #expect(migrator.state == .completed)
        let bodies = harness.recordedBodies("PATCH", "/api/preferences")
        #expect(bodies.count == 2)
        let main = try #require(JSONSerialization.jsonObject(with: bodies[0]) as? [String: Any])
        #expect(main["widgetOrder"] as? [String] == ["chart", "daylog"])
        #expect(main["showTrainingWidget"] as? Bool == true)
        let sent = try #require(JSONSerialization.jsonObject(with: bodies[1]) as? [String: Any])
        #expect(Set(sent.keys) == ["widgetOrder"])
        #expect(sent["widgetOrder"] as? [String] == ["training", "chart", "daylog"])

        #expect(LocalDataMigrator.preferencesUpdate(from: .defaults).showTrainingWidget == nil)
        #expect(LocalDataMigrator.trainingOrderUpdate(from: .defaults) == nil)
    }

    @Test("A server that rejects the reference values does not fail the migration")
    func migrateSurvivesRejectedNutrientReferences() async throws {
        let harness = try RepositoryHarness(mode: .local)
        try seedLocalData(harness)
        var preferences = Preferences.defaults
        preferences.nutrientReferenceSet = "custom"
        preferences.customNutrientReferences = ["sodium": 1500]
        for row in try harness.context.fetch(FetchDescriptor<LocalPreferences>()) {
            harness.context.delete(row)
        }
        harness.context.insert(LocalPreferences(preferences: preferences))
        try harness.context.save()
        stubAllCreates(harness)
        let rejection = #"{"error": "Unrecognized key(s) in object: 'nutrientReferenceSet'"}"#
        harness.stubSequence("PATCH", "/api/preferences", [
            (status: 200, json: Self.preferencesJSON, headers: [:]),
            (status: 400, json: rejection, headers: [:]),
        ])

        let migrator = harness.migrator
        await migrator.migrate()

        #expect(migrator.state == .completed)
        #expect(harness.appMode.mode == .synced)
        #expect(harness.recordedBodies("PATCH", "/api/preferences").count == 2)
        #expect(harness.recordedRequests.last == "PUT /api/day-properties")
    }

    @Test("The migration sends the \"How was it?\" switch on its own and only when it was set")
    func migrateUploadsRatingPrompt() async throws {
        let harness = try RepositoryHarness(mode: .local)
        var preferences = Preferences.defaults
        #expect(preferences.showRatingPromptWidget == nil)
        preferences.showRatingPromptWidget = false
        harness.context.insert(LocalPreferences(preferences: preferences))
        try harness.context.save()
        stubAllCreates(harness)

        let migrator = harness.migrator
        await migrator.migrate()

        #expect(migrator.state == .completed)
        let bodies = harness.recordedBodies("PATCH", "/api/preferences")
        #expect(bodies.count == 2)
        let main = try #require(JSONSerialization.jsonObject(with: bodies[0]) as? [String: Any])
        #expect(main["showRatingPromptWidget"] == nil)
        let sent = try #require(JSONSerialization.jsonObject(with: bodies[1]) as? [String: Any])
        #expect(Set(sent.keys) == ["showRatingPromptWidget"])
        #expect(sent["showRatingPromptWidget"] as? Bool == false)
    }

    @Test("A server that does not know the \"How was it?\" switch does not fail the migration")
    func migrateSurvivesRejectedRatingPrompt() async throws {
        let harness = try RepositoryHarness(mode: .local)
        var preferences = Preferences.defaults
        preferences.showRatingPromptWidget = false
        harness.context.insert(LocalPreferences(preferences: preferences))
        try harness.context.save()
        stubAllCreates(harness)
        let rejection = #"{"error": "Unrecognized key(s) in object: 'showRatingPromptWidget'"}"#
        harness.stubSequence("PATCH", "/api/preferences", [
            (status: 200, json: Self.preferencesJSON, headers: [:]),
            (status: 400, json: rejection, headers: [:]),
        ])

        let migrator = harness.migrator
        await migrator.migrate()

        #expect(migrator.state == .completed)
        #expect(harness.appMode.mode == .synced)
        #expect(harness.recordedBodies("PATCH", "/api/preferences").count == 2)
    }

    @Test("Any other failure of the reference values PATCH still fails the migration")
    func migrateFailsOnReferenceServerError() async throws {
        let harness = try RepositoryHarness(mode: .local)
        var preferences = Preferences.defaults
        preferences.nutrientReferenceSet = "ch"
        harness.context.insert(LocalPreferences(preferences: preferences))
        try harness.context.save()
        stubAllCreates(harness)
        harness.stubSequence("PATCH", "/api/preferences", [
            (status: 200, json: Self.preferencesJSON, headers: [:]),
            (status: 500, json: #"{"error": "boom"}"#, headers: [:]),
        ])

        let migrator = harness.migrator
        await migrator.migrate()

        #expect(migrator.state != .completed)
        #expect(harness.appMode.mode == .local)
    }

    @Test("Non-temp leftovers are normalized to temp ids and uploaded")
    func normalizationRekeysServerLeftovers() async throws {
        let harness = try RepositoryHarness(mode: .local)
        // Leftovers from an earlier synced session: server-keyed rows.
        try harness.context.insert(LocalFood(food: harness.food(id: "old-server-food", name: "Leftover")))
        try harness.context.insert(LocalEntry(
            entry: harness.entry(id: "old-server-entry", date: "2026-06-01", foodId: "old-server-food"),
            date: "2026-06-01"
        ))
        try harness.context.save()
        stubAllCreates(harness)

        let migrator = harness.migrator
        await migrator.migrate()

        #expect(migrator.state == .completed)
        #expect(harness.recordedRequests == ["POST /api/foods", "POST /api/entries"])
        #expect(harness.foodRepository.food(id: "f-server") != nil)
        #expect(harness.foodRepository.food(id: "old-server-food") == nil)
        // The entry reference followed the food through normalize + upload.
        let entryBody = try #require(harness.recordedBodies("POST", "/api/entries").first)
        let entryCreate = try JSONDecoder().decode(EntryCreate.self, from: entryBody)
        #expect(entryCreate.foodId == "f-server")
    }

    @Test("A failed run resumes by uploading only the remaining temp rows")
    func failedRunResumes() async throws {
        let harness = try RepositoryHarness(mode: .local)
        try harness.context.insert(LocalFood(food: harness.food(id: "temp_food1", name: "Local Rice")))
        try harness.context.insert(LocalRecipe(recipe: harness.recipe(
            id: "temp_recipe1",
            name: "Bowl",
            ingredientFoodId: "temp_food1"
        )))
        try harness.context.save()
        stubAllCreates(harness)
        harness.stub("POST", "/api/recipes", status: 500, json: #"{"error": "boom"}"#)

        let migrator = harness.migrator
        await migrator.migrate()

        guard case .failed = migrator.state else {
            Issue.record("expected the migration to fail on the recipe upload")
            return
        }
        // Partial progress is preserved: the food already has its server id.
        #expect(harness.appMode.mode == .local)
        #expect(harness.foodRepository.food(id: "f-server") != nil)
        #expect(harness.recipeRepository.recipes().allSatisfy { LocalStore.isTempId($0.id) })

        // Retry: only the recipe uploads — the food is not re-keyed or re-sent.
        harness.stub("POST", "/api/recipes", json: """
        {"recipe": {"id": "r-server", "userId": "u1", "name": "Bowl", "totalServings": 2, "isFavorite": false}}
        """)
        await migrator.migrate()

        #expect(migrator.state == .completed)
        #expect(harness.appMode.mode == .synced)
        #expect(harness.recordedRequests.count(where: { $0 == "POST /api/foods" }) == 1)
        #expect(harness.recordedRequests.count(where: { $0 == "POST /api/recipes" }) == 2)
        #expect(harness.recipeRepository.recipe(id: "r-server") != nil)
    }

    @Test("A 409 duplicate barcode adopts the existing server food and the migration continues")
    func duplicateBarcodeAdoptsExistingFood() async throws {
        let harness = try RepositoryHarness(mode: .local)
        try harness.context.insert(LocalFood(food: harness.food(
            id: "temp_food1", name: "Local Rice", barcode: "4001234567890"
        )))
        try harness.context.insert(LocalEntry(
            entry: harness.entry(id: "temp_entry1", date: "2026-06-01", foodId: "temp_food1"),
            date: "2026-06-01"
        ))
        try harness.context.save()
        stubAllCreates(harness)
        harness.stub("POST", "/api/foods", status: 409, json: #"{"error": "A food with barcode 4001234567890 already exists"}"#)
        harness.stub("GET", "/api/foods", json: """
        {"foods": [{
            "id": "f-existing", "userId": "u1", "name": "Rice (server)", "servingSize": 100, "servingUnit": "g",
            "calories": 100, "protein": 10, "carbs": 20, "fat": 5, "fiber": 3, "isFavorite": false,
            "barcode": "4001234567890"
        }], "total": 1}
        """)

        let migrator = harness.migrator
        await migrator.migrate()

        #expect(migrator.state == .completed)
        #expect(harness.foodRepository.food(id: "f-existing") != nil)
        let entryBody = try #require(harness.recordedBodies("POST", "/api/entries").first)
        let entryCreate = try JSONDecoder().decode(EntryCreate.self, from: entryBody)
        #expect(entryCreate.foodId == "f-existing")
        #expect(harness.recordedRequests.count(where: { $0 == "POST /api/foods" }) == 1)
    }

    @Test("A resumed migration replays the same idempotency key for a row that may have committed")
    func resumeReusesIdempotencyKey() async throws {
        let harness = try RepositoryHarness(mode: .local)
        try harness.context.insert(LocalFood(food: harness.food(id: "temp_food1", name: "Local Rice")))
        try harness.context.save()
        stubAllCreates(harness)
        harness.stubError("POST", "/api/foods", code: .networkConnectionLost)

        let migrator = harness.migrator
        await migrator.migrate()
        guard case .failed = migrator.state else {
            Issue.record("expected the migration to fail on the food upload")
            return
        }

        harness.stub("POST", "/api/foods", json: """
        {"food": {
            "id": "f-server", "userId": "u1", "name": "Local Rice", "servingSize": 100, "servingUnit": "g",
            "calories": 100, "protein": 10, "carbs": 20, "fat": 5, "fiber": 3, "isFavorite": false
        }}
        """)
        await migrator.migrate()

        #expect(migrator.state == .completed)
        let keys = harness.recordedHeaders("POST", "/api/foods").map { $0["Idempotency-Key"] }
        #expect(keys.count == 2)
        #expect(keys[0] != nil)
        #expect(keys[0] == keys[1])
    }

    @Test("Dangling references upload as quick entries and dropped ingredients")
    func danglingReferencesDegradeGracefully() async throws {
        let harness = try RepositoryHarness(mode: .local)
        // Entry + recipe reference a food that no longer exists locally.
        try harness.context.insert(LocalRecipe(recipe: harness.recipe(
            id: "temp_recipe1",
            name: "Bowl",
            ingredientFoodId: "temp_gone"
        )))
        try harness.context.insert(LocalEntry(
            entry: harness.entry(id: "temp_entry1", date: "2026-06-01", foodId: "temp_gone"),
            date: "2026-06-01"
        ))
        try harness.context.save()
        stubAllCreates(harness)

        let migrator = harness.migrator
        await migrator.migrate()

        #expect(migrator.state == .completed)
        let recipeBody = try #require(harness.recordedBodies("POST", "/api/recipes").first)
        let recipeCreate = try JSONDecoder().decode(RecipeCreate.self, from: recipeBody)
        #expect(recipeCreate.ingredients.isEmpty)
        let entryBody = try #require(harness.recordedBodies("POST", "/api/entries").first)
        let entryCreate = try JSONDecoder().decode(EntryCreate.self, from: entryBody)
        #expect(entryCreate.foodId == nil)
        #expect(entryCreate.quickName == "Seed temp_entry1") // display fallback
        #expect(entryCreate.quickCalories == 100)
    }

    @Test("Local-mode supplement ingredients upload as inline backing foods")
    func supplementInlineIngredientsUploadInline() async throws {
        let harness = try RepositoryHarness(mode: .local)
        // Created through the repository like the Local-mode editor would.
        _ = try await harness.supplementRepository.createSupplement(SupplementCreate(
            name: "Magnesium",
            scheduleType: .daily,
            ingredients: [SupplementIngredientInput(
                foodId: nil,
                food: SupplementBackingFoodInput(
                    name: "Magnesium citrate", servingSize: 1, servingUnit: "g",
                    calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0,
                    ingredientsText: "300 mg"
                ),
                servings: 1,
                sortOrder: 0
            )]
        ))
        stubAllCreates(harness)

        let migrator = harness.migrator
        await migrator.migrate()

        #expect(migrator.state == .completed)
        let body = try #require(harness.recordedBodies("POST", "/api/supplements").first)
        let create = try JSONDecoder().decode(SupplementCreate.self, from: body)
        #expect(create.ingredients.count == 1)
        #expect(create.ingredients.first?.foodId == nil)
        #expect(create.ingredients.first?.food?.name == "Magnesium citrate")
        #expect(create.ingredients.first?.food?.ingredientsText == "300 mg")
    }

    @Test("A Local-mode supplement uploads its schedule rule in canonical form, with the legacy fields beside it")
    func supplementScheduleRuleUploadsCanonical() async throws {
        let harness = try RepositoryHarness(mode: .local)
        _ = try await harness.supplementRepository.createSupplement(SupplementCreate(
            name: "Magnesium",
            scheduleType: .specificDays,
            scheduleDays: [1, 4],
            scheduleStartDate: "2026-12-21",
            scheduleRule: "rrule:freq=weekly;interval=2;byday=th,mo",
            ingredients: []
        ))
        stubAllCreates(harness)

        let migrator = harness.migrator
        await migrator.migrate()

        #expect(migrator.state == .completed)
        let body = try #require(harness.recordedBodies("POST", "/api/supplements").first)
        let create = try JSONDecoder().decode(SupplementCreate.self, from: body)
        #expect(create.scheduleRule == "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH")
        #expect(create.scheduleType == .specificDays)
        #expect(create.scheduleDays == [1, 4])
        #expect(create.scheduleStartDate == "2026-12-21")
    }

    @Test("A Local-mode supplement uploads its reminder times")
    func supplementReminderTimesUpload() async throws {
        let harness = try RepositoryHarness(mode: .local)
        _ = try await harness.supplementRepository.createSupplement(SupplementCreate(
            name: "Magnesium",
            scheduleType: .daily,
            reminderTimes: ["08:00", "20:30"],
            ingredients: []
        ))
        stubAllCreates(harness)

        let migrator = harness.migrator
        await migrator.migrate()

        #expect(migrator.state == .completed)
        let body = try #require(harness.recordedBodies("POST", "/api/supplements").first)
        let create = try JSONDecoder().decode(SupplementCreate.self, from: body)
        #expect(create.reminderTimes == ["08:00", "20:30"])
    }

    @Test("A Local-mode supplement never uploads a schedule rule the server would refuse")
    func supplementScheduleRuleUnreadableIsNotUploaded() async throws {
        let harness = try RepositoryHarness(mode: .local)
        _ = try await harness.supplementRepository.createSupplement(SupplementCreate(
            name: "Magnesium",
            scheduleType: .everyOtherDay,
            scheduleRule: "FREQ=YEARLY;BYMONTH=1",
            ingredients: []
        ))
        stubAllCreates(harness)

        let migrator = harness.migrator
        await migrator.migrate()

        #expect(migrator.state == .completed)
        let body = try #require(harness.recordedBodies("POST", "/api/supplements").first)
        let create = try JSONDecoder().decode(SupplementCreate.self, from: body)
        #expect(create.scheduleRule == nil)
        #expect(create.scheduleType == .everyOtherDay)
    }

    @Test("A Local-mode supplement without a schedule rule uploads none")
    func supplementWithoutScheduleRuleUploadsNone() async throws {
        let harness = try RepositoryHarness(mode: .local)
        _ = try await harness.supplementRepository.createSupplement(SupplementCreate(
            name: "Magnesium", scheduleType: .daily, ingredients: []
        ))
        stubAllCreates(harness)

        await harness.migrator.migrate()

        let body = try #require(harness.recordedBodies("POST", "/api/supplements").first)
        let sent = try #require(JSONSerialization.jsonObject(with: body) as? [String: Any])
        #expect(sent["scheduleRule"] == nil)
    }

    @Test("wipeLocalData clears the store, the queue and the normalization marker")
    func wipeLocalDataClearsEverythingButKeepsMode() throws {
        let harness = try RepositoryHarness(mode: .synced)
        try seedLocalData(harness)
        harness.context.insert(PendingSyncOperation(seq: 1, operation: .deleteFood(id: "f-x", force: false)))
        try harness.context.save()
        harness.defaults.set(true, forKey: "migration_normalized")

        harness.migrator.wipeLocalData()

        #expect(harness.syncManager.queuedRows().isEmpty)
        #expect(harness.syncManager.pendingCount == 0)
        #expect(harness.foodRepository.searchLocal("Local").isEmpty)
        #expect(harness.entryRepository.entries(date: "2026-06-01").isEmpty)
        #expect(harness.recipeRepository.recipes().isEmpty)
        #expect(harness.weightRepository.entries().isEmpty)
        #expect(harness.supplementRepository.supplements().isEmpty)
        #expect(harness.supplementRepository.loggedSupplementIds(date: "2026-06-01").isEmpty)
        #expect(harness.goalsRepository.goals() == nil)
        #expect(harness.preferencesRepository.preferences() == nil)
        #expect(harness.entryRepository.isFastingDay(date: "2026-06-01") == false)
        #expect(harness.defaults.bool(forKey: "migration_normalized") == false)
        // Unlike discardLocalData, the mode is untouched (the caller decides).
        #expect(harness.appMode.mode == .synced)
        #expect(harness.recordedRequests.isEmpty)
    }

    @Test("Abandoning a failed migration clears the normalization marker")
    func abandonMigrationClearsNormalizationMarker() async throws {
        let harness = try RepositoryHarness(mode: .local)
        try seedLocalData(harness)
        stubAllCreates(harness)
        harness.stub("POST", "/api/foods", status: 500, json: #"{"error": "boom"}"#)

        let migrator = harness.migrator
        await migrator.migrate()
        guard case .failed = migrator.state else {
            Issue.record("expected the migration to fail on the food upload")
            return
        }
        // The partial run normalized the store and left the marker behind.
        #expect(harness.defaults.bool(forKey: "migration_normalized") == true)

        // "Continue without account": data stays, marker must not survive —
        // a later sign-in (possibly another account) needs re-normalization.
        migrator.abandonMigration()

        #expect(harness.defaults.bool(forKey: "migration_normalized") == false)
        #expect(migrator.state == .idle)
        #expect(harness.appMode.mode == .local)
        #expect(harness.foodRepository.searchLocal("Local Rice").count == 1)
    }

    @Test("discardLocalData wipes the store and queue, then flips to synced")
    func discardWipesEverything() throws {
        let harness = try RepositoryHarness(mode: .local)
        try seedLocalData(harness)
        harness.context.insert(PendingSyncOperation(seq: 1, operation: .deleteFood(id: "f-x", force: false)))
        try harness.context.save()

        harness.migrator.discardLocalData()

        #expect(harness.appMode.mode == .synced)
        #expect(harness.syncManager.queuedRows().isEmpty)
        #expect(harness.foodRepository.favorites().isEmpty)
        #expect(harness.foodRepository.searchLocal("Local").isEmpty)
        #expect(harness.entryRepository.entries(date: "2026-06-01").isEmpty)
        #expect(harness.weightRepository.entries().isEmpty)
        #expect(harness.supplementRepository.supplements().isEmpty)
        #expect(harness.goalsRepository.goals() == nil)
        #expect(harness.preferencesRepository.preferences() == nil)
        #expect(harness.recordedRequests.isEmpty)
    }
}
