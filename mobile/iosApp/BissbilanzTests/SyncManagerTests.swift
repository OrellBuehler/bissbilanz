@testable import Bissbilanz
import Foundation
import SwiftData
import Testing

@Suite("Sync manager drain semantics")
@MainActor
struct SyncManagerTests {
    private func makeFoodCreate(name: String = "Skyr") -> FoodCreate {
        FoodCreate(
            name: name, servingSize: 150, servingUnit: .g,
            calories: 98, protein: 16, carbs: 6, fat: 0.2, fiber: 0
        )
    }

    /// Waits until the drain has sent `request`, so a test can act while it is in flight.
    private func waitUntilSent(_ request: String, by harness: RepositoryHarness) async throws {
        var waited = 0
        while !harness.recordedRequests.contains(request), waited < 2000 {
            try await Task.sleep(for: .milliseconds(10))
            waited += 10
        }
        try #require(harness.recordedRequests.contains(request))
    }

    @Test("Successful drain uploads FIFO and empties the queue")
    func successfulDrainUploadsFIFO() async throws {
        let harness = try RepositoryHarness()
        harness.stub("POST", "/api/foods", json: """
        {"food": {
            "id": "f-server", "userId": "u1", "name": "Skyr", "servingSize": 150, "servingUnit": "g",
            "calories": 98, "protein": 16, "carbs": 6, "fat": 0.2, "fiber": 0, "isFavorite": false
        }}
        """)
        harness.stub("POST", "/api/goals", json: "{}")

        // Creates always have their optimistic local row (repositories write
        // it before enqueueing) — a missing row means "deleted while in
        // flight" and would enqueue a compensating delete.
        let tempId = LocalStore.makeTempId()
        let temp = try FoodRepository.makeFood(from: makeFoodCreate(), id: tempId)
        harness.context.insert(LocalFood(food: temp))
        try harness.context.save()
        harness.syncManager.enqueue(.createFood(body: makeFoodCreate(), localId: tempId))
        harness.syncManager.enqueue(.setGoals(body: .defaults))

        let drained = await harness.syncManager.drainPendingQueue()

        #expect(drained == 2)
        #expect(harness.syncManager.queuedRows().isEmpty)
        #expect(harness.syncManager.pendingCount == 0)
        #expect(harness.recordedRequests == ["POST /api/foods", "POST /api/goals"])
        #expect(harness.syncManager.errors.isEmpty)
    }

    @Test("4xx responses park the operation for review instead of deleting it")
    func clientErrorParksOperation() async throws {
        let harness = try RepositoryHarness()
        harness.stub("POST", "/api/foods", status: 400, json: #"{"error": "invalid"}"#)
        harness.stub("POST", "/api/goals", json: "{}")

        harness.syncManager.enqueue(.createFood(body: makeFoodCreate(), localId: LocalStore.makeTempId()))
        harness.syncManager.enqueue(.setGoals(body: .defaults))

        await harness.syncManager.drainPendingQueue()

        // The rejected op is parked (kept, out of the drain), draining continued with the next op.
        #expect(harness.syncManager.queuedRows().map(\.type) == ["create_food"])
        #expect(harness.syncManager.parkedRows().map(\.type) == ["create_food"])
        #expect(harness.syncManager.parkedRows().first?.failureReason == "HTTP 400")
        #expect(harness.syncManager.pendingCount == 0)
        #expect(harness.syncManager.failedCount == 1)
        #expect(harness.syncManager.errors.count == 1)
        #expect(harness.syncManager.errors.first?.contains("HTTP 400") == true)
        #expect(harness.recordedRequests.contains("POST /api/goals"))
    }

    @Test("A duplicate-barcode 409 parks the edit with the other food's name")
    func duplicateBarcodeConflictParksWithReadableReason() async throws {
        let harness = try RepositoryHarness()
        harness.stub(
            "PATCH", "/api/foods/f1", status: 409,
            json: #"{"error": "A food with barcode 5449000169327 already exists: \"Coca-Cola Zero Zero\""}"#
        )
        try harness.context.insert(LocalFood(food: harness.food(id: "f1", name: "Cola")))
        try harness.context.save()

        harness.syncManager.enqueue(.updateFood(id: "f1", body: makeFoodCreate(name: "Cola")))
        await harness.syncManager.drainPendingQueue()

        let reason = L10n.syncBarcodeInUse(by: "Coca-Cola Zero Zero")
        #expect(harness.syncManager.parkedRows().first?.failureReason == reason)
        let banner = try #require(harness.syncManager.errors.first)
        #expect(banner.contains(reason))
        #expect(banner.contains("update food \"Cola\""))
        #expect(banner.contains("f1") == false)
    }

    @Test("409 bodies map to readable parked reasons")
    func conflictReasonMapping() {
        func body(_ json: String) -> Data? { json.data(using: .utf8) }
        #expect(SyncManager.conflictReason(body: body(#"{"error": "duplicate_barcode"}"#)) == L10n.syncBarcodeInUse)
        #expect(
            SyncManager.conflictReason(
                body: body(#"{"error": "A food with barcode 1 already exists: \"unknown\""}"#)
            ) == L10n.syncBarcodeInUse
        )
        #expect(
            SyncManager.conflictReason(body: body(#"{"error": "A food with barcode 1 already exists: \"Skyr\""}"#))
                == L10n.syncBarcodeInUse(by: "Skyr")
        )
        #expect(
            SyncManager.conflictReason(body: body(#"{"error": "Name already taken"}"#)) == "Name already taken"
        )
        #expect(SyncManager.conflictReason(body: body(#"{"error": "duplicate_entry"}"#)) == L10n.syncConflictGeneric)
        #expect(SyncManager.conflictReason(body: body("not json")) == L10n.syncConflictGeneric)
        #expect(SyncManager.conflictReason(body: nil) == L10n.syncConflictGeneric)
    }

    @Test("409 bodies yield a stable code, and only user-fixable ones skip Sentry")
    func conflictCodeClassification() {
        func body(_ json: String) -> Data? { json.data(using: .utf8) }
        #expect(SyncManager.conflictCode(body: body(#"{"error": "duplicate_barcode"}"#)) == "duplicate_barcode")
        #expect(SyncManager.conflictCode(body: body(#"{"error": "duplicate_entry"}"#)) == "duplicate_entry")
        #expect(
            SyncManager.conflictCode(
                body: body(#"{"error": "A food with barcode 5449000169327 already exists: \"Skyr\""}"#)
            ) == "duplicate_barcode"
        )
        #expect(
            SyncManager.conflictCode(body: body(#"{"error": "Favorite meal timeframes overlap"}"#))
                == "Favorite meal timeframes overlap"
        )
        #expect(SyncManager.conflictCode(body: body(#"{"error": "   "}"#)) == nil)
        #expect(SyncManager.conflictCode(body: body("not json")) == nil)
        #expect(SyncManager.conflictCode(body: nil) == nil)

        #expect(SyncManager.isUserActionableConflict("duplicate_barcode"))
        #expect(SyncManager.isUserActionableConflict("duplicate_entry"))
        #expect(!SyncManager.isUserActionableConflict("Favorite meal timeframes overlap"))
        #expect(!SyncManager.isUserActionableConflict("stale_preview"))
    }

    @Test("A parked op is not sent again until retried, and uploads once the server accepts it")
    func parkedOperationWaitsForRetry() async throws {
        let harness = try RepositoryHarness()
        harness.stub("POST", "/api/goals", status: 422, json: #"{"error": "invalid"}"#)

        harness.syncManager.enqueue(.setGoals(body: .defaults))
        await harness.syncManager.drainPendingQueue()
        await harness.syncManager.drainPendingQueue()

        #expect(harness.recordedRequests == ["POST /api/goals"])
        let parked = try #require(harness.syncManager.parkedRows().first)

        harness.stub("POST", "/api/goals", json: "{}")
        harness.syncManager.retryParked(parked)
        await harness.syncManager.drainPendingQueue()

        #expect(harness.recordedRequests == ["POST /api/goals", "POST /api/goals"])
        #expect(harness.syncManager.queuedRows().isEmpty)
        #expect(harness.syncManager.failedCount == 0)
    }

    @Test("Discarding deletes a parked op and never touches a live queued one")
    func discardParkedOnlyDeletesParkedRows() async throws {
        let harness = try RepositoryHarness()
        harness.stub("POST", "/api/goals", status: 400, json: #"{"error": "invalid"}"#)

        harness.syncManager.enqueue(.setGoals(body: .defaults))
        await harness.syncManager.drainPendingQueue()
        harness.syncManager.enqueue(.deleteFood(id: "f1", force: false))
        let live = try #require(harness.syncManager.queuedRows().first { $0.failedAt == nil })
        let parked = try #require(harness.syncManager.parkedRows().first)

        harness.syncManager.discardParked(live)
        #expect(harness.syncManager.queuedRows().count == 2)

        harness.syncManager.discardParked(parked)
        #expect(harness.syncManager.queuedRows().map(\.type) == ["delete_food"])
        #expect(harness.syncManager.failedCount == 0)
        #expect(harness.syncManager.pendingCount == 1)
    }

    @Test("Timeouts and rate limits back off instead of parking")
    func transientClientStatusesBackOff() async throws {
        for status in [408, 425, 429] {
            let harness = try RepositoryHarness()
            harness.stub("POST", "/api/goals", status: status, json: #"{"error": "slow down"}"#)

            harness.syncManager.enqueue(.setGoals(body: .defaults))
            await harness.syncManager.drainPendingQueue()

            #expect(harness.syncManager.parkedRows().isEmpty)
            #expect(harness.syncManager.queuedRows().first?.retryCount == 1)
        }
    }

    @Test("A create_entry 404 for a real foodId reports a missing reference, not a remote delete")
    func createEntry404WithRealFoodIdReportsReferenceMissing() async throws {
        let harness = try RepositoryHarness()
        harness.stub("POST", "/api/entries", status: 404, json: #"{"error": "Food not found"}"#)

        // The referenced foodId is a real (already-synced) server id, not a
        // `temp_` one — this can only be the server's ownership check failing
        // because the food was deleted before this offline create drained.
        harness.syncManager.enqueue(.createEntry(
            body: EntryCreate(foodId: "real-food-id", mealType: "lunch", servings: 1, date: "2026-06-01"),
            localId: LocalStore.makeTempId()
        ))

        let drained = await harness.syncManager.drainPendingQueue()

        // Parked, not deleted: the user's logged meal stays visible with the reason.
        #expect(drained == 0)
        #expect(harness.syncManager.parkedRows().count == 1)
        #expect(harness.syncManager.conflictNotices.first?.contains("no longer exists") == true)
        #expect(harness.syncManager.conflictNotices.first?.contains("deleted on another device") == false)
    }

    @Test("A create_entry 404 names the food and day, and reports it via onFoodReferenceMissing")
    func createEntry404NamesFoodAndReportsMissingReference() async throws {
        let harness = try RepositoryHarness()
        harness.stub("POST", "/api/entries", status: 404, json: #"{"error": "Food not found"}"#)
        // Seed the local food mirror so the notice can name it, mirroring what
        // the create's optimistic local row would already hold.
        try harness.context.insert(LocalFood(food: harness.food(id: "real-food-id", name: "Skyr")))
        try harness.context.save()

        var reportedMissingFoodIds: Set<String>?
        harness.syncManager.onFoodReferenceMissing = { reportedMissingFoodIds = $0 }

        harness.syncManager.enqueue(.createEntry(
            body: EntryCreate(foodId: "real-food-id", mealType: "lunch", servings: 1, date: "2026-06-01"),
            localId: LocalStore.makeTempId()
        ))

        let drained = await harness.syncManager.drainPendingQueue()

        #expect(drained == 0)
        #expect(harness.syncManager.parkedRows().count == 1)
        #expect(harness.syncManager.conflictNotices.first?.contains("Skyr") == true)
        #expect(harness.syncManager.conflictNotices.first?.contains("2026-06-01") == true)
        #expect(reportedMissingFoodIds == Set(["real-food-id"]))
    }

    @Test("A create_entry 404 for a foodId not in the local mirror falls back to generic wording")
    func createEntry404WithUncachedFoodFallsBackToGenericWording() async throws {
        let harness = try RepositoryHarness()
        harness.stub("POST", "/api/entries", status: 404, json: #"{"error": "Food not found"}"#)

        harness.syncManager.enqueue(.createEntry(
            body: EntryCreate(foodId: "uncached-food-id", mealType: "lunch", servings: 1, date: "2026-06-01"),
            localId: LocalStore.makeTempId()
        ))

        await harness.syncManager.drainPendingQueue()

        #expect(harness.syncManager.conflictNotices.first?.contains("that food") == true)
    }

    @Test("A 404 on a non-create op is still reported as deleted elsewhere")
    func nonCreateOp404StillReportsDeletedElsewhere() async throws {
        let harness = try RepositoryHarness()
        harness.stub("PATCH", "/api/weight/w1", status: 404, json: #"{"error": "not found"}"#)

        harness.syncManager.enqueue(.updateWeight(id: "w1", body: WeightUpdate(weightKg: 80)))

        let drained = await harness.syncManager.drainPendingQueue()

        #expect(drained == 1)
        #expect(harness.syncManager.queuedRows().isEmpty)
        #expect(harness.syncManager.conflictNotices.first?.contains("deleted on another device") == true)
    }

    @Test("5xx ends the drain so the ops behind it keep their retry count, and the op is retried indefinitely")
    func serverErrorEndsDrainAndNeverDrops() async throws {
        let harness = try RepositoryHarness()
        harness.stub("POST", "/api/foods", status: 500, json: #"{"error": "boom"}"#)
        harness.stub("POST", "/api/goals", json: "{}")

        harness.syncManager.enqueue(.createFood(body: makeFoodCreate(), localId: LocalStore.makeTempId()))
        harness.syncManager.enqueue(.setGoals(body: .defaults))

        // First drain: createFood is backed off (retryCount 1) and the drain ENDS.
        // setGoals is not attempted — a 5xx indicts the server, not the operation, so
        // pushing on would charge a retry to every queued op and five drains of a
        // one-minute outage would dead-letter the lot.
        await harness.syncManager.drainPendingQueue()
        #expect(harness.syncManager.queuedRows().map(\.type) == ["create_food", "set_goals"])
        #expect(harness.syncManager.queuedRows().first?.retryCount == 1)
        #expect(harness.syncManager.queuedRows().last?.retryCount == 0)
        #expect(!harness.recordedRequests.contains("POST /api/goals"))
        harness.syncManager.resetBackoffForTesting()

        // Attempts 2...12: createFood keeps failing and re-backing off, and the op behind
        // it keeps its untouched count. The old five-retry cap is gone — a one-minute deploy
        // restart or a long outage must never cost the user an offline-logged change.
        // Reset the backoff after each so the next drain picks it up without a real delay.
        for expectedRetry in 2 ... 12 {
            await harness.syncManager.drainPendingQueue()
            #expect(harness.syncManager.queuedRows().count == 2)
            #expect(harness.syncManager.queuedRows().first?.retryCount == expectedRetry)
            #expect(harness.syncManager.queuedRows().last?.retryCount == 0)
            #expect(harness.syncManager.parkedRows().isEmpty)
            harness.syncManager.resetBackoffForTesting()
        }
        #expect(harness.syncManager.errors.isEmpty)

        // The backoff is capped (5 minutes plus jitter), not exponential without bound.
        await harness.syncManager.drainPendingQueue()
        let gate = try #require(harness.syncManager.queuedRows().first?.nextAttemptAt)
        #expect(gate.timeIntervalSinceNow <= 5 * 60 + 1)
    }

    @Test("A 2xx create with an unreadable body is parked and does not stop the ops behind it")
    func unreadableCreateResponseIsParked() async throws {
        let harness = try RepositoryHarness()
        // 200 with a body this build cannot decode: the server already applied the create,
        // so retrying would only replay the same response. Park it so it stays visible.
        harness.stub("POST", "/api/foods", json: #"{"food": {"id": "f-server"}}"#)
        harness.stub("POST", "/api/goals", json: "{}")

        harness.syncManager.enqueue(.createFood(body: makeFoodCreate(), localId: LocalStore.makeTempId()))
        harness.syncManager.enqueue(.setGoals(body: .defaults))

        let drained = await harness.syncManager.drainPendingQueue()

        #expect(drained == 1)
        #expect(harness.syncManager.parkedRows().map(\.type) == ["create_food"])
        #expect(harness.syncManager.pendingCount == 0)
        #expect(harness.recordedRequests.contains("POST /api/goals"))
    }

    @Test("A 2xx non-create with an unreadable body counts as uploaded and leaves the queue")
    func unreadableUpdateResponseIsDropped() async throws {
        let harness = try RepositoryHarness()
        harness.stub("POST", "/api/goals", json: #"{"goals": "unreadable"}"#)

        harness.syncManager.enqueue(.setGoals(body: .defaults))
        let drained = await harness.syncManager.drainPendingQueue()

        #expect(drained == 1)
        #expect(harness.syncManager.queuedRows().isEmpty)
    }

    @Test("A final 401 stops draining and keeps the queue")
    func unauthorizedStopsDraining() async throws {
        let harness = try RepositoryHarness()
        harness.stub("POST", "/api/foods", status: 401, json: #"{"error": "unauthorized"}"#)
        harness.stub("POST", "/api/goals", json: "{}")

        harness.syncManager.enqueue(.createFood(body: makeFoodCreate(), localId: LocalStore.makeTempId()))
        harness.syncManager.enqueue(.setGoals(body: .defaults))

        await harness.syncManager.drainPendingQueue()

        #expect(harness.syncManager.queuedRows().count == 2)
        #expect(harness.syncManager.errors.first?.contains("Session expired") == true)
        #expect(!harness.recordedRequests.contains("POST /api/goals"))
    }

    @Test("Offline drain is a no-op")
    func offlineDrainDoesNothing() async throws {
        let harness = try RepositoryHarness(online: false)
        harness.stub("POST", "/api/goals", json: "{}")

        harness.syncManager.enqueue(.setGoals(body: .defaults))
        let drained = await harness.syncManager.drainPendingQueue()

        #expect(drained == 0)
        #expect(harness.syncManager.queuedRows().count == 1)
        #expect(harness.recordedRequests.isEmpty)
    }

    @Test("Local mode never enqueues and never drains")
    func localModeNoEnqueueNoDrain() async throws {
        let harness = try RepositoryHarness(mode: .local)
        harness.stub("POST", "/api/goals", json: "{}")

        harness.syncManager.enqueue(.setGoals(body: .defaults))
        let drained = await harness.syncManager.drainPendingQueue()

        #expect(drained == 0)
        #expect(harness.syncManager.queuedRows().isEmpty)
        #expect(harness.recordedRequests.isEmpty)
    }

    @Test("Offline create chain: the queued entry create uploads the server food id")
    func offlineCreateChainRemapsQueuedEntryPayload() async throws {
        let harness = try RepositoryHarness(online: false)
        harness.stub("POST", "/api/foods", json: """
        {"food": {
            "id": "f-server", "userId": "u1", "name": "Skyr", "servingSize": 150, "servingUnit": "g",
            "calories": 98, "protein": 16, "carbs": 6, "fat": 0.2, "fiber": 0, "isFavorite": false
        }}
        """)
        harness.stub("POST", "/api/entries", json: """
        {"entry": {"id": "e-server", "userId": "u1", "date": "2026-06-01", "mealType": "lunch", "servings": 1}}
        """)

        // Offline: both creates queue up, nothing drains.
        let temp = try await harness.foodRepository.createFood(makeFoodCreate())
        _ = try await harness.entryRepository.createEntry(
            EntryCreate(foodId: temp.id, mealType: "lunch", servings: 1, date: "2026-06-01"),
            food: temp
        )
        #expect(harness.syncManager.queuedRows().count == 2)
        #expect(harness.recordedRequests.isEmpty)

        // Back online: the food create drains first and the queued entry
        // payload must be rewritten to the server food id before it uploads.
        harness.connectivity.isOnline = true
        let drained = await harness.syncManager.drainPendingQueue()

        #expect(drained == 2)
        let entryBody = try #require(harness.recordedBodies("POST", "/api/entries").first)
        let entryCreate = try JSONDecoder().decode(EntryCreate.self, from: entryBody)
        #expect(entryCreate.foodId == "f-server")
        #expect(harness.entryRepository.entries(date: "2026-06-01").first?.foodId == "f-server")
        #expect(harness.syncManager.queuedRows().isEmpty)
    }

    @Test("A temp food id held across a drain is resolved by the repositories")
    func staleTempFoodIdResolvesAfterDrain() async throws {
        let harness = try RepositoryHarness()
        harness.stub("POST", "/api/foods", json: """
        {"food": {
            "id": "f-server-stale", "userId": "u1", "name": "Skyr", "servingSize": 150, "servingUnit": "g",
            "calories": 98, "protein": 16, "carbs": 6, "fat": 0.2, "fiber": 0, "isFavorite": false
        }}
        """)
        harness.stub("POST", "/api/entries", json: """
        {"entry": {"id": "e-server", "userId": "u1", "date": "2026-06-01", "mealType": "lunch", "servings": 1}}
        """)
        harness.stub("PUT", "/api/foods/f-server-stale/labels", json: #"{"labels": [], "dropped": []}"#)

        let stale = try await harness.foodRepository.createFood(makeFoodCreate())
        await harness.syncManager.drainPendingQueue()
        #expect(harness.foodRepository.food(id: stale.id)?.id == "f-server-stale")

        _ = try await harness.entryRepository.createEntry(
            EntryCreate(foodId: stale.id, mealType: "lunch", servings: 1, date: "2026-06-01"),
            food: stale
        )
        let labelled = try await harness.foodRepository.addGeneratedLabels(id: stale.id, labels: ["yogurt"])
        #expect(labelled.id == "f-server-stale")

        await harness.syncManager.drainPendingQueue()
        let entryBody = try #require(harness.recordedBodies("POST", "/api/entries").first)
        #expect(try JSONDecoder().decode(EntryCreate.self, from: entryBody).foodId == "f-server-stale")
        #expect(harness.entryRepository.entries(date: "2026-06-01").first?.foodId == "f-server-stale")
        #expect(harness.recordedRequests.contains("PUT /api/foods/f-server-stale/labels"))
        #expect(harness.syncManager.parkedRows().isEmpty)
        #expect(harness.syncManager.queuedRows().isEmpty)
    }

    @Test("A queued entry create for an already drained temp food is rewritten, not parked")
    func drainRewritesDrainedTempReference() async throws {
        let harness = try RepositoryHarness()
        harness.stub("POST", "/api/entries", json: """
        {"entry": {"id": "e-server", "userId": "u1", "date": "2026-06-01", "mealType": "lunch", "servings": 1}}
        """)

        let tempFoodId = LocalStore.makeTempId()
        let localEntryId = LocalStore.makeTempId()
        let create = EntryCreate(foodId: tempFoodId, mealType: "lunch", servings: 1, date: "2026-06-01")
        harness.context.insert(LocalEntry(
            entry: EntryFactory.makeEntry(from: create, id: localEntryId, food: nil, recipe: nil),
            date: "2026-06-01"
        ))
        try harness.context.save()
        harness.syncManager.enqueue(.createEntry(body: create, localId: localEntryId))

        await harness.syncManager.drainPendingQueue()
        #expect(harness.syncManager.parkedRows().map(\.type) == ["create_entry"])
        #expect(harness.recordedRequests.isEmpty)

        TempIdMap.record(from: tempFoodId, to: "f-server-parked")
        harness.syncManager.retryAllParked()
        harness.syncManager.resetBackoffForTesting()
        let drained = await harness.syncManager.drainPendingQueue()

        #expect(drained == 1)
        let entryBody = try #require(harness.recordedBodies("POST", "/api/entries").first)
        #expect(try JSONDecoder().decode(EntryCreate.self, from: entryBody).foodId == "f-server-parked")
        #expect(harness.syncManager.parkedRows().isEmpty)
        #expect(harness.syncManager.queuedRows().isEmpty)
    }

    @Test("Temp id resolutions only record temp ids and fall back to the id itself")
    func tempIdMapRecordsAndResolves() {
        let tempId = LocalStore.makeTempId()
        #expect(TempIdMap.resolved(tempId) == tempId)
        TempIdMap.record(from: tempId, to: "srv-1")
        TempIdMap.record(from: "plain-id", to: "srv-2")
        #expect(TempIdMap.lookup(tempId) == "srv-1")
        #expect(TempIdMap.resolved(tempId) == "srv-1")
        #expect(TempIdMap.lookup("plain-id") == nil)
        #expect(TempIdMap.resolved("plain-id") == "plain-id")
    }

    @Test("Offline create chain: queued recipe ingredients remap to the server food id")
    func offlineCreateChainRemapsQueuedRecipeIngredients() async throws {
        let harness = try RepositoryHarness(online: false)
        harness.stub("POST", "/api/foods", json: """
        {"food": {
            "id": "f-server", "userId": "u1", "name": "Skyr", "servingSize": 150, "servingUnit": "g",
            "calories": 98, "protein": 16, "carbs": 6, "fat": 0.2, "fiber": 0, "isFavorite": false
        }}
        """)
        harness.stub("POST", "/api/recipes", json: """
        {"recipe": {"id": "r-server", "userId": "u1", "name": "Bowl", "totalServings": 2, "isFavorite": false}}
        """)

        let temp = try await harness.foodRepository.createFood(makeFoodCreate())
        _ = try await harness.recipeRepository.createRecipe(RecipeCreate(
            name: "Bowl",
            totalServings: 2,
            ingredients: [RecipeIngredientInput(foodId: temp.id, quantity: 80, servingUnit: .g)]
        ))

        harness.connectivity.isOnline = true
        let drained = await harness.syncManager.drainPendingQueue()

        #expect(drained == 2)
        let recipeBody = try #require(harness.recordedBodies("POST", "/api/recipes").first)
        let recipeCreate = try JSONDecoder().decode(RecipeCreate.self, from: recipeBody)
        #expect(recipeCreate.ingredients.map(\.foodId) == ["f-server"])
        #expect(harness.syncManager.queuedRows().isEmpty)
    }

    @Test("Offline create chain: a queued supplement log remaps to the server supplement id")
    func offlineCreateChainRemapsQueuedSupplementLog() async throws {
        let harness = try RepositoryHarness(online: false)
        harness.stub("POST", "/api/supplements", json: """
        {"supplement": {
            "id": "s-server", "userId": "u1", "name": "Magnesium",
            "scheduleType": "daily", "isActive": true, "sortOrder": 0, "ingredients": []
        }}
        """)
        harness.stub("POST", "/api/supplements/s-server/log", json: """
        {"log": {"supplementId": "s-server", "date": "2026-06-01", "takenAt": "2026-06-01T08:00:00Z", "entryIds": []}}
        """)

        let temp = try await harness.supplementRepository.createSupplement(
            SupplementCreate(name: "Magnesium", scheduleType: .daily, ingredients: [])
        )
        try await harness.supplementRepository.logSupplement(id: temp.id, date: "2026-06-01")

        harness.connectivity.isOnline = true
        let drained = await harness.syncManager.drainPendingQueue()

        #expect(drained == 2)
        // The queued log was re-keyed: it POSTed against the server id.
        #expect(harness.recordedRequests == ["POST /api/supplements", "POST /api/supplements/s-server/log"])
        #expect(harness.syncManager.queuedRows().isEmpty)
    }

    @Test("A chained entry create waits for its still-backed-off food create instead of failing")
    func chainedEntryCreateWaitsForBackedOffFoodCreate() async throws {
        let harness = try RepositoryHarness()
        harness.stub("POST", "/api/foods", status: 500, json: #"{"error": "boom"}"#)
        // No /api/entries stub — an unstubbed request would 404, so the test
        // fails loudly if the entry create is (wrongly) attempted early.

        let tempFoodId = LocalStore.makeTempId()
        harness.syncManager.enqueue(.createFood(body: makeFoodCreate(), localId: tempFoodId))
        harness.syncManager.enqueue(.createEntry(
            body: EntryCreate(foodId: tempFoodId, mealType: "lunch", servings: 1, date: "2026-06-01"),
            localId: LocalStore.makeTempId()
        ))

        // Drain 1: the food create 500s, backs off (retryCount 1), and a
        // server-scoped failure ends the drain before it ever reaches the
        // entry create behind it.
        let firstDrain = await harness.syncManager.drainPendingQueue()
        #expect(firstDrain == 0)
        #expect(harness.recordedRequests == ["POST /api/foods"])
        #expect(harness.syncManager.queuedRows().map(\.type) == ["create_food", "create_entry"])
        #expect(harness.syncManager.queuedRows().first?.retryCount == 1)

        // Drain 2: `nextDueRow` now skips the backed-off food create, so the
        // entry create — still referencing its `temp_` foodId — becomes the
        // head of the queue. It must wait rather than upload a request that
        // can only fail (a `temp_` id is never valid UUID shape).
        let secondDrain = await harness.syncManager.drainPendingQueue()
        #expect(secondDrain == 0)
        #expect(harness.recordedRequests == ["POST /api/foods"])
        #expect(harness.syncManager.queuedRows().count == 2)
        #expect(harness.syncManager.queuedRows().last?.retryCount == 1)
        #expect(harness.syncManager.errors.isEmpty)
        #expect(harness.syncManager.conflictNotices.isEmpty)
    }

    @Test("A chained entry create is parked along with the parked food create it depends on")
    func chainedEntryCreateParksWithParkedFoodCreate() async throws {
        let harness = try RepositoryHarness()
        harness.stub("POST", "/api/foods", status: 400, json: #"{"error": "invalid"}"#)
        // No /api/entries stub: the entry create must never be attempted —
        // its referenced food was never created, so there is nothing to POST.

        let tempFoodId = LocalStore.makeTempId()
        harness.syncManager.enqueue(.createFood(body: makeFoodCreate(), localId: tempFoodId))
        harness.syncManager.enqueue(.createEntry(
            body: EntryCreate(foodId: tempFoodId, mealType: "lunch", servings: 1, date: "2026-06-01"),
            localId: LocalStore.makeTempId()
        ))

        // The food create 400s and is parked; the entry create right behind it
        // depends on a create that will not resolve until the user retries it,
        // so it is parked too instead of waiting forever, and never hits the network.
        let drained = await harness.syncManager.drainPendingQueue()
        #expect(drained == 0)
        #expect(harness.syncManager.parkedRows().map(\.type) == ["create_food", "create_entry"])
        #expect(harness.syncManager.pendingCount == 0)
        #expect(harness.recordedRequests == ["POST /api/foods"])
        #expect(harness.syncManager.hasPending(table: "foods") == false)
        #expect(harness.syncManager.pendingAffectedIds(table: "foods").isEmpty)

        // Discarding the food create leaves nothing to resolve the reference.
        harness.syncManager.discardParked(try #require(harness.syncManager.parkedRows().first))
        harness.syncManager.retryParked(try #require(harness.syncManager.parkedRows().first))
        harness.syncManager.resetBackoffForTesting()
        await harness.syncManager.drainPendingQueue()
        #expect(harness.syncManager.parkedRows().map(\.type) == ["create_entry"])
        #expect(harness.syncManager.pendingCount == 0)
        #expect(harness.recordedRequests == ["POST /api/foods"])
    }

    @Test("A parked update does not hold back server refreshes for its table")
    func parkedUpdateDoesNotBlockRefresh() async throws {
        let harness = try RepositoryHarness()
        harness.stub("POST", "/api/goals", status: 400, json: #"{"error": "invalid"}"#)

        harness.syncManager.enqueue(.setGoals(body: .defaults))
        #expect(harness.syncManager.hasPending(table: "goals"))

        await harness.syncManager.drainPendingQueue()
        #expect(harness.syncManager.parkedRows().count == 1)
        #expect(harness.syncManager.hasPending(table: "goals") == false)
    }

    @Test("Connectivity failures stop draining without consuming the retry budget")
    func connectivityFailureDoesNotConsumeRetries() async throws {
        let harness = try RepositoryHarness()
        // The connectivity monitor still reports the optimistic online default,
        // but the request fails at the transport level (offline launch).
        harness.stubError("POST", "/api/goals", code: .notConnectedToInternet)

        harness.syncManager.enqueue(.setGoals(body: .defaults))
        for _ in 0 ..< 6 {
            await harness.syncManager.drainPendingQueue()
        }

        // Still queued, with an untouched retry budget.
        #expect(harness.syncManager.queuedRows().count == 1)
        #expect(harness.syncManager.queuedRows().first?.retryCount == 0)

        // Once the connection is back the op uploads normally.
        harness.stub("POST", "/api/goals", json: "{}")
        let drained = await harness.syncManager.drainPendingQueue()
        #expect(drained == 1)
        #expect(harness.syncManager.queuedRows().isEmpty)
    }

    @Test("Operations enqueued during an active drain are uploaded by that drain")
    func opsEnqueuedDuringDrainAreProcessed() async throws {
        let harness = try RepositoryHarness()
        harness.stub("POST", "/api/goals", json: "{}", delayMs: 500)
        harness.stub("DELETE", "/api/foods/f1", json: "{}")

        harness.syncManager.enqueue(.setGoals(body: .defaults))
        let drainTask = Task { await harness.syncManager.drainPendingQueue() }
        // Let the drain start and suspend on the delayed response, then
        // enqueue another op mid-drain (its scheduleDrain is a no-op here).
        try await Task.sleep(for: .milliseconds(100))
        harness.syncManager.enqueue(.deleteFood(id: "f1", force: false))

        let drained = await drainTask.value

        #expect(drained == 2)
        #expect(harness.syncManager.queuedRows().isEmpty)
        #expect(harness.recordedRequests == ["POST /api/goals", "DELETE /api/foods/f1"])
    }

    @Test("A queued delete drains successfully against a real 204 empty body")
    func deleteAgainstEmpty204Succeeds() async throws {
        let harness = try RepositoryHarness()
        // A genuine No Content response: status 204 with a 0-byte body — exactly
        // what every server DELETE returns. Regression guard for the decode that
        // used to throw "Unexpected end of file" and dead-letter every delete
        // (the prior tests stubbed `{}`, a 2-byte body that decodes fine and hid
        // the bug).
        harness.stub("DELETE", "/api/foods/f1", status: 204, json: "")

        harness.syncManager.enqueue(.deleteFood(id: "f1", force: false))
        let drained = await harness.syncManager.drainPendingQueue()

        #expect(drained == 1)
        #expect(harness.syncManager.queuedRows().isEmpty)
        #expect(harness.syncManager.errors.isEmpty)
    }

    @Test("Deleting a temp row while its create is in flight does not resurrect it")
    func deleteDuringInFlightCreateDoesNotResurrect() async throws {
        let harness = try RepositoryHarness()
        harness.stub("POST", "/api/foods", json: """
        {"food": {
            "id": "f-server", "userId": "u1", "name": "Skyr", "servingSize": 150, "servingUnit": "g",
            "calories": 98, "protein": 16, "carbs": 6, "fat": 0.2, "fiber": 0, "isFavorite": false
        }}
        """, delayMs: 500)
        harness.stub("DELETE", "/api/foods/f-server", json: "{}")

        let temp = try await harness.foodRepository.createFood(makeFoodCreate())
        let drainTask = Task { await harness.syncManager.drainPendingQueue() }
        // Delete the temp row while the POST is in flight.
        try await Task.sleep(for: .milliseconds(100))
        try await harness.foodRepository.deleteFood(id: temp.id)

        _ = await drainTask.value

        // The server record is not re-inserted locally; instead its deletion
        // was enqueued and drained.
        #expect(harness.foodRepository.food(id: "f-server") == nil)
        #expect(harness.foodRepository.searchLocal("Skyr").isEmpty)
        #expect(harness.recordedRequests == ["POST /api/foods", "DELETE /api/foods/f-server"])
        #expect(harness.syncManager.queuedRows().isEmpty)
    }

    @Test("A food edit, a clear and a favorite made while its create uploads reach the server")
    func foodEditDuringInFlightCreateIsUploaded() async throws {
        let harness = try RepositoryHarness()
        harness.stub("POST", "/api/foods", json: """
        {"food": {
            "id": "f-server", "userId": "u1", "name": "Skyr", "brand": "Emmi", "servingSize": 150, "servingUnit": "g",
            "calories": 98, "protein": 16, "carbs": 6, "fat": 0.2, "fiber": 0, "sodium": 0.05, "isFavorite": false
        }}
        """, delayMs: 500)
        harness.stub("PATCH", "/api/foods/f-server", json: """
        {"food": {
            "id": "f-server", "userId": "u1", "name": "Skyr nature", "servingSize": 150, "servingUnit": "g",
            "calories": 98, "protein": 16, "carbs": 6, "fat": 0.2, "fiber": 0, "sodium": 0.05, "isFavorite": true
        }}
        """)
        var create = makeFoodCreate()
        create.brand = "Emmi"
        create.sodium = 0.05

        let temp = try await harness.foodRepository.createFood(create)
        let drainTask = Task { await harness.syncManager.drainPendingQueue() }
        try await waitUntilSent("POST /api/foods", by: harness)
        var edit = makeFoodCreate(name: "Skyr nature")
        edit.sodium = 0.05
        edit.isFavorite = false
        edit.clearedKeys = ["brand"]
        _ = try await harness.foodRepository.updateFood(id: temp.id, edit)
        _ = try await harness.foodRepository.toggleFavorite(foodId: temp.id, isFavorite: true)
        _ = await drainTask.value

        #expect(harness.recordedRequests == [
            "POST /api/foods", "PATCH /api/foods/f-server", "PATCH /api/foods/f-server",
        ])
        let bodies = harness.recordedBodies("PATCH", "/api/foods/f-server")
        let updateBody = try #require(bodies.first)
        let update = try JSONSerialization.jsonObject(with: updateBody) as? [String: Any]
        #expect(update?["name"] as? String == "Skyr nature")
        #expect(update?["brand"] is NSNull)
        #expect(update?["sodium"] as? Double == 0.05)
        let favoriteBody = try #require(bodies.last)
        let favorite = try JSONSerialization.jsonObject(with: favoriteBody) as? [String: Any]
        #expect(favorite?["isFavorite"] as? Bool == true)
        let food = try #require(harness.foodRepository.food(id: "f-server"))
        #expect(food.name == "Skyr nature")
        #expect(food.brand == nil)
        #expect(food.isFavorite)
        #expect(harness.syncManager.queuedRows().isEmpty)
        #expect(harness.syncManager.parkedRows().isEmpty)
    }

    @Test("A food create that nobody touched while it uploaded sends nothing more")
    func untouchedInFlightCreateSendsNoFollowUp() async throws {
        let harness = try RepositoryHarness()
        harness.stub("POST", "/api/foods", json: """
        {"food": {
            "id": "f-server", "userId": "u1", "name": "Skyr", "brand": "", "servingSize": 150, "servingUnit": "g",
            "calories": 98, "protein": 16, "carbs": 6, "fat": 0.2, "fiber": 0, "isFavorite": false
        }}
        """)
        var create = makeFoodCreate()
        create.brand = ""

        _ = try await harness.foodRepository.createFood(create)
        await harness.syncManager.drainPendingQueue()

        #expect(harness.recordedRequests == ["POST /api/foods"])
        #expect(harness.syncManager.queuedRows().isEmpty)
    }

    private static let skyrJSON = """
    {"food": {
        "id": "f-server", "userId": "u1", "name": "Skyr", "servingSize": 150, "servingUnit": "g",
        "calories": 98, "protein": 16, "carbs": 6, "fat": 0.2, "fiber": 0, "isFavorite": false
    }}
    """

    private static let renamedSkyrJSON = """
    {"food": {
        "id": "f-server", "userId": "u1", "name": "Skyr nature", "servingSize": 150, "servingUnit": "g",
        "calories": 98, "protein": 16, "carbs": 6, "fat": 0.2, "fiber": 0, "isFavorite": false
    }}
    """

    @Test("An edit made after a create's response was lost reaches the server when the retry is replayed")
    func editAfterLostCreateResponseIsUploaded() async throws {
        let harness = try RepositoryHarness()
        harness.stubError("POST", "/api/foods", code: .networkConnectionLost)
        harness.stub("PATCH", "/api/foods/f-server", json: Self.renamedSkyrJSON)

        let temp = try await harness.foodRepository.createFood(makeFoodCreate())
        await harness.syncManager.drainPendingQueue()
        _ = try await harness.foodRepository.updateFood(id: temp.id, makeFoodCreate(name: "Skyr nature"))
        // The lost POST created the food, so the retry gets that record replayed.
        harness.stub("POST", "/api/foods", json: Self.skyrJSON, headers: ["x-idempotent-replay": "true"])
        harness.syncManager.resetBackoffForTesting()
        await harness.syncManager.drainPendingQueue()

        #expect(harness.recordedRequests == ["POST /api/foods", "POST /api/foods", "PATCH /api/foods/f-server"])
        let body = try #require(harness.recordedBodies("PATCH", "/api/foods/f-server").first)
        let update = try JSONSerialization.jsonObject(with: body) as? [String: Any]
        #expect(update?["name"] as? String == "Skyr nature")
        #expect(harness.foodRepository.food(id: "f-server")?.name == "Skyr nature")
        #expect(harness.syncManager.queuedRows().isEmpty)
    }

    @Test("A create retried after a lost response and replayed, with nothing edited, sends nothing more")
    func replayedCreateWithoutEditSendsNoFollowUp() async throws {
        let harness = try RepositoryHarness()
        harness.stubError("POST", "/api/foods", code: .networkConnectionLost)

        _ = try await harness.foodRepository.createFood(makeFoodCreate())
        await harness.syncManager.drainPendingQueue()
        harness.stub("POST", "/api/foods", json: Self.skyrJSON, headers: ["x-idempotent-replay": "true"])
        harness.syncManager.resetBackoffForTesting()
        await harness.syncManager.drainPendingQueue()

        #expect(harness.recordedRequests == ["POST /api/foods", "POST /api/foods"])
        #expect(harness.foodRepository.food(id: "f-server")?.name == "Skyr")
        #expect(harness.syncManager.queuedRows().isEmpty)
    }

    @Test("A create whose row was swapped before the app ended keeps the record and the edit on retry")
    func createSwappedBeforeTheAppEndedIsFinishedOnRetry() async throws {
        let harness = try RepositoryHarness()
        harness.stub("POST", "/api/foods", json: Self.skyrJSON, headers: ["x-idempotent-replay": "true"])
        harness.stub("PATCH", "/api/foods/f-server", json: Self.renamedSkyrJSON)

        let temp = try await harness.foodRepository.createFood(makeFoodCreate())
        let row = try #require(harness.syncManager.queuedRows().first)
        row.sentPayload = row.payload
        _ = try await harness.foodRepository.updateFood(id: temp.id, makeFoodCreate(name: "Skyr nature"))
        // The first attempt's response swapped the rows, then the app ended before the
        // queue row was removed.
        let server = try JSONDecoder().decode(FoodResponse.self, from: Data(Self.skyrJSON.utf8)).food
        LocalRemap.replaceFood(id: temp.id, with: server, in: harness.context)
        await harness.syncManager.drainPendingQueue()

        #expect(harness.recordedRequests == ["POST /api/foods", "PATCH /api/foods/f-server"])
        #expect(harness.foodRepository.searchLocal("Skyr").map(\.id) == ["f-server"])
        #expect(harness.foodRepository.food(id: "f-server")?.name == "Skyr nature")
        #expect(harness.syncManager.queuedRows().isEmpty)
    }

    @Test("An edit made during the upload is diffed against the body that was sent")
    func editsMadeDuringUploadDiffAgainstTheSentBody() {
        var sent = makeFoodCreate()
        sent.brand = ""
        sent.barcode = "7610000000000"
        sent.iron = 1
        var edited = makeFoodCreate(name: "Skyr nature")
        edited.barcode = "7610000000000"
        edited.clearedKeys = ["brand", "iron"]

        let edits = SyncManager.editsMadeDuringUpload(
            sent: .createFood(body: sent, localId: "temp_1"),
            current: .createFood(body: edited, localId: "temp_1"),
            serverId: "f-server"
        )

        guard edits.count == 1, case let .updateFood(id, body) = edits[0] else {
            Issue.record("expected one food update, got \(edits.map(\.typeName))")
            return
        }
        #expect(id == "f-server")
        #expect(body.name == "Skyr nature")
        #expect(body.clearedKeys == ["iron"])
        #expect(SyncManager.editsMadeDuringUpload(
            sent: .createFood(body: sent, localId: "temp_1"),
            current: .createFood(body: sent, localId: "temp_1"),
            serverId: "f-server"
        ).isEmpty)
    }

    @Test("An entry edit and a cleared note made while its create uploads reach the server")
    func entryEditDuringInFlightCreateIsUploaded() async throws {
        let harness = try RepositoryHarness()
        harness.stub("POST", "/api/entries", json: """
        {"entry": {
            "id": "e-server", "userId": "u1", "date": "2026-06-01", "mealType": "Lunch", "servings": 1,
            "notes": "half portion", "quickName": "Soup", "quickCalories": 200, "foodName": "Soup", "calories": 200
        }}
        """, delayMs: 500)
        harness.stub("PATCH", "/api/entries/e-server", json: """
        {"entry": {
            "id": "e-server", "userId": "u1", "date": "2026-06-01", "mealType": "Lunch", "servings": 2,
            "quickName": "Soup", "quickCalories": 200, "foodName": "Soup", "calories": 200
        }}
        """)

        let temp = try await harness.entryRepository.createEntry(EntryCreate(
            mealType: "Lunch", servings: 1, date: "2026-06-01", notes: "half portion",
            quickName: "Soup", quickCalories: 200
        ))
        let drainTask = Task { await harness.syncManager.drainPendingQueue() }
        try await waitUntilSent("POST /api/entries", by: harness)
        _ = try await harness.entryRepository.updateEntry(id: temp.id, EntryUpdate(servings: 2, notes: .some(nil)))
        _ = await drainTask.value

        #expect(harness.recordedRequests == ["POST /api/entries", "PATCH /api/entries/e-server"])
        let body = try #require(harness.recordedBodies("PATCH", "/api/entries/e-server").first)
        let update = try JSONSerialization.jsonObject(with: body) as? [String: Any]
        #expect(update?["servings"] as? Double == 2)
        #expect(update?["notes"] is NSNull)
        #expect(update?["quickCalories"] as? Double == 200)
        let entry = try #require(harness.entryRepository.entries(date: "2026-06-01").first)
        #expect(entry.id == "e-server")
        #expect(entry.servings == 2)
        #expect(entry.notes == nil)
        #expect(entry.totalCalories == 400)
        #expect(harness.syncManager.queuedRows().isEmpty)
    }

    @Test("A weight note cleared while its create uploads is cleared on the server")
    func weightNoteClearedDuringInFlightCreateIsUploaded() async throws {
        let harness = try RepositoryHarness()
        harness.stub("POST", "/api/weight", json: """
        {"entry": {"id": "w-server", "userId": "u1", "weightKg": 74.2, "entryDate": "2026-06-01", "notes": "after run"}}
        """, delayMs: 500)
        harness.stub("PATCH", "/api/weight/w-server", json: """
        {"entry": {"id": "w-server", "userId": "u1", "weightKg": 74.0, "entryDate": "2026-06-01"}}
        """)

        let temp = try await harness.weightRepository.createEntry(
            WeightCreate(weightKg: 74.2, entryDate: "2026-06-01", notes: "after run")
        )
        let drainTask = Task { await harness.syncManager.drainPendingQueue() }
        try await waitUntilSent("POST /api/weight", by: harness)
        _ = try await harness.weightRepository.updateEntry(id: temp.id, WeightUpdate(weightKg: 74.0, notes: .some(nil)))
        _ = await drainTask.value

        #expect(harness.recordedRequests == ["POST /api/weight", "PATCH /api/weight/w-server"])
        let body = try #require(harness.recordedBodies("PATCH", "/api/weight/w-server").first)
        let update = try JSONSerialization.jsonObject(with: body) as? [String: Any]
        #expect(update?["weightKg"] as? Double == 74.0)
        #expect(update?["notes"] is NSNull)
        let entry = try #require(harness.weightRepository.entries().first)
        #expect(entry.id == "w-server")
        #expect(entry.weightKg == 74.0)
        #expect(entry.notes == nil)
        #expect(harness.syncManager.queuedRows().isEmpty)
    }

    @Test("A recipe edit made during its upload goes out with the server id of a drained temp food")
    func recipeEditDuringInFlightCreateRemapsTempFood() async throws {
        let harness = try RepositoryHarness(online: false)
        harness.stub("POST", "/api/foods", json: """
        {"food": {
            "id": "f-server", "userId": "u1", "name": "Skyr", "servingSize": 150, "servingUnit": "g",
            "calories": 98, "protein": 16, "carbs": 6, "fat": 0.2, "fiber": 0, "isFavorite": false
        }}
        """)
        harness.stub("POST", "/api/recipes", json: """
        {"recipe": {
            "id": "r-server", "userId": "u1", "name": "Bowl", "totalServings": 2,
            "isFavorite": false, "cookedWeight": 400
        }}
        """, delayMs: 500)
        harness.stub("PATCH", "/api/recipes/r-server", json: """
        {"recipe": {"id": "r-server", "userId": "u1", "name": "Big bowl", "totalServings": 2, "isFavorite": false}}
        """)

        let food = try await harness.foodRepository.createFood(makeFoodCreate())
        let ingredients = [RecipeIngredientInput(foodId: food.id, quantity: 80, servingUnit: .g)]
        let recipe = try await harness.recipeRepository.createRecipe(RecipeCreate(
            name: "Bowl", totalServings: 2, ingredients: ingredients, cookedWeight: 400
        ))
        harness.connectivity.isOnline = true
        let drainTask = Task { await harness.syncManager.drainPendingQueue() }
        try await waitUntilSent("POST /api/recipes", by: harness)
        // A screen opened before the food uploaded still holds its temp id.
        let edited = [RecipeIngredientInput(foodId: food.id, quantity: 100, servingUnit: .g)]
        _ = try await harness.recipeRepository.updateRecipe(id: recipe.id, RecipeUpdate(
            name: "Big bowl", totalServings: 2, ingredients: edited, cookedWeight: .some(nil)
        ))
        _ = await drainTask.value

        #expect(harness.recordedRequests == ["POST /api/foods", "POST /api/recipes", "PATCH /api/recipes/r-server"])
        let body = try #require(harness.recordedBodies("PATCH", "/api/recipes/r-server").first)
        let update = try JSONDecoder().decode(RecipeUpdate.self, from: body)
        #expect(update.name == "Big bowl")
        #expect(update.ingredients?.map(\.foodId) == ["f-server"])
        #expect(update.ingredients?.map(\.quantity) == [100])
        #expect(update.cookedWeight == .some(nil))
        #expect(harness.recipeRepository.recipe(id: "r-server")?.name == "Big bowl")
        #expect(harness.syncManager.queuedRows().isEmpty)
        #expect(harness.syncManager.parkedRows().isEmpty)
    }

    @Test("Saving a recipe unchanged during its upload, from a screen holding a temp food id, sends nothing")
    func untouchedRecipeResaveDuringUploadSendsNothing() async throws {
        let harness = try RepositoryHarness(online: false)
        harness.stub("POST", "/api/foods", json: """
        {"food": {
            "id": "f-server", "userId": "u1", "name": "Skyr", "servingSize": 150, "servingUnit": "g",
            "calories": 98, "protein": 16, "carbs": 6, "fat": 0.2, "fiber": 0, "isFavorite": false
        }}
        """)
        harness.stub("POST", "/api/recipes", json: """
        {"recipe": {"id": "r-server", "userId": "u1", "name": "Bowl", "totalServings": 2, "isFavorite": false}}
        """, delayMs: 500)

        let food = try await harness.foodRepository.createFood(makeFoodCreate())
        let ingredients = [RecipeIngredientInput(foodId: food.id, quantity: 80, servingUnit: .g)]
        let recipe = try await harness.recipeRepository.createRecipe(RecipeCreate(
            name: "Bowl", totalServings: 2, ingredients: ingredients
        ))
        harness.connectivity.isOnline = true
        let drainTask = Task { await harness.syncManager.drainPendingQueue() }
        try await waitUntilSent("POST /api/recipes", by: harness)
        _ = try await harness.recipeRepository.updateRecipe(id: recipe.id, RecipeUpdate(
            name: "Bowl", totalServings: 2, ingredients: ingredients
        ))
        _ = await drainTask.value

        #expect(harness.recordedRequests == ["POST /api/foods", "POST /api/recipes"])
        #expect(harness.syncManager.queuedRows().isEmpty)
    }

    @Test("Renaming a supplement while its create uploads leaves its ingredients alone and shows the server's copy")
    func supplementRenameDuringInFlightCreateSendsNoIngredients() async throws {
        let harness = try RepositoryHarness()
        harness.stub("POST", "/api/supplements", json: """
        {"supplement": {
            "id": "s-server", "userId": "u1", "name": "Magnesium",
            "scheduleType": "daily", "isActive": true, "sortOrder": 0, "ingredients": []
        }}
        """, delayMs: 500)
        harness.stub("PATCH", "/api/supplements/s-server", json: """
        {"supplement": {
            "id": "s-server", "userId": "u1", "name": "Magnesium citrate",
            "scheduleType": "daily", "isActive": true, "sortOrder": 0, "ingredients": []
        }}
        """)
        let ingredients = [SupplementIngredientInput(
            food: SupplementBackingFoodInput(
                name: "Magnesium", servingSize: 1, servingUnit: "capsule",
                calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0
            ),
            servings: 1
        )]

        let temp = try await harness.supplementRepository.createSupplement(
            SupplementCreate(name: "Magnesium", scheduleType: .daily, ingredients: ingredients)
        )
        let drainTask = Task { await harness.syncManager.drainPendingQueue() }
        try await waitUntilSent("POST /api/supplements", by: harness)
        // The editor saves every field, the unchanged inline ingredient included.
        _ = try await harness.supplementRepository.updateSupplement(id: temp.id, SupplementUpdate(
            name: "Magnesium citrate", scheduleType: .daily, ingredients: ingredients
        ))
        _ = await drainTask.value

        #expect(harness.recordedRequests == ["POST /api/supplements", "PATCH /api/supplements/s-server"])
        let body = try #require(harness.recordedBodies("PATCH", "/api/supplements/s-server").first)
        let update = try #require(JSONSerialization.jsonObject(with: body) as? [String: Any])
        #expect(update["name"] as? String == "Magnesium citrate")
        #expect(update["ingredients"] == nil)
        #expect(harness.supplementRepository.supplements().map(\.name) == ["Magnesium citrate"])
        #expect(harness.syncManager.queuedRows().isEmpty)
    }

    @Test("A queued supplement create keeps its reminder times when a food it uses gets its server id")
    func supplementCreateRemapKeepsReminderTimes() {
        var body = SupplementCreate(
            name: "Vitamin D", scheduleType: .daily,
            ingredients: [SupplementIngredientInput(foodId: "temp-f", servings: 1)]
        )
        body.reminderTimes = ["08:00", "20:00"]
        let operation = SyncOperation.createSupplement(body: body, localId: "temp-s")

        guard case let .createSupplement(remapped, _)? = operation.remappingReferences(from: "temp-f", to: "f-server")
        else {
            Issue.record("expected a remapped supplement create")
            return
        }
        #expect(remapped.ingredients.map(\.foodId) == ["f-server"])
        #expect(remapped.reminderTimes == ["08:00", "20:00"])
    }

    @Test("A queued supplement create keeps its schedule when a food it uses gets its server id")
    func supplementCreateRemapKeepsSchedule() {
        var body = SupplementCreate(
            name: "Vitamin D", scheduleType: .specificDays,
            ingredients: [SupplementIngredientInput(foodId: "temp-f", servings: 1)]
        )
        body.scheduleDays = [1, 4]
        body.scheduleStartDate = "2026-12-21"
        body.scheduleRule = "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH"
        let operation = SyncOperation.createSupplement(body: body, localId: "temp-s")

        guard case let .createSupplement(remapped, _)? = operation.remappingReferences(from: "temp-f", to: "f-server")
        else {
            Issue.record("expected a remapped supplement create")
            return
        }
        #expect(remapped.scheduleType == .specificDays)
        #expect(remapped.scheduleDays == [1, 4])
        #expect(remapped.scheduleStartDate == "2026-12-21")
        #expect(remapped.scheduleRule == "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,TH")
    }

    @Test("Changing a supplement's schedule while its create uploads sends the new rule in the update")
    func supplementScheduleEditDuringInFlightCreateSendsTheRule() async throws {
        let harness = try RepositoryHarness()
        harness.stub("POST", "/api/supplements", json: """
        {"supplement": {
            "id": "s-server", "userId": "u1", "name": "Magnesium",
            "scheduleType": "every_other_day", "isActive": true, "sortOrder": 0, "ingredients": []
        }}
        """, delayMs: 500)
        harness.stub("PATCH", "/api/supplements/s-server", json: """
        {"supplement": {
            "id": "s-server", "userId": "u1", "name": "Magnesium",
            "scheduleType": "specific_days", "scheduleDays": [1], "scheduleRule": "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO",
            "isActive": true, "sortOrder": 0, "ingredients": []
        }}
        """)

        let temp = try await harness.supplementRepository.createSupplement(SupplementCreate(
            name: "Magnesium", scheduleType: .everyOtherDay, scheduleStartDate: "2026-12-21",
            scheduleRule: "FREQ=DAILY;INTERVAL=2", ingredients: []
        ))
        let drainTask = Task { await harness.syncManager.drainPendingQueue() }
        try await waitUntilSent("POST /api/supplements", by: harness)
        _ = try await harness.supplementRepository.updateSupplement(id: temp.id, SupplementUpdate(
            scheduleType: .specificDays, scheduleDays: [1], scheduleStartDate: "2026-12-21",
            scheduleRule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO"
        ))
        _ = await drainTask.value

        #expect(harness.recordedRequests == ["POST /api/supplements", "PATCH /api/supplements/s-server"])
        let sent = try #require(harness.recordedBodies("POST", "/api/supplements").first)
        let created = try JSONDecoder().decode(SupplementCreate.self, from: sent)
        #expect(created.scheduleRule == "FREQ=DAILY;INTERVAL=2")
        let body = try #require(harness.recordedBodies("PATCH", "/api/supplements/s-server").first)
        let update = try #require(JSONSerialization.jsonObject(with: body) as? [String: Any])
        #expect(update["scheduleRule"] as? String == "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO")
        #expect(update["scheduleType"] as? String == "specific_days")
        #expect(update["scheduleDays"] as? [Int] == [1])
        #expect(harness.syncManager.queuedRows().isEmpty)
    }

    @Test("Queue survives across manager instances (persisted in the store)")
    func queuePersistsInStore() throws {
        let harness = try RepositoryHarness()
        harness.syncManager.enqueue(.deleteFood(id: "f1", force: false))
        harness.syncManager.enqueue(.deleteEntry(id: "e1"))

        // A fresh manager over the same context sees the same rows in order.
        let second = SyncManager(
            context: harness.context,
            api: harness.api,
            appMode: harness.appMode,
            connectivity: harness.connectivity
        )
        second.autoDrain = false
        #expect(second.pendingCount == 2)
        #expect(second.queuedRows().map(\.type) == ["delete_food", "delete_entry"])
    }

    // MARK: - completeAiTask

    @Test("A successful completeAiTask uploads the resolved entry ids and clears the queue")
    func completeAiTaskUploadsSuccessfully() async throws {
        let harness = try RepositoryHarness()
        harness.stub("PATCH", "/api/ai-tasks/task-1", json: """
        {"task": {"id": "task-1", "userId": "u1", "status": "completed", "photoUrls": [], "date": "2026-06-01"}}
        """)

        harness.syncManager.enqueue(.completeAiTask(
            taskId: "task-1", localEntryIds: ["e1", "e2"], resultSummary: "Logged egg, toast",
            processedBy: "on_device", clientEditedAt: "2026-06-01T08:00:00Z"
        ))

        let drained = await harness.syncManager.drainPendingQueue()

        #expect(drained == 1)
        #expect(harness.syncManager.queuedRows().isEmpty)
        #expect(harness.syncManager.conflictNotices.isEmpty)
        let body = try #require(harness.recordedBodies("PATCH", "/api/ai-tasks/task-1").first)
        let update = try JSONDecoder().decode(AiTaskUpdate.self, from: body)
        #expect(update.status == "completed")
        #expect(update.createdEntryIds == ["e1", "e2"])
    }

    @Test("A completeAiTask conflict is forced through unconditionally instead of dropped")
    func completeAiTaskConflictForcesThroughOnRetry() async throws {
        let harness = try RepositoryHarness()
        // The task was edited on another device between the caller's last
        // freshness check and this upload landing — the first (guarded)
        // attempt loses the LWW race; the forced retry it triggers has no
        // guard to lose.
        harness.stubSequence("PATCH", "/api/ai-tasks/task-1", [
            (status: 409, json: #"{"error": "conflict_server_newer"}"#, headers: ["X-Sync-Conflict": "server-newer"]),
            (
                status: 200,
                json: #"{"task": {"id": "task-1", "userId": "u1", "status": "completed", "photoUrls": [], "date": "2026-06-01"}}"#,
                headers: [:]
            ),
        ])

        harness.syncManager.enqueue(.completeAiTask(
            taskId: "task-1", localEntryIds: ["e1"], resultSummary: "Logged egg",
            processedBy: "on_device", clientEditedAt: "2026-06-01T08:00:00Z"
        ))

        let drained = await harness.syncManager.drainPendingQueue()

        #expect(drained == 1)
        #expect(harness.syncManager.queuedRows().isEmpty)
        #expect(harness.recordedRequests == ["PATCH /api/ai-tasks/task-1", "PATCH /api/ai-tasks/task-1"])
        #expect(harness.syncManager.errors.isEmpty)
        // Forced through silently — this is a resolution, not a lost edit the
        // user needs to be told about.
        #expect(harness.syncManager.conflictNotices.isEmpty)
    }

    @Test("A persistently conflicting completeAiTask is still dropped, not stuck forever")
    func completeAiTaskPersistentConflictStillDrops() async throws {
        let harness = try RepositoryHarness()
        // Every attempt — guarded or forced — hits the same conflict, as it
        // would if the task were, say, deleted on another device instead.
        harness.stub(
            "PATCH", "/api/ai-tasks/task-1",
            status: 409, json: #"{"error": "conflict_server_newer"}"#,
            headers: ["X-Sync-Conflict": "server-newer"]
        )

        harness.syncManager.enqueue(.completeAiTask(
            taskId: "task-1", localEntryIds: ["e1"], resultSummary: "Logged egg",
            processedBy: "on_device", clientEditedAt: "2026-06-01T08:00:00Z"
        ))

        let drained = await harness.syncManager.drainPendingQueue()

        #expect(drained == 1)
        #expect(harness.syncManager.queuedRows().isEmpty)
        #expect(harness.recordedRequests == ["PATCH /api/ai-tasks/task-1", "PATCH /api/ai-tasks/task-1"])
        #expect(harness.syncManager.conflictNotices.count == 1)
    }

    @Test("A completeAiTask without a clientEditedAt snapshot never retries unconditionally")
    func completeAiTaskWithoutClientEditedAtDoesNotForceRetry() async throws {
        let harness = try RepositoryHarness()
        // Contrived: with no clientEditedAt sent, the server's own LWW guard
        // never applies and a real backend could not actually answer this —
        // this only pins down the client-side guard clause (`snapshotClientEditedAt
        // != nil`) in isolation from `serverNewer`, which the other two tests
        // above already cover.
        harness.stub(
            "PATCH", "/api/ai-tasks/task-1",
            status: 409, json: #"{"error": "conflict_server_newer"}"#,
            headers: ["X-Sync-Conflict": "server-newer"]
        )

        harness.syncManager.enqueue(.completeAiTask(
            taskId: "task-1", localEntryIds: ["e1"], resultSummary: "Logged egg",
            processedBy: "on_device", clientEditedAt: nil
        ))

        let drained = await harness.syncManager.drainPendingQueue()

        // Falls back to the generic conflict handling — dropped + noted —
        // exactly like any other op's LWW loss, in a single request.
        #expect(drained == 1)
        #expect(harness.syncManager.queuedRows().isEmpty)
        #expect(harness.recordedRequests == ["PATCH /api/ai-tasks/task-1"])
        #expect(harness.syncManager.conflictNotices.count == 1)
    }

    // MARK: - Recovering entries whose food never synced

    private static let entryStub = """
    {"entry": {"id": "e-server", "userId": "u1", "date": "2026-06-01", "mealType": "lunch", "servings": 2}}
    """

    /// The optimistic local entry row `EntryRepository.createEntry` writes before it enqueues.
    private func insertLocalEntry(
        _ harness: RepositoryHarness, create: EntryCreate, localId: String, food: Food?
    ) throws {
        harness.context.insert(LocalEntry(
            entry: EntryFactory.makeEntry(from: create, id: localId, food: food, recipe: nil),
            date: create.date
        ))
        try harness.context.save()
    }

    @Test("An entry whose food create is gone re-queues the create from the local food and uploads behind it")
    func entryForMissingCreateRequeuesLocalFood() async throws {
        let harness = try RepositoryHarness()
        harness.stub("POST", "/api/foods", json: """
        {"food": {
            "id": "f-recreated", "userId": "u1", "name": "Skyr", "servingSize": 100, "servingUnit": "g",
            "calories": 100, "protein": 10, "carbs": 20, "fat": 5, "fiber": 3, "isFavorite": false
        }}
        """)
        harness.stub("POST", "/api/entries", json: Self.entryStub)

        let tempFoodId = LocalStore.makeTempId()
        let localEntryId = LocalStore.makeTempId()
        let food = try harness.food(id: tempFoodId, name: "Skyr")
        harness.context.insert(LocalFood(food: food))
        let create = EntryCreate(foodId: tempFoodId, mealType: "lunch", servings: 2, date: "2026-06-01")
        try insertLocalEntry(harness, create: create, localId: localEntryId, food: food)
        harness.syncManager.enqueue(.createEntry(body: create, localId: localEntryId))

        let drained = await harness.syncManager.drainPendingQueue()

        #expect(drained == 2)
        #expect(harness.recordedRequests == ["POST /api/foods", "POST /api/entries"])
        let foodBody = try #require(harness.recordedBodies("POST", "/api/foods").first)
        #expect(try JSONDecoder().decode(FoodCreate.self, from: foodBody).name == "Skyr")
        let entryBody = try #require(harness.recordedBodies("POST", "/api/entries").first)
        let uploaded = try JSONDecoder().decode(EntryCreate.self, from: entryBody)
        #expect(uploaded.foodId == "f-recreated")
        #expect(uploaded.quickName == nil)
        #expect(harness.syncManager.parkedRows().isEmpty)
        #expect(harness.syncManager.queuedRows().isEmpty)
    }

    @Test("An entry whose food is gone is logged as a quick entry from the snapshot")
    func entryForGoneFoodBecomesQuickEntry() async throws {
        let harness = try RepositoryHarness()
        harness.stub("POST", "/api/entries", json: Self.entryStub)

        let tempFoodId = LocalStore.makeTempId()
        let localEntryId = LocalStore.makeTempId()
        let food = try harness.food(id: tempFoodId, name: "Skyr")
        var create = EntryCreate(foodId: tempFoodId, mealType: "lunch", servings: 2, date: "2026-06-01")
        create.eatenAt = "2026-06-01T12:30:00Z"
        try insertLocalEntry(harness, create: create, localId: localEntryId, food: food)
        harness.syncManager.enqueue(.createEntry(body: create, localId: localEntryId))
        #expect(QueuedEntrySnapshots.lookup(entryId: localEntryId)?.name == "Skyr")

        // No local food row, no queued create, no recorded mapping.
        let drained = await harness.syncManager.drainPendingQueue()

        #expect(drained == 1)
        #expect(harness.recordedRequests == ["POST /api/entries"])
        let entryBody = try #require(harness.recordedBodies("POST", "/api/entries").first)
        let uploaded = try JSONDecoder().decode(EntryCreate.self, from: entryBody)
        #expect(uploaded.foodId == nil)
        #expect(uploaded.recipeId == nil)
        #expect(uploaded.quickName == "Skyr")
        #expect(uploaded.quickCalories == 100)
        #expect(uploaded.quickProtein == 10)
        #expect(uploaded.quickCarbs == 20)
        #expect(uploaded.quickFat == 5)
        #expect(uploaded.quickFiber == 3)
        #expect(uploaded.servings == 2)
        #expect(uploaded.mealType == "lunch")
        #expect(uploaded.date == "2026-06-01")
        #expect(uploaded.eatenAt == "2026-06-01T12:30:00Z")
        #expect(uploaded.notes == L10n.syncRecoveredEntryNote)
        #expect(harness.syncManager.parkedRows().isEmpty)
        #expect(harness.syncManager.queuedRows().isEmpty)
        #expect(harness.syncManager.conflictNotices == [L10n.syncRecoveredAsQuickEntry(name: "Skyr", day: "2026-06-01")])
        #expect(QueuedEntrySnapshots.lookup(entryId: localEntryId) == nil)
        #expect(harness.entryRepository.entries(date: "2026-06-01").allSatisfy { $0.foodId == nil })
    }

    @Test("The snapshot taken at enqueue survives the optimistic entry row being pruned")
    func snapshotOutlivesLocalEntryRow() async throws {
        let harness = try RepositoryHarness()
        harness.stub("POST", "/api/entries", json: Self.entryStub)
        // With the optimistic row gone, the upload queues the compensating delete.
        harness.stub("DELETE", "/api/entries/e-server", status: 204, json: "")

        let tempFoodId = LocalStore.makeTempId()
        let localEntryId = LocalStore.makeTempId()
        let food = try harness.food(id: tempFoodId, name: "Skyr")
        var create = EntryCreate(foodId: tempFoodId, mealType: "lunch", servings: 1, date: "2026-06-01")
        create.notes = "with honey"
        try insertLocalEntry(harness, create: create, localId: localEntryId, food: food)
        harness.syncManager.enqueue(.createEntry(body: create, localId: localEntryId))
        try harness.context.delete(model: LocalEntry.self)
        try harness.context.save()

        await harness.syncManager.drainPendingQueue()

        let entryBody = try #require(harness.recordedBodies("POST", "/api/entries").first)
        let uploaded = try JSONDecoder().decode(EntryCreate.self, from: entryBody)
        #expect(uploaded.quickName == "Skyr")
        #expect(uploaded.quickCalories == 100)
        // The user's own note is kept.
        #expect(uploaded.notes == "with honey")
        #expect(harness.syncManager.parkedRows().isEmpty)
    }

    @Test("A queue row persisted without a snapshot still decodes and drains")
    func rowWithoutSnapshotStillDecodesAndDrains() async throws {
        let harness = try RepositoryHarness()
        harness.stub("POST", "/api/entries", json: Self.entryStub)

        let tempFoodId = LocalStore.makeTempId()
        let localEntryId = LocalStore.makeTempId()
        let food = try harness.food(id: tempFoodId, name: "Skyr")
        let create = EntryCreate(foodId: tempFoodId, mealType: "lunch", servings: 1, date: "2026-06-01")
        try insertLocalEntry(harness, create: create, localId: localEntryId, food: food)
        // Inserted the way rows written before snapshots existed were: no enqueue, no snapshot.
        let row = PendingSyncOperation(seq: 1, operation: .createEntry(body: create, localId: localEntryId))
        harness.context.insert(row)
        try harness.context.save()
        #expect(row.operation() != nil)
        #expect(QueuedEntrySnapshots.lookup(entryId: localEntryId) == nil)

        let drained = await harness.syncManager.drainPendingQueue()

        #expect(drained == 1)
        let entryBody = try #require(harness.recordedBodies("POST", "/api/entries").first)
        #expect(try JSONDecoder().decode(EntryCreate.self, from: entryBody).quickName == "Skyr")
        #expect(harness.syncManager.parkedRows().isEmpty)
    }

    @Test("An entry with neither a snapshot nor a local food stays parked, never deleted")
    func unrecoverableEntryStaysParked() async throws {
        let harness = try RepositoryHarness()
        let create = EntryCreate(
            foodId: LocalStore.makeTempId(), mealType: "lunch", servings: 1, date: "2026-06-01"
        )
        harness.context.insert(PendingSyncOperation(
            seq: 1, operation: .createEntry(body: create, localId: LocalStore.makeTempId())
        ))
        try harness.context.save()

        await harness.syncManager.drainPendingQueue()

        #expect(harness.recordedRequests.isEmpty)
        #expect(harness.syncManager.parkedRows().map(\.type) == ["create_entry"])
    }

    @Test("Discarding a parked food create turns the entries waiting on it into quick entries")
    func discardingFoodCreateDoesNotOrphanEntries() async throws {
        let harness = try RepositoryHarness()
        harness.stub("POST", "/api/foods", status: 400, json: #"{"error": "invalid"}"#)
        harness.stub("POST", "/api/entries", json: Self.entryStub)

        let tempFoodId = LocalStore.makeTempId()
        let localEntryId = LocalStore.makeTempId()
        let food = try harness.food(id: tempFoodId, name: "Skyr")
        harness.context.insert(LocalFood(food: food))
        let create = EntryCreate(foodId: tempFoodId, mealType: "lunch", servings: 2, date: "2026-06-01")
        try insertLocalEntry(harness, create: create, localId: localEntryId, food: food)
        harness.syncManager.enqueue(.createFood(body: makeFoodCreate(name: "Skyr"), localId: tempFoodId))
        harness.syncManager.enqueue(.createEntry(body: create, localId: localEntryId))

        await harness.syncManager.drainPendingQueue()
        #expect(harness.syncManager.parkedRows().map(\.type) == ["create_food", "create_entry"])
        let parkedFood = try #require(harness.syncManager.parkedRows().first { $0.type == "create_food" })
        let parkedEntry = try #require(harness.syncManager.parkedRows().first { $0.type == "create_entry" })
        #expect(harness.syncManager.dependentCount(of: parkedFood) == 1)
        #expect(harness.syncManager.dependentCount(of: parkedEntry) == 0)

        harness.syncManager.discardParked(parkedFood)

        // The entry is back in line as a quick entry; the dead local food is gone.
        #expect(harness.syncManager.parkedRows().isEmpty)
        #expect(harness.syncManager.queuedRows().map(\.type) == ["create_entry"])
        #expect(LocalRemap.foodRow(id: tempFoodId, in: harness.context) == nil)

        let drained = await harness.syncManager.drainPendingQueue()

        #expect(drained == 1)
        #expect(harness.recordedRequests == ["POST /api/foods", "POST /api/entries"])
        let entryBody = try #require(harness.recordedBodies("POST", "/api/entries").first)
        let uploaded = try JSONDecoder().decode(EntryCreate.self, from: entryBody)
        #expect(uploaded.foodId == nil)
        #expect(uploaded.quickName == "Skyr")
        #expect(uploaded.servings == 2)
    }

    @Test("Discarding a food create keeps a recipe that uses the food, parked with a reason")
    func discardingFoodCreateParksRecipeDependents() async throws {
        let harness = try RepositoryHarness()
        harness.stub("POST", "/api/foods", status: 400, json: #"{"error": "invalid"}"#)

        let tempFoodId = LocalStore.makeTempId()
        harness.syncManager.enqueue(.createFood(body: makeFoodCreate(name: "Skyr"), localId: tempFoodId))
        harness.syncManager.enqueue(.createRecipe(
            body: RecipeCreate(
                name: "Bowl", totalServings: 2,
                ingredients: [RecipeIngredientInput(foodId: tempFoodId, quantity: 80, servingUnit: .g)]
            ),
            localId: LocalStore.makeTempId()
        ))
        await harness.syncManager.drainPendingQueue()

        let parkedFood = try #require(harness.syncManager.parkedRows().first { $0.type == "create_food" })
        harness.syncManager.discardParked(parkedFood)

        let remaining = harness.syncManager.parkedRows()
        #expect(remaining.map(\.type) == ["create_recipe"])
        #expect(remaining.first?.failureReason == L10n.syncDependencyDiscarded)
    }

    @Test("Deleting a temp food that a queued entry logs keeps the entry as a quick entry")
    func deletingTempFoodKeepsQueuedEntries() async throws {
        let harness = try RepositoryHarness()
        harness.stub("POST", "/api/entries", json: Self.entryStub)

        let temp = try await harness.foodRepository.createFood(makeFoodCreate(name: "Skyr"))
        _ = try await harness.entryRepository.createEntry(
            EntryCreate(foodId: temp.id, mealType: "lunch", servings: 2, date: "2026-06-01"),
            food: temp
        )

        try await harness.foodRepository.deleteFood(id: temp.id)
        #expect(harness.syncManager.queuedRows().map(\.type) == ["create_entry"])

        await harness.syncManager.drainPendingQueue()

        #expect(harness.recordedRequests == ["POST /api/entries"])
        let entryBody = try #require(harness.recordedBodies("POST", "/api/entries").first)
        let uploaded = try JSONDecoder().decode(EntryCreate.self, from: entryBody)
        #expect(uploaded.foodId == nil)
        #expect(uploaded.quickName == "Skyr")
        #expect(uploaded.quickCalories == 98)
        #expect(harness.syncManager.parkedRows().isEmpty)
    }

    @Test("A completion no longer waits on an entry that was deleted before it uploaded")
    func completionDropsDeletedEntryReference() async throws {
        let harness = try RepositoryHarness()
        harness.stub("PATCH", "/api/ai-tasks/task-1", json: """
        {"task": {"id": "task-1", "userId": "u1", "status": "completed", "photoUrls": [], "date": "2026-06-01"}}
        """)
        let deletedEntryId = LocalStore.makeTempId()

        harness.syncManager.enqueue(.completeAiTask(
            taskId: "task-1", localEntryIds: [deletedEntryId, "e2"], resultSummary: "Logged egg",
            processedBy: "on_device", clientEditedAt: nil
        ))
        let drained = await harness.syncManager.drainPendingQueue()

        #expect(drained == 1)
        let body = try #require(harness.recordedBodies("PATCH", "/api/ai-tasks/task-1").first)
        #expect(try JSONDecoder().decode(AiTaskUpdate.self, from: body).createdEntryIds == ["e2"])
        #expect(harness.syncManager.parkedRows().isEmpty)
    }
}
