@testable import Bissbilanz
import Foundation
import SwiftData
import Testing

@Suite("Repository tests")
@MainActor
struct RepositoryTests {
    // MARK: Entries

    @Test("Entry refresh replaces the cached day, keeping queued temp rows and other days")
    func entryRefreshReplacesByDate() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.entryRepository
        try harness.context.insert(LocalEntry(
            entry: harness.entry(id: "old-1", date: "2026-06-01"),
            date: "2026-06-01"
        ))
        try harness.context.insert(LocalEntry(
            entry: harness.entry(id: "other-1", date: "2026-06-02"),
            date: "2026-06-02"
        ))
        try harness.context.save()
        // A temp row whose create is still queued is the user's un-uploaded
        // change and must survive the server response.
        let queued = try await repo.createEntry(
            EntryCreate(foodId: "f1", mealType: "lunch", servings: 1, date: "2026-06-01"),
            food: harness.food(id: "f1", name: "Rice")
        )

        harness.stub("GET", "/api/entries", json: """
        {"entries": [{
            "id": "new-1", "mealType": "breakfast", "servings": 2,
            "foodId": "f1", "foodName": "Oats",
            "calories": 150, "protein": 5, "carbs": 27, "fat": 2.5, "fiber": 4
        }]}
        """)

        try await repo.refresh(date: "2026-06-01")

        let day = repo.entries(date: "2026-06-01")
        #expect(Set(day.map(\.id)) == [queued.id, "new-1"])
        #expect(repo.entries(date: "2026-06-02").map(\.id) == ["other-1"])
    }

    @Test("Entry refresh drops a temp row whose queued create was dead-lettered")
    func entryRefreshDropsDeadLetteredTempRow() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.entryRepository
        // A temp row with no queued operation left is what a dropped create
        // (404 on its food reference, 409, max retries) leaves behind. Sentry
        // BISSBILANZ-33: kept forever, it showed an entry the server never had.
        let deadTempId = LocalStore.makeTempId()
        try harness.context.insert(LocalEntry(
            entry: harness.entry(id: deadTempId, date: "2026-06-01"),
            date: "2026-06-01"
        ))
        try harness.context.save()
        harness.stub("GET", "/api/entries", json: #"{"entries": []}"#)

        try await repo.refresh(date: "2026-06-01")

        #expect(repo.entries(date: "2026-06-01").isEmpty)
    }

    @Test("Entry create writes the temp row locally and queues the upload")
    func entryCreateWritesLocallyAndQueues() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.entryRepository

        let create = EntryCreate(foodId: "f1", mealType: "lunch", servings: 1.5, date: "2026-06-01")
        let created = try await repo.createEntry(create, food: harness.food(id: "f1", name: "Rice"))

        #expect(LocalStore.isTempId(created.id))
        #expect(created.displayName == "Rice")
        #expect(repo.entries(date: "2026-06-01").map(\.id) == [created.id])
        let queued = harness.syncManager.queuedRows()
        #expect(queued.count == 1)
        #expect(queued.first?.type == "create_entry")
        #expect(queued.first?.affectedId == created.id)
        // The write itself never touches the network.
        #expect(harness.recordedRequests.isEmpty)
    }

    @Test("An entry logged for today carries its time in the queued upload; another day's does not")
    func entryCreateStampsEatenAtForToday() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.entryRepository
        let today = DateFormatting.today

        let now = try await repo.createEntry(EntryCreate(foodId: "f1", mealType: "lunch", servings: 1, date: today))
        let past = try await repo.createEntry(EntryCreate(foodId: "f1", mealType: "lunch", servings: 1, date: "2026-06-01"))
        let picked = try await repo.createEntry(EntryCreate(
            foodId: "f1", mealType: "lunch", servings: 1, date: today, eatenAt: "2026-06-01T06:30:00Z"
        ))

        let bodies = harness.syncManager.queuedRows().compactMap { row -> EntryCreate? in
            guard case let .createEntry(body, _)? = row.operation() else { return nil }
            return body
        }
        #expect(bodies.count == 3)
        let stamped = try #require(now.eatenAt)
        let instant = try #require(DateFormatting.isoDateTime(from: stamped))
        #expect(DateFormatting.isoDay(of: instant) == today)
        #expect(bodies.first?.eatenAt == stamped)
        #expect(past.eatenAt == nil)
        #expect(bodies.dropFirst().first?.eatenAt == nil)
        #expect(picked.eatenAt == "2026-06-01T06:30:00Z")
        #expect(bodies.last?.eatenAt == "2026-06-01T06:30:00Z")
    }

    @Test("Drained entry create replaces the temp row with the merged server record")
    func entryCreateDrainReplacesTempRow() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.entryRepository
        harness.stub("POST", "/api/entries", json: """
        {"entry": {
            "id": "server-1", "userId": "u1", "date": "2026-06-01",
            "mealType": "lunch", "servings": 1.5, "foodId": "f1"
        }}
        """)

        let create = EntryCreate(foodId: "f1", mealType: "lunch", servings: 1.5, date: "2026-06-01")
        _ = try await repo.createEntry(create, food: harness.food(id: "f1", name: "Rice"))
        await harness.syncManager.drainPendingQueue()

        let day = repo.entries(date: "2026-06-01")
        #expect(day.map(\.id) == ["server-1"])
        // Raw POST responses lack resolved macros — merged from the optimistic row.
        #expect(day.first?.displayName == "Rice")
        #expect(day.first?.totalCalories == 150)
        #expect(harness.syncManager.queuedRows().isEmpty)
    }

    @Test("Entry create keeps the optimistic local row when the upload fails")
    func entryCreateKeepsLocalRowOnAPIFailure() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.entryRepository
        harness.stub("POST", "/api/entries", status: 500, json: #"{"error": "boom"}"#)

        let create = EntryCreate(foodId: "f1", mealType: "dinner", servings: 1, date: "2026-06-01")
        _ = try await repo.createEntry(create, food: harness.food(id: "f1", name: "Rice"))
        await harness.syncManager.drainPendingQueue()

        let day = repo.entries(date: "2026-06-01")
        #expect(day.count == 1)
        #expect(LocalStore.isTempId(day.first?.id ?? ""))
        #expect(day.first?.displayName == "Rice")
        // The op stays queued for a retry.
        #expect(harness.syncManager.queuedRows().count == 1)
        #expect(harness.syncManager.queuedRows().first?.retryCount == 1)
    }

    @Test("Entry delete removes the local row and cancels the queued create for temp ids")
    func entryDeleteCancelsQueuedCreateForTempIds() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.entryRepository

        let create = EntryCreate(foodId: "f1", mealType: "lunch", servings: 1, date: "2026-06-01")
        let created = try await repo.createEntry(create)
        try await repo.deleteEntry(id: created.id)
        await harness.syncManager.drainPendingQueue()

        #expect(repo.entries(date: "2026-06-01").isEmpty)
        #expect(harness.syncManager.queuedRows().isEmpty)
        #expect(harness.recordedRequests.isEmpty)
    }

    @Test("Updating a temp entry rewrites the queued create payload")
    func entryUpdateCoalescesIntoQueuedCreate() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.entryRepository

        let create = EntryCreate(foodId: "f1", mealType: "lunch", servings: 1, date: "2026-06-01")
        let created = try await repo.createEntry(create)
        _ = try await repo.updateEntry(id: created.id, EntryUpdate(mealType: "dinner", servings: 3))

        let queued = harness.syncManager.queuedRows()
        #expect(queued.count == 1)
        guard case let .createEntry(body, localId)? = queued.first?.operation() else {
            Issue.record("expected a coalesced createEntry operation")
            return
        }
        #expect(localId == created.id)
        #expect(body.mealType == "dinner")
        #expect(body.servings == 3)
        #expect(repo.entries(date: "2026-06-01").first?.servings == 3)
    }

    @Test("Updating an entry's date moves it between days and queues the patch")
    func entryUpdateMovesBetweenDays() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.entryRepository
        try harness.context.insert(LocalEntry(
            entry: harness.entry(id: "e1", date: "2026-06-01"),
            date: "2026-06-01"
        ))
        try harness.context.save()

        _ = try await repo.updateEntry(id: "e1", EntryUpdate(date: "2026-06-02"))

        #expect(repo.entries(date: "2026-06-01").isEmpty)
        #expect(repo.entries(date: "2026-06-02").first?.id == "e1")
        guard case let .updateEntry(id, body)? = harness.syncManager.queuedRows().first?.operation() else {
            Issue.record("expected a queued updateEntry operation")
            return
        }
        #expect(id == "e1")
        #expect(body.date == "2026-06-02")
    }

    @Test("Editing a quick entry rewrites the name and macros the server resolved for it")
    func quickEntryEditUpdatesResolvedValues() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.entryRepository
        let quick = try JSONPatch.decode(Entry.self, from: [
            "id": "e1", "mealType": "lunch", "servings": 2, "date": "2026-06-01",
            "quickName": "Kebab", "quickCalories": 700, "quickProtein": 30,
            "foodName": "Kebab", "calories": 700, "protein": 30, "carbs": 0, "fat": 0, "fiber": 0,
        ])
        harness.context.insert(LocalEntry(entry: quick, date: "2026-06-01"))
        try harness.context.save()
        var update = EntryUpdate()
        update.quickName = "Döner"
        update.quickCalories = 650
        update.quickCarbs = 60
        update.quickProtein = .some(nil)

        _ = try await repo.updateEntry(id: "e1", update)

        let edited = try #require(repo.entries(date: "2026-06-01").first)
        #expect(edited.displayName == "Döner")
        #expect(edited.totalCalories == 1300)
        #expect(edited.totalProtein == 0)
        #expect(edited.totalCarbs == 120)
    }

    @Test("Editing a food entry keeps the macros the server resolved for it")
    func foodEntryEditKeepsResolvedValues() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.entryRepository
        try harness.context.insert(LocalEntry(
            entry: harness.entry(id: "e1", date: "2026-06-01", foodId: "f1"),
            date: "2026-06-01"
        ))
        try harness.context.save()

        _ = try await repo.updateEntry(id: "e1", EntryUpdate(servings: 2))

        let edited = try #require(repo.entries(date: "2026-06-01").first)
        #expect(edited.displayName == "Seed e1")
        #expect(edited.totalCalories == 200)
    }

    @Test("Only quick values in a patch rewrite their resolved fields")
    func resolvingQuickValuesMapsEachQuickKey() {
        let resolved = EntryRepository.resolvingQuickValues([
            "quickName": NSNull(), "quickFat": NSNull(), "quickFiber": 4, "servings": 2,
        ])

        #expect(resolved["foodName"] is NSNull)
        #expect(resolved["fat"] as? Int == 0)
        #expect(resolved["fiber"] as? Int == 4)
        #expect(resolved["calories"] == nil)
        #expect(resolved["servings"] as? Int == 2)
    }

    @Test("A span of day properties comes in one request and keeps a day still waiting to upload")
    func refreshDayPropertiesRange() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.entryRepository
        for date in ["2026-06-01", "2026-06-02", "2026-06-09"] {
            harness.context.insert(LocalDayProperties(properties: DayProperties(
                date: date, isFastingDay: false, activityCalories: 300, activityCaloriesSource: "apple_health"
            )))
        }
        try await repo.setDayProperties(date: "2026-06-03", patch: DayPropertiesPatch(waterMl: .some(500)))
        harness.stub("GET", "/api/day-properties", json: """
        {"data": [
            {"date": "2026-06-02", "isFastingDay": false, "activityCalories": 450, "activityCaloriesSource": "manual"},
            {"date": "2026-06-03", "isFastingDay": false, "waterMl": 250}
        ]}
        """)

        try await repo.refreshDayProperties(from: "2026-06-01", to: "2026-06-05")

        let stored = repo.dayProperties(from: "2026-06-01", to: "2026-06-05")
        #expect(Set(stored.keys) == ["2026-06-02", "2026-06-03"])
        #expect(stored["2026-06-02"]?.activityCalories == 450)
        #expect(stored["2026-06-02"]?.activityCaloriesSource == "manual")
        #expect(stored["2026-06-03"]?.waterMl == 500)
        #expect(repo.dayProperties(date: "2026-06-09") != nil)
        #expect(harness.recordedRequests.filter { $0 == "GET /api/day-properties" }.count == 1)
    }

    @Test("Day properties write locally first and queue the upload")
    func dayPropertiesWriteLocallyAndQueue() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.entryRepository
        harness.stub("PUT", "/api/day-properties", status: 500, json: #"{"error": "boom"}"#)

        try await repo.setFastingDay(date: "2026-06-01", isFastingDay: true)
        await harness.syncManager.drainPendingQueue()

        #expect(repo.isFastingDay(date: "2026-06-01") == true)
        #expect(harness.syncManager.queuedRows().count == 1)
    }

    @Test("Copy entries duplicates the day locally and queues one create per entry")
    func copyEntriesCopiesLocally() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.entryRepository
        try harness.context.insert(LocalEntry(
            entry: harness.entry(id: "e1", date: "2026-06-01", foodId: "f1"),
            date: "2026-06-01"
        ))
        try harness.context.insert(LocalEntry(
            entry: harness.entry(id: "e2", date: "2026-06-01", mealType: "dinner"),
            date: "2026-06-01"
        ))
        try harness.context.save()

        let copied = try await repo.copyEntries(fromDate: "2026-06-01", toDate: "2026-06-02")

        #expect(copied == 2)
        let day = repo.entries(date: "2026-06-02")
        #expect(day.count == 2)
        #expect(day.allSatisfy { LocalStore.isTempId($0.id) })
        #expect(day.first?.totalCalories == 100) // display macros survive the copy
        #expect(harness.syncManager.queuedRows().count == 2)
        #expect(harness.recordedRequests.isEmpty)
    }

    @Test("Copy entries moves the eaten time onto the target day")
    func copyEntriesKeepsTimeOfDay() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.entryRepository
        try harness.context.insert(LocalEntry(
            entry: harness.entry(id: "e1", date: "2026-06-01", foodId: "f1", eatenAt: "2026-06-01T08:30:00Z"),
            date: "2026-06-01"
        ))
        try harness.context.save()

        _ = try await repo.copyEntries(fromDate: "2026-06-01", toDate: "2026-06-03")

        let copy = try #require(repo.entries(date: "2026-06-03").first)
        #expect(copy.eatenAt == DateFormatting.eatenAt("2026-06-01T08:30:00Z", onDate: "2026-06-03"))
    }

    @Test("Copy entries falls back to the server copy when the local source day is empty")
    func copyEntriesFallsBackToServerCopy() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.entryRepository
        // Fresh install/upgrade: the local store has nothing for the source day.
        harness.stub("POST", "/api/entries/copy", json: """
        {"entries": [
            {"id": "c1", "mealType": "lunch", "servings": 1, "foodId": "f1",
             "foodName": "Rice", "calories": 130, "date": "2026-06-02"},
            {"id": "c2", "mealType": "dinner", "servings": 2, "quickName": "Soup",
             "quickCalories": 90, "date": "2026-06-02"}
        ]}
        """)

        let copied = try await repo.copyEntries(fromDate: "2026-06-01", toDate: "2026-06-02")

        #expect(copied == 2)
        #expect(harness.recordedRequests == ["POST /api/entries/copy"])
        let day = repo.entries(date: "2026-06-02")
        #expect(Set(day.map(\.id)) == ["c1", "c2"])
        // Server-side copies are already persisted — nothing queues.
        #expect(harness.syncManager.queuedRows().isEmpty)
    }

    @Test("Copy entries stays local-only in Local mode even when the source day is empty")
    func copyEntriesLocalModeNeverCallsServer() async throws {
        let harness = try RepositoryHarness(mode: .local)

        let copied = try await harness.entryRepository.copyEntries(fromDate: "2026-06-01", toDate: "2026-06-02")

        #expect(copied == 0)
        #expect(harness.recordedRequests.isEmpty)
    }

    // MARK: Foods

    @Test("Drained food create replaces the temp id and remaps entry references")
    func foodCreateDrainReplacesTempIdAndRemaps() async throws {
        let harness = try RepositoryHarness()
        let foodRepo = harness.foodRepository
        let entryRepo = harness.entryRepository
        harness.stub("POST", "/api/foods", json: """
        {"food": {
            "id": "f-server", "userId": "u1", "name": "Skyr", "servingSize": 150, "servingUnit": "g",
            "calories": 98, "protein": 16, "carbs": 6, "fat": 0.2, "fiber": 0, "isFavorite": false
        }}
        """)
        harness.stub("POST", "/api/entries", json: """
        {"entry": {"id": "e-server", "userId": "u1", "date": "2026-06-01", "mealType": "lunch", "servings": 1}}
        """)

        let create = FoodCreate(
            name: "Skyr", servingSize: 150, servingUnit: .g,
            calories: 98, protein: 16, carbs: 6, fat: 0.2, fiber: 0
        )
        let temp = try await foodRepo.createFood(create)
        _ = try await entryRepo.createEntry(
            EntryCreate(foodId: temp.id, mealType: "lunch", servings: 1, date: "2026-06-01"),
            food: temp
        )
        await harness.syncManager.drainPendingQueue()

        #expect(foodRepo.food(id: "f-server")?.name == "Skyr")
        #expect(foodRepo.food(id: temp.id)?.id == "f-server")
        // The entry row now points at the server food id.
        #expect(entryRepo.entries(date: "2026-06-01").first?.foodId == "f-server")
        #expect(harness.syncManager.queuedRows().isEmpty)

        // The POSTed bodies must carry the create payload and — for the
        // chained entry — the remapped server food id, not the temp id.
        let foodBody = try #require(harness.recordedBodies("POST", "/api/foods").first)
        let foodCreate = try JSONDecoder().decode(FoodCreate.self, from: foodBody)
        #expect(foodCreate.name == "Skyr")
        #expect(foodCreate.calories == 98)
        let entryBody = try #require(harness.recordedBodies("POST", "/api/entries").first)
        let entryCreate = try JSONDecoder().decode(EntryCreate.self, from: entryBody)
        #expect(entryCreate.foodId == "f-server")
    }

    /// The server computes an entry's name and macros from its food as it is now, so a
    /// Local-mode diary must not keep the numbers from before a food edit: they changed the
    /// moment the entries were uploaded after sign-in.
    @Test("A food edit changes the entries that log it as the server would")
    func foodEditRewritesTheEntriesThatLogIt() async throws {
        let harness = try RepositoryHarness(mode: .local)
        let foodRepo = harness.foodRepository
        let entryRepo = harness.entryRepository
        let skyr = try await foodRepo.createFood(FoodCreate(
            name: "Skyr", servingSize: 100, servingUnit: .g,
            calories: 200, protein: 20, carbs: 25, fat: 8, fiber: 3
        ))
        let lunch = try await entryRepo.createEntry(
            EntryCreate(foodId: skyr.id, mealType: "Lunch", servings: 2, date: "2026-06-01"),
            food: skyr
        )
        let snack = try await entryRepo.createEntry(
            EntryCreate(
                foodId: skyr.id, mealType: "Snacks", servings: 1, date: "2026-06-01",
                quickName: "Half a Skyr", quickCalories: 150
            ),
            food: skyr
        )
        let snackLogged = try #require(entryRepo.entries(date: "2026-06-01").first { $0.id == snack.id })
        #expect(snackLogged.displayName == "Half a Skyr")
        #expect(snackLogged.totalCalories == 150)
        #expect(snackLogged.totalProtein == 20)
        var rewrittenDays: [Set<String>] = []
        foodRepo.onEntriesRewritten = { rewrittenDays.append($0) }

        _ = try await foodRepo.updateFood(id: skyr.id, FoodCreate(
            name: "Skyr nature", servingSize: 150, servingUnit: .g,
            calories: 120, protein: 15, carbs: 6, fat: 0.3, fiber: 0
        ))

        let day = entryRepo.entries(date: "2026-06-01")
        let lunchNow = try #require(day.first { $0.id == lunch.id })
        #expect(lunchNow.displayName == "Skyr nature")
        #expect(lunchNow.totalCalories == 240)
        #expect(lunchNow.totalProtein == 30)
        #expect(lunchNow.servingSize == 150)
        let snackNow = try #require(day.first { $0.id == snack.id })
        #expect(snackNow.displayName == "Half a Skyr")
        #expect(snackNow.totalCalories == 150)
        #expect(snackNow.totalProtein == 15)
        #expect(day.map(\.totalCalories).reduce(0, +) == 390)
        #expect(rewrittenDays == [["2026-06-01"]])
    }

    @Test("A food edit that changes nothing its entries show leaves them untouched")
    func foodEditOfOtherFieldsLeavesEntriesAlone() async throws {
        let harness = try RepositoryHarness(mode: .local)
        let foodRepo = harness.foodRepository
        let create = FoodCreate(
            name: "Skyr", servingSize: 100, servingUnit: .g,
            calories: 200, protein: 20, carbs: 25, fat: 8, fiber: 3
        )
        let skyr = try await foodRepo.createFood(create)
        _ = try await harness.entryRepository.createEntry(
            EntryCreate(foodId: skyr.id, mealType: "Lunch", servings: 1, date: "2026-06-01"),
            food: skyr
        )
        var rewrittenDays: [Set<String>] = []
        foodRepo.onEntriesRewritten = { rewrittenDays.append($0) }

        var edit = create
        edit.barcode = "7610000000000"
        edit.iron = 2
        let edited = try await foodRepo.updateFood(id: skyr.id, edit)

        #expect(rewrittenDays.isEmpty)
        #expect(!FoodRepository.changesEntries(skyr, edited))
        let entry = try #require(harness.entryRepository.entries(date: "2026-06-01").first)
        #expect(entry.totalCalories == 200)
        #expect(try FoodRepository.entry(entry, showing: skyr) == nil)
    }

    @Test("Food create keeps the temp row when the upload fails")
    func foodCreateKeepsTempRowOnFailure() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.foodRepository
        harness.stub("POST", "/api/foods", status: 500, json: #"{"error": "boom"}"#)

        let create = FoodCreate(
            name: "Skyr", servingSize: 150, servingUnit: .g,
            calories: 98, protein: 16, carbs: 6, fat: 0.2, fiber: 0
        )
        _ = try await repo.createFood(create)
        await harness.syncManager.drainPendingQueue()

        let local = repo.searchLocal("Skyr")
        #expect(local.count == 1)
        #expect(LocalStore.isTempId(local.first?.id ?? ""))
        #expect(harness.syncManager.queuedRows().count == 1)
    }

    @Test("Local search matches English labels, ranked after names and before brands")
    func localSearchMatchesLabels() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.foodRepository
        func insert(_ id: String, _ name: String, brand: String? = nil, labels: [String]) throws {
            var food = try FoodRepository.makeFood(from: FoodCreate(
                name: name, brand: brand, servingSize: 100, servingUnit: .g,
                calories: 1, protein: 0, carbs: 0, fat: 0, fiber: 0
            ), id: id)
            food = try JSONPatch.merged(Food.self, base: food, patch: ["labels": labels])
            harness.context.insert(LocalFood(food: food))
        }
        try insert("f-brot", "Vollkornbrot", labels: ["bread", "sliced bread"])
        try insert("f-toast", "Toastbrot", labels: [])
        try insert("f-spread", "Aufstrich", brand: "Bread & Co", labels: [])
        try insert("f-banana", "Banane", labels: ["banana", "fruit"])
        try harness.context.save()

        #expect(repo.searchLocal("bread").map(\.id) == ["f-brot", "f-spread"])
        // Plural and case fold through the same normalizer as the stored label.
        #expect(repo.searchLocal("Breads").map(\.id) == ["f-brot"])
        #expect(repo.searchLocal("brot").map(\.id) == ["f-toast", "f-brot"])
        #expect(repo.searchLocal("fruit").map(\.id) == ["f-banana"])
    }

    @Test("Setting labels updates the row optimistically and queues the PUT")
    func setLabelsQueuesWrite() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.foodRepository
        harness.stub("PUT", "/api/foods/f-1/labels", json: #"{"labels": ["banana", "fruit"], "dropped": []}"#)
        let food = try FoodRepository.makeFood(from: FoodCreate(
            name: "Banane", servingSize: 100, servingUnit: .g,
            calories: 89, protein: 1, carbs: 23, fat: 0, fiber: 2
        ), id: "f-1")
        harness.context.insert(LocalFood(food: food))
        try harness.context.save()

        let updated = try await repo.setLabels(id: "f-1", labels: ["Bananas", "FRUIT", "bananas"])
        #expect(updated.labels == ["banana", "fruit"])
        #expect(repo.searchLocal("banana").map(\.id) == ["f-1"])
        #expect(harness.syncManager.queuedRows().count == 1)

        let drained = await harness.syncManager.drainPendingQueue()
        #expect(drained == 1)
        #expect(harness.recordedRequests == ["PUT /api/foods/f-1/labels"])
        #expect(harness.syncManager.errors.isEmpty)
    }

    @Test("A queued label write follows its food to the server id")
    func setLabelsRemapsTempId() {
        let op = SyncOperation.setFoodLabels(id: "temp-1", labels: ["banana"])
        let remapped = op.remappingReferences(from: "temp-1", to: "srv-1")
        guard case let .setFoodLabels(id, labels)? = remapped else {
            Issue.record("expected a remapped setFoodLabels")
            return
        }
        #expect(id == "srv-1")
        #expect(labels == ["banana"])
        #expect(op.remappingReferences(from: "other", to: "x") == nil)
        #expect(op.affectedTable == "foods")
        #expect(op.affectedId == "temp-1")
    }

    @Test("Adding generated labels merges with the existing set, normalizes, caps at 20 and sorts, then queues an extend PUT")
    func addGeneratedLabelsMergesAndCaps() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.foodRepository
        harness.stub("PUT", "/api/foods/f-1/labels", json: #"{"labels": [], "dropped": []}"#)
        var food = try FoodRepository.makeFood(from: FoodCreate(
            name: "Banane", servingSize: 100, servingUnit: .g,
            calories: 89, protein: 1, carbs: 23, fat: 0, fiber: 2
        ), id: "f-1")
        food = try JSONPatch.merged(Food.self, base: food, patch: ["labels": ["banana"]])
        harness.context.insert(LocalFood(food: food))
        try harness.context.save()

        // Far more than the 20-per-food cap, with a duplicate ("Bananas") of
        // what's already stored — normalizeAll both dedupes and caps.
        let generated = (1 ... 25).map { "label\($0)" } + ["Bananas"]
        let updated = try await repo.addGeneratedLabels(id: "f-1", labels: generated)

        #expect(updated.labels?.count == LabelNormalizer.maxLabelsPerFood)
        #expect(updated.labels?.contains("banana") == true)
        #expect(updated.labels?.contains("label25") == false)
        #expect(updated.labels == updated.labels?.sorted())

        let drained = await harness.syncManager.drainPendingQueue()
        #expect(drained == 1)
        let body = try #require(harness.recordedBodies("PUT", "/api/foods/f-1/labels").first)
        let json = try #require(JSONSerialization.jsonObject(with: body) as? [String: Any])
        #expect(json["source"] as? String == "llm")
        #expect(json["mode"] as? String == "extend")
        #expect(harness.syncManager.errors.isEmpty)
    }

    @Test("Suggestions that add nothing new leave the food and the queue untouched")
    func addGeneratedLabelsNoOpsWhenEmpty() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.foodRepository
        var food = try FoodRepository.makeFood(from: FoodCreate(
            name: "Banane", servingSize: 100, servingUnit: .g,
            calories: 89, protein: 1, carbs: 23, fat: 0, fiber: 2
        ), id: "f-1")
        food = try JSONPatch.merged(Food.self, base: food, patch: ["labels": ["banana"]])
        harness.context.insert(LocalFood(food: food))
        try harness.context.save()

        let updated = try await repo.addGeneratedLabels(id: "f-1", labels: [])
        #expect(updated.labels == ["banana"])
        #expect(harness.syncManager.queuedRows().isEmpty)
    }

    @Test("A queued generated-label write follows its food to the server id")
    func addGeneratedLabelsRemapsTempId() {
        let op = SyncOperation.addGeneratedFoodLabels(id: "temp-1", labels: ["banana"])
        let remapped = op.remappingReferences(from: "temp-1", to: "srv-1")
        guard case let .addGeneratedFoodLabels(id, labels)? = remapped else {
            Issue.record("expected a remapped addGeneratedFoodLabels")
            return
        }
        #expect(id == "srv-1")
        #expect(labels == ["banana"])
        #expect(op.remappingReferences(from: "other", to: "x") == nil)
        #expect(op.affectedTable == "foods")
        #expect(op.affectedId == "temp-1")
    }

    @Test("A queued generated-label write decodes back to the same operation")
    func addGeneratedLabelsCodableRoundTrip() throws {
        let op = SyncOperation.addGeneratedFoodLabels(id: "f-1", labels: ["banana", "fruit"])
        let data = try JSONEncoder().encode(op)
        let decoded = try JSONDecoder().decode(SyncOperation.self, from: data)
        guard case let .addGeneratedFoodLabels(id, labels) = decoded else {
            Issue.record("expected addGeneratedFoodLabels to decode back to itself")
            return
        }
        #expect(id == "f-1")
        #expect(labels == ["banana", "fruit"])
    }

    @Test("Updating a temp food rewrites the queued create body")
    func foodUpdateCoalescesIntoQueuedCreate() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.foodRepository

        let create = FoodCreate(
            name: "Skyr", servingSize: 150, servingUnit: .g,
            calories: 98, protein: 16, carbs: 6, fat: 0.2, fiber: 0
        )
        let temp = try await repo.createFood(create)
        let edited = FoodCreate(
            name: "Skyr Vanilla", servingSize: 150, servingUnit: .g,
            calories: 105, protein: 15, carbs: 9, fat: 0.2, fiber: 0
        )
        _ = try await repo.updateFood(id: temp.id, edited)

        let queued = harness.syncManager.queuedRows()
        #expect(queued.count == 1)
        guard case let .createFood(body, localId)? = queued.first?.operation() else {
            Issue.record("expected a coalesced createFood operation")
            return
        }
        #expect(localId == temp.id)
        #expect(body.name == "Skyr Vanilla")
        #expect(body.calories == 105)
        #expect(repo.food(id: temp.id)?.name == "Skyr Vanilla")
    }

    @Test("A field a food edit leaves out keeps its value on the local row")
    func foodUpdateKeepsFieldsTheEditLeavesOut() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.foodRepository
        // A scanned food carrying extended nutrients and OFF metadata.
        let scanned = try JSONPatch.decode(Food.self, from: [
            "id": "f1", "userId": "u1", "name": "Skyr", "servingSize": 150, "servingUnit": "g",
            "calories": 98, "protein": 16, "carbs": 6, "fat": 0.2, "fiber": 0, "isFavorite": false,
            "saturatedFat": 0.1, "sodium": 55, "vitaminB12": 0.7,
            "nutriScore": "a", "novaGroup": 1, "additives": ["en:e330"],
            "ingredientsText": "Milk, cultures", "imageUrl": "https://img.example/skyr.jpg",
        ])
        try harness.context.insert(LocalFood(food: scanned))
        try harness.context.save()

        // An absent key is not a clear: only `clearedKeys` empties a field.
        _ = try await repo.updateFood(id: "f1", FoodCreate(
            name: "Skyr Natural", servingSize: 150, servingUnit: .g,
            calories: 99, protein: 16, carbs: 6, fat: 0.2, fiber: 0
        ))

        let updated = try #require(repo.food(id: "f1"))
        #expect(updated.name == "Skyr Natural")
        #expect(updated.calories == 99)
        #expect(updated.saturatedFat == 0.1)
        #expect(updated.sodium == 55)
        #expect(updated.vitaminB12 == 0.7)
        #expect(updated.nutriScore == "a")
        #expect(updated.novaGroup == 1)
        #expect(updated.additives == ["en:e330"])
        #expect(updated.ingredientsText == "Milk, cultures")
        #expect(updated.imageUrl == "https://img.example/skyr.jpg")
    }

    @Test("Editing a temp food merges into the queued create instead of replacing it")
    func foodUpdateMergesIntoQueuedCreate() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.foodRepository

        var create = FoodCreate(
            name: "Skyr", servingSize: 150, servingUnit: .g,
            calories: 98, protein: 16, carbs: 6, fat: 0.2, fiber: 0
        )
        create.saturatedFat = 0.1
        create.nutriScore = "a"
        create.ingredientsText = "Milk, cultures"
        let temp = try await repo.createFood(create)

        // Editing the name must not strip the scanned fields from the upload.
        _ = try await repo.updateFood(id: temp.id, FoodCreate(
            name: "Skyr Natural", servingSize: 150, servingUnit: .g,
            calories: 98, protein: 16, carbs: 6, fat: 0.2, fiber: 0
        ))

        let queued = harness.syncManager.queuedRows()
        #expect(queued.count == 1)
        guard case let .createFood(body, _)? = queued.first?.operation() else {
            Issue.record("expected a coalesced createFood operation")
            return
        }
        #expect(body.name == "Skyr Natural")
        #expect(body.saturatedFat == 0.1)
        #expect(body.nutriScore == "a")
        #expect(body.ingredientsText == "Milk, cultures")
        // The local row keeps them too.
        #expect(repo.food(id: temp.id)?.saturatedFat == 0.1)
        #expect(repo.food(id: temp.id)?.nutriScore == "a")
    }

    @Test("A field the edit form emptied is cleared locally and queued as an explicit null")
    func foodEditClearsEmptiedFields() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.foodRepository
        let stored = try JSONPatch.decode(Food.self, from: [
            "id": "f1", "userId": "u1", "name": "Skyr", "brand": "Emmi", "barcode": "7610000000104",
            "servingSize": 150, "servingUnit": "g", "calories": 98, "protein": 16, "carbs": 6, "fat": 0.2,
            "fiber": 0, "isFavorite": false, "sodium": 55, "vitaminB12": 0.7, "nutriScore": "a",
        ])
        try harness.context.insert(LocalFood(food: stored))
        try harness.context.save()
        var edit = FoodCreate(
            name: "Skyr", servingSize: 150, servingUnit: .g,
            calories: 98, protein: 16, carbs: 6, fat: 0.2, fiber: 0, barcode: "7610000000104"
        )
        edit.vitaminB12 = 0.7
        edit.clearedKeys = ["brand", "sodium"]

        _ = try await repo.updateFood(id: "f1", edit)

        let updated = try #require(repo.food(id: "f1"))
        #expect(updated.brand == nil)
        #expect(updated.sodium == nil)
        #expect(updated.vitaminB12 == 0.7)
        #expect(updated.barcode == "7610000000104")
        #expect(updated.nutriScore == "a")
        guard case let .updateFood(id, body)? = harness.syncManager.queuedRows().first?.operation() else {
            Issue.record("expected a queued updateFood operation")
            return
        }
        let sent = try JSONPatch.dictionary(of: body)
        #expect(id == "f1")
        #expect(sent["brand"] is NSNull)
        #expect(sent["sodium"] is NSNull)
        #expect(sent["vitaminB12"] as? Double == 0.7)
        #expect(sent["nutriScore"] == nil)
    }

    @Test("A field emptied on a food not uploaded yet is dropped from the queued create")
    func tempFoodEditClearsEmptiedFields() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.foodRepository
        var create = FoodCreate(
            name: "Skyr", brand: "Emmi", servingSize: 150, servingUnit: .g,
            calories: 98, protein: 16, carbs: 6, fat: 0.2, fiber: 0
        )
        create.sodium = 55
        let temp = try await repo.createFood(create)
        var edit = FoodCreate(
            name: "Skyr", servingSize: 150, servingUnit: .g,
            calories: 98, protein: 16, carbs: 6, fat: 0.2, fiber: 0
        )
        edit.clearedKeys = ["brand", "sodium"]

        _ = try await repo.updateFood(id: temp.id, edit)

        guard case let .createFood(body, _)? = harness.syncManager.queuedRows().first?.operation() else {
            Issue.record("expected a coalesced createFood operation")
            return
        }
        #expect(body.brand == nil)
        #expect(body.sodium == nil)
        #expect(repo.food(id: temp.id)?.brand == nil)
        #expect(repo.food(id: temp.id)?.sodium == nil)
    }

    @Test("Toggle favorite flips the local row and queues; temp ids patch the queued create")
    func toggleFavoriteUpdatesLocalFirst() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.foodRepository
        try harness.context.insert(LocalFood(food: harness.food(id: "f1", name: "Rice")))
        try harness.context.save()

        _ = try await repo.toggleFavorite(foodId: "f1", isFavorite: true)
        #expect(repo.food(id: "f1")?.isFavorite == true)
        #expect(repo.favorites().map(\.id) == ["f1"])
        #expect(harness.syncManager.queuedRows().last?.type == "toggle_favorite")

        let temp = try await repo.createFood(FoodCreate(
            name: "Oats", servingSize: 40, servingUnit: .g,
            calories: 150, protein: 5, carbs: 27, fat: 2.5, fiber: 4
        ))
        _ = try await repo.toggleFavorite(foodId: temp.id, isFavorite: true)
        let createRow = harness.syncManager.queuedOperations(table: "foods", affectedId: temp.id)
        #expect(createRow.count == 1)
        guard case let .createFood(body, _)? = createRow.first?.operation() else {
            Issue.record("expected the queued createFood to absorb the favorite flag")
            return
        }
        #expect(body.isFavorite == true)
    }

    @Test("Favorites refresh upserts foods and recipes and reconciles un-favorited rows")
    func refreshFavoritesReconciles() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.foodRepository
        try harness.context.insert(LocalFood(food: harness.food(id: "f1", name: "Old Fav", isFavorite: true)))
        try harness.context.save()
        harness.stub("GET", "/api/favorites", json: """
        {
            "foods": [{
                "id": "f2", "userId": "u1", "name": "New Fav", "servingSize": 100, "servingUnit": "g",
                "calories": 50, "protein": 5, "carbs": 5, "fat": 1, "fiber": 1, "isFavorite": true
            }],
            "recipes": [{
                "id": "r1", "userId": "u1", "name": "Fav Recipe", "totalServings": 1, "isFavorite": true
            }]
        }
        """)

        try await repo.refreshFavorites()

        #expect(repo.favorites().map(\.id) == ["f2"])
        #expect(repo.food(id: "f1")?.isFavorite == false)
        #expect(harness.recipeRepository.favoriteRecipes().map(\.id) == ["r1"])
    }

    @Test("Barcode lookup answers from the local store before hitting the API")
    func findByBarcodePrefersLocal() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.foodRepository
        try harness.context.insert(LocalFood(food: harness.food(id: "f1", name: "Bar", barcode: "123")))
        try harness.context.save()

        let found = try await repo.findByBarcode("123")

        #expect(found?.id == "f1")
        #expect(harness.recordedRequests.isEmpty)
    }

    @Test("A barcode owned by another food is reported, the food's own barcode is not")
    func foodWithBarcodeExcludesTheEditedFood() throws {
        let harness = try RepositoryHarness()
        let repo = harness.foodRepository
        try harness.context.insert(LocalFood(food: harness.food(id: "f1", name: "Cola", barcode: "123")))
        try harness.context.insert(LocalFood(food: harness.food(id: "f2", name: "Skyr")))
        try harness.context.save()

        #expect(repo.foodWithBarcode("123", excluding: "f2")?.name == "Cola")
        #expect(repo.foodWithBarcode("123", excluding: nil)?.name == "Cola")
        #expect(repo.foodWithBarcode("123", excluding: "f1") == nil)
        #expect(repo.foodWithBarcode("999", excluding: "f2") == nil)
        #expect(repo.foodWithBarcode("", excluding: "f2") == nil)
    }

    // TestFlight 2026-09-13 ("cannot log foods from OFF"): the proxy's barcode
    // response carried no `id`, `Food` requires one, so every OFF search hit
    // and every scan in Synced mode decoded to nil and surfaced as "Couldn't
    // add from Open Food Facts". The barcode stands in for the missing id.
    @Test("An Open Food Facts hit becomes a food even when the proxy omits `id`")
    func findOrCreateFromOpenFoodFactsToleratesMissingId() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.foodRepository
        harness.stub("GET", "/api/foods", json: #"{"foods": []}"#)
        harness.stub("GET", "/api/openfoodfacts/3760049790214", json: """
        {"product": {
            "name": "Pain De Mie Bio", "brand": "La Boulangère", "barcode": "3760049790214",
            "imageUrl": null, "nutriScore": "c", "novaGroup": 4, "servingSize": 100, "servingUnit": "g",
            "calories": 268, "protein": 8.1, "carbs": 47, "fat": 4.2, "fiber": 4.9,
            "additives": [], "ingredientsText": null, "categoriesTags": ["en:breads"]
        }}
        """)

        let food = try #require(try await repo.findOrCreateFromOpenFoodFacts(barcode: "3760049790214"))

        #expect(food.name == "Pain De Mie Bio")
        #expect(food.barcode == "3760049790214")
        #expect(food.calories == 268)
        #expect(repo.food(id: food.id) != nil)
    }

    // BISSBILANZ-33: a food deleted or merged away server-side (`mergeFoods`
    // re-points entries that already exist server-side, but not a still-
    // queued offline create) must stop surfacing from the local mirror once the
    // server's id list confirms it is gone — otherwise the same stale food keeps
    // producing dropped creates.

    private func listedFood(_ id: String, name: String, modifiedAt: String? = nil) -> String {
        let stamp = modifiedAt.map { ", \"serverModifiedAt\": \"\($0)\"" } ?? ""
        return """
        {"id": "\(id)", "userId": "u1", "name": "\(name)", "servingSize": 100, "servingUnit": "g",
         "calories": 100, "protein": 10, "carbs": 20, "fat": 5, "fiber": 3, "isFavorite": false\(stamp)}
        """
    }

    @Test("mirrorAll pages through the delta cursor, starting from the epoch")
    func mirrorAllFollowsCursor() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.foodRepository
        harness.stubSequence("GET", "/api/foods", [
            (status: 200, json: #"{"foods": [\#(listedFood("a", name: "A"))], "total": 1, "nextCursor": "cursor-1"}"#, headers: [:]),
            (status: 200, json: #"{"foods": [\#(listedFood("b", name: "B"))], "total": 1, "nextCursor": null}"#, headers: [:]),
        ])
        harness.stub("GET", "/api/foods/ids", json: #"{"ids": ["a", "b"]}"#)

        try await repo.mirrorAll()

        #expect(repo.food(id: "a") != nil)
        #expect(repo.food(id: "b") != nil)
        let queries = harness.recordedQueries("GET", "/api/foods")
        #expect(queries.count == 2)
        #expect(queries[0].contains("modifiedSince=1970-01-01T00:00:00Z"))
        #expect(queries[0].contains("limit=1000"))
        #expect(!queries[0].contains("after="))
        #expect(queries[1].contains("after=cursor-1"))
        #expect(!queries[1].contains("modifiedSince="))
    }

    @Test("mirrorAll stores the newest serverModifiedAt and resumes a minute before it")
    func mirrorAllPersistsCheckpoint() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.foodRepository
        harness.stub("GET", "/api/foods", json: """
        {"foods": [
            \(listedFood("a", name: "A", modifiedAt: "2026-10-01T12:00:00.000Z")),
            \(listedFood("b", name: "B", modifiedAt: "2026-10-01T12:30:00.500Z"))
        ], "total": 2, "nextCursor": null}
        """)
        harness.stub("GET", "/api/foods/ids", json: #"{"ids": ["a", "b"]}"#)

        try await repo.mirrorAll()
        try await repo.mirrorAll()

        let queries = harness.recordedQueries("GET", "/api/foods")
        #expect(queries.count == 2)
        #expect(queries[0].contains("modifiedSince=1970-01-01T00:00:00Z"))
        #expect(queries[1].contains("modifiedSince=2026-10-01T12:29:00Z"))
    }

    @Test("mirrorAll ignores a checkpoint once the store has been emptied")
    func mirrorAllRestartsOnEmptyStore() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.foodRepository
        harness.defaults.set(1_800_000_000.0, forKey: FoodMirrorState.checkpointKey)
        harness.stub("GET", "/api/foods", json: #"{"foods": [], "total": 0, "nextCursor": null}"#)
        harness.stub("GET", "/api/foods/ids", json: #"{"ids": []}"#)

        try await repo.mirrorAll()

        #expect(harness.recordedQueries("GET", "/api/foods").first?.contains("modifiedSince=1970-01-01T00:00:00Z") == true)
    }

    @Test("mirrorAll upserts existing rows in place")
    func mirrorAllUpdatesExistingRows() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.foodRepository
        try harness.context.insert(LocalFood(food: harness.food(id: "a", name: "Old")))
        try harness.context.save()
        harness.stub("GET", "/api/foods", json: """
        {"foods": [\(listedFood("a", name: "New"))], "total": 1, "nextCursor": null}
        """)
        harness.stub("GET", "/api/foods/ids", json: #"{"ids": ["a"]}"#)

        try await repo.mirrorAll()

        #expect(repo.food(id: "a")?.name == "New")
        #expect(try harness.context.fetchCount(FetchDescriptor<LocalFood>()) == 1)
    }

    @Test("mirrorAll prunes a local food absent from the server's id list")
    func mirrorAllPrunesStaleFood() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.foodRepository
        try harness.context.insert(LocalFood(food: harness.food(id: "kept", name: "Kept")))
        try harness.context.insert(LocalFood(food: harness.food(id: "stale", name: "Stale")))
        try harness.context.save()
        harness.stub("GET", "/api/foods", json: """
        {"foods": [\(listedFood("kept", name: "Kept"))], "total": 1, "nextCursor": null}
        """)
        harness.stub("GET", "/api/foods/ids", json: #"{"ids": ["kept"]}"#)

        try await repo.mirrorAll()

        #expect(repo.food(id: "kept") != nil)
        #expect(repo.food(id: "stale") == nil)
    }

    @Test("mirrorAll compares ids case-insensitively and keeps pending and temp rows")
    func mirrorAllPruneKeepsProtectedRows() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.foodRepository
        let tempId = LocalStore.makeTempId()
        try harness.context.insert(LocalFood(food: harness.food(id: "AAAAAAAA-0000-4000-8000-000000000001", name: "Upper")))
        try harness.context.insert(LocalFood(food: harness.food(id: "pending", name: "Pending Edit")))
        try harness.context.insert(LocalFood(food: harness.food(id: tempId, name: "Temp")))
        try harness.context.insert(LocalFood(food: harness.food(id: "stale", name: "Stale")))
        try harness.context.save()
        harness.syncManager.enqueue(.updateFood(
            id: "pending",
            body: FoodCreate(
                name: "Pending Edit", servingSize: 100, servingUnit: .g,
                calories: 100, protein: 10, carbs: 20, fat: 5, fiber: 3
            )
        ))
        harness.stub("GET", "/api/foods", json: #"{"foods": [], "total": 0, "nextCursor": null}"#)
        harness.stub("GET", "/api/foods/ids", json: #"{"ids": ["aaaaaaaa-0000-4000-8000-000000000001"]}"#)

        try await repo.mirrorAll()

        #expect(repo.food(id: "AAAAAAAA-0000-4000-8000-000000000001") != nil)
        #expect(repo.food(id: "pending") != nil)
        #expect(repo.food(id: tempId) != nil)
        #expect(repo.food(id: "stale") == nil)
    }

    @Test("mirrorAll reconciles ids at most once a day unless asked")
    func mirrorAllThrottlesPrune() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.foodRepository
        harness.stub("GET", "/api/foods", json: #"{"foods": [], "total": 0, "nextCursor": null}"#)
        harness.stub("GET", "/api/foods/ids", json: #"{"ids": []}"#)

        try await repo.mirrorAll()
        try await repo.mirrorAll()
        #expect(harness.recordedRequests.filter { $0 == "GET /api/foods/ids" }.count == 1)

        try await repo.mirrorAll(reconcileDeletions: true)
        #expect(harness.recordedRequests.filter { $0 == "GET /api/foods/ids" }.count == 2)
    }

    @Test("mirrorAll prunes nothing when it stops at the page cap")
    func mirrorAllSkipsPruneWhenTruncated() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.foodRepository
        try harness.context.insert(LocalFood(food: harness.food(id: "stale", name: "Stale")))
        try harness.context.save()
        harness.stub("GET", "/api/foods", json: """
        {"foods": [\(listedFood("a", name: "A"))], "total": 1, "nextCursor": "more"}
        """)
        harness.stub("GET", "/api/foods/ids", json: #"{"ids": ["a"]}"#)

        try await repo.mirrorAll(maxPages: 2)

        #expect(repo.food(id: "a") != nil)
        #expect(repo.food(id: "stale") != nil)
        #expect(harness.recordedRequests.filter { $0 == "GET /api/foods/ids" }.isEmpty)
    }

    @Test("mirrorAll prunes nothing when the listing is interrupted")
    func mirrorAllSkipsPruneOnPartialListing() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.foodRepository
        try harness.context.insert(LocalFood(food: harness.food(id: "stale", name: "Stale")))
        try harness.context.save()
        harness.stubError("GET", "/api/foods", code: .notConnectedToInternet)

        do {
            try await repo.mirrorAll()
            Issue.record("expected mirrorAll to throw")
        } catch {
            // expected — a network failure mid-listing must not prune.
        }

        #expect(repo.food(id: "stale") != nil)
    }

    @Test("Local search is capped and ranks name matches first")
    func localSearchHonoursLimit() throws {
        let harness = try RepositoryHarness()
        let repo = harness.foodRepository
        for index in 0 ..< 60 {
            let name = "Apple \(String(format: "%02d", index))"
            try harness.context.insert(LocalFood(food: harness.food(id: "f-\(index)", name: name)))
        }
        try harness.context.insert(LocalFood(food: harness.food(id: "other", name: "Pear")))
        try harness.context.save()

        let hits = repo.searchLocal("apple")

        #expect(hits.count == 50)
        #expect(hits.first?.name == "Apple 00")
        #expect(repo.searchLocal("apple", limit: 5).map(\.name) == ["Apple 00", "Apple 01", "Apple 02", "Apple 03", "Apple 04"])
        #expect(repo.searchLocal("").isEmpty)
    }

    @Test("A delta page decodes its cursor and per-food serverModifiedAt, both optional")
    func deltaPageDecodes() throws {
        let decoder = JSONDecoder()
        let full = Data("""
        {"foods": [\(listedFood("a", name: "A", modifiedAt: "2026-10-01T12:00:00.123Z"))], "total": 1, "nextCursor": "c"}
        """.utf8)
        let bare = Data(#"{"foods": [], "total": 0}"#.utf8)
        let ids = Data(#"{"ids": ["a", "b"]}"#.utf8)

        let page = try decoder.decode(FoodsResponse.self, from: full)
        #expect(page.nextCursor == "c")
        #expect(page.foods.first?.serverModifiedAt == "2026-10-01T12:00:00.123Z")
        let end = try decoder.decode(FoodsResponse.self, from: bare)
        #expect(end.nextCursor == nil)
        #expect(try decoder.decode(FoodIdsResponse.self, from: ids).ids == ["a", "b"])
    }

    @Test("refreshFood prunes the local row when the server no longer has it")
    func refreshFoodPrunesOnNotFound() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.foodRepository
        try harness.context.insert(LocalFood(food: harness.food(id: "gone", name: "Gone")))
        try harness.context.save()
        harness.stub("GET", "/api/foods/gone", status: 404, json: #"{"error": "not found"}"#)

        do {
            try await repo.refreshFood(id: "gone")
            Issue.record("expected refreshFood to throw for a missing food")
        } catch {
            // expected
        }

        #expect(repo.food(id: "gone") == nil)
    }

    // MARK: Recipes

    @Test("Recipe refresh upserts by id, drops server-deleted and dead-lettered rows, keeps queued temp rows")
    func recipeRefreshUpserts() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.recipeRepository
        // Inserted directly with no queued create: a dead-lettered temp row.
        let deadTempId = LocalStore.makeTempId()
        try harness.context.insert(LocalRecipe(recipe: harness.recipe(id: "r1", name: "Stale")))
        try harness.context.insert(LocalRecipe(recipe: harness.recipe(id: deadTempId, name: "Dropped")))
        try harness.context.save()
        let pending = try await repo.createRecipe(RecipeCreate(
            name: "Pending",
            totalServings: 1,
            ingredients: [RecipeIngredientInput(foodId: "f1", quantity: 100, servingUnit: .g)]
        ))
        harness.stub("GET", "/api/recipes", json: """
        {"recipes": [{
            "id": "r2", "userId": "u1", "name": "Fresh", "totalServings": 4,
            "isFavorite": false, "calories": 800, "protein": 40, "carbs": 90, "fat": 25, "fiber": 10
        }]}
        """)

        try await repo.refresh()

        let ids = Set(repo.recipes().map(\.id))
        #expect(ids == [pending.id, "r2"])
        #expect(repo.recipe(id: "r2")?.calories == 800)
    }

    @Test("Drained recipe create replaces the temp id with the server record")
    func recipeCreateDrainReplacesTempId() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.recipeRepository
        harness.stub("POST", "/api/recipes", json: """
        {"recipe": {
            "id": "r-server", "userId": "u1", "name": "Bowl", "totalServings": 2,
            "isFavorite": false, "calories": 500, "protein": 30, "carbs": 60, "fat": 15, "fiber": 8
        }}
        """)

        let create = RecipeCreate(
            name: "Bowl",
            totalServings: 2,
            ingredients: [RecipeIngredientInput(foodId: "f1", quantity: 80, servingUnit: .g)]
        )
        let temp = try await repo.createRecipe(create)
        #expect(LocalStore.isTempId(temp.id))
        await harness.syncManager.drainPendingQueue()

        #expect(repo.recipes().map(\.id) == ["r-server"])
        #expect(repo.recipe(id: "r-server")?.calories == 500)
    }

    @Test("Local mode recipes compute macros from the local ingredient foods")
    func localModeRecipeMacrosComputedLocally() async throws {
        let harness = try RepositoryHarness(mode: .local)
        let recipeRepo = harness.recipeRepository
        let entryRepo = harness.entryRepository
        // 100 kcal / 10 P / 20 C / 5 F / 3 Fib per 100 g serving.
        try harness.context.insert(LocalFood(food: harness.food(id: "f1", name: "Rice")))
        try harness.context.save()

        // 150 g of f1 → factor 1.5 → 150 kcal total, 2 servings.
        let recipe = try await recipeRepo.createRecipe(RecipeCreate(
            name: "Bowl",
            totalServings: 2,
            ingredients: [RecipeIngredientInput(foodId: "f1", quantity: 150, servingUnit: .g)]
        ))

        #expect(recipe.calories == 150)
        #expect(recipe.protein == 15)
        #expect(recipe.carbs == 30)
        #expect(recipe.fat == 7.5)
        #expect(recipe.fiber == 4.5)

        // Logging the recipe contributes per-serving macros (total / servings).
        let entry = try await entryRepo.createEntry(
            EntryCreate(recipeId: recipe.id, mealType: "lunch", servings: 1, date: "2026-06-01"),
            recipe: recipe
        )
        #expect(entry.totalCalories == 75)
        let day = entryRepo.calendarDays(year: 2026, month: 6, calorieGoal: nil)
        #expect(day.first?.calories == 75)
    }

    @Test("Recipe ingredient edits apply to the local row and recompute macros")
    func recipeIngredientEditAppliesLocally() async throws {
        let harness = try RepositoryHarness(mode: .local)
        let repo = harness.recipeRepository
        try harness.context.insert(LocalFood(food: harness.food(id: "f1", name: "Rice")))
        try harness.context.save()
        let recipe = try await repo.createRecipe(RecipeCreate(
            name: "Bowl",
            totalServings: 2,
            ingredients: [RecipeIngredientInput(foodId: "f1", quantity: 150, servingUnit: .g)]
        ))

        _ = try await repo.updateRecipe(id: recipe.id, RecipeUpdate(
            ingredients: [RecipeIngredientInput(foodId: "f1", quantity: 300, servingUnit: .g)]
        ))

        let updated = try #require(repo.recipe(id: recipe.id))
        #expect(updated.ingredients?.count == 1)
        #expect(updated.ingredients?.first?.quantity == 300)
        #expect(updated.calories == 300)
        #expect(updated.protein == 30)
    }

    @Test("Setting a recipe image updates the row and queues an explicit PATCH")
    func recipeSetImageQueuesPatch() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.recipeRepository
        harness.stub("PATCH", "/api/recipes/r1", json: """
        {"recipe": {
            "id": "r1", "userId": "u1", "name": "Bowl", "totalServings": 2,
            "isFavorite": false, "imageUrl": null
        }}
        """)
        try harness.context.insert(LocalRecipe(recipe: harness.recipe(id: "r1", name: "Bowl")))
        try harness.context.save()

        let attached = try await repo.setImage(id: "r1", imageUrl: "/uploads/a1b2.webp")
        #expect(attached.imageUrl == "/uploads/a1b2.webp")
        #expect(repo.recipe(id: "r1")?.imageUrl == "/uploads/a1b2.webp")

        let removed = try await repo.setImage(id: "r1", imageUrl: nil)
        #expect(removed.imageUrl == nil)
        #expect(repo.recipe(id: "r1")?.imageUrl == nil)

        #expect(harness.syncManager.queuedRows().map(\.type) == ["set_recipe_image", "set_recipe_image"])
        let drained = await harness.syncManager.drainPendingQueue()
        #expect(drained == 2)
        #expect(harness.syncManager.errors.isEmpty)

        // The removal must travel as an explicit null — an omitted key reads
        // as "leave the image alone" on the server.
        let bodies = harness.recordedBodies("PATCH", "/api/recipes/r1")
        #expect(bodies.count == 2)
        let lastBody = try #require(bodies.last)
        let last = try JSONSerialization.jsonObject(with: lastBody) as? [String: Any]
        #expect(last?["imageUrl"] is NSNull)
    }

    @Test("A recipe image attached before the create uploads rides on the create body")
    func recipeSetImageCoalescesIntoQueuedCreate() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.recipeRepository
        let temp = try await repo.createRecipe(RecipeCreate(
            name: "Bowl",
            totalServings: 2,
            ingredients: [RecipeIngredientInput(foodId: "f1", quantity: 80, servingUnit: .g)]
        ))

        _ = try await repo.setImage(id: temp.id, imageUrl: "/uploads/a1b2.webp")

        let queued = harness.syncManager.queuedRows()
        #expect(queued.count == 1)
        guard case let .createRecipe(body, localId)? = queued.first?.operation() else {
            Issue.record("expected a coalesced createRecipe operation")
            return
        }
        #expect(localId == temp.id)
        #expect(body.imageUrl == "/uploads/a1b2.webp")
        #expect(repo.recipe(id: temp.id)?.imageUrl == "/uploads/a1b2.webp")
    }

    @Test("A queued recipe image write follows its recipe to the server id")
    func recipeSetImageRemapsTempId() {
        let op = SyncOperation.setRecipeImage(id: "temp-1", imageUrl: "/uploads/a1b2.webp")
        guard case let .setRecipeImage(id, imageUrl)? = op.remappingReferences(from: "temp-1", to: "r-1") else {
            Issue.record("expected a remapped setRecipeImage")
            return
        }
        #expect(id == "r-1")
        #expect(imageUrl == "/uploads/a1b2.webp")
        #expect(op.remappingReferences(from: "other", to: "x") == nil)
        #expect(op.affectedTable == "recipes")
        #expect(op.affectedId == "temp-1")
        #expect(op.typeName == "set_recipe_image")
    }

    @Test("A recipe's cookedWeight round-trips through create and cache")
    func recipeCookedWeightRoundTrips() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.recipeRepository

        let created = try await repo.createRecipe(RecipeCreate(
            name: "Stew",
            totalServings: 4,
            ingredients: [RecipeIngredientInput(foodId: "f1", quantity: 400, servingUnit: .g)],
            cookedWeight: 800
        ))

        #expect(created.cookedWeight == 800)
        #expect(repo.recipe(id: created.id)?.cookedWeight == 800)
        #expect(created.cookedWeightServingSize == 200)
    }

    @Test("Updating cookedWeight patches the local row and sends an explicit null when cleared")
    func recipeUpdateCookedWeightSetAndClear() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.recipeRepository
        harness.stub("PATCH", "/api/recipes/r1", json: """
        {"recipe": {
            "id": "r1", "userId": "u1", "name": "Stew", "totalServings": 4,
            "isFavorite": false, "cookedWeight": 800
        }}
        """)
        try harness.context.insert(LocalRecipe(recipe: harness.recipe(id: "r1", name: "Stew")))
        try harness.context.save()

        var update = RecipeUpdate()
        update.cookedWeight = .some(800)
        _ = try await repo.updateRecipe(id: "r1", update)
        #expect(repo.recipe(id: "r1")?.cookedWeight == 800)

        var clear = RecipeUpdate()
        clear.cookedWeight = .some(nil)
        _ = try await repo.updateRecipe(id: "r1", clear)
        #expect(repo.recipe(id: "r1")?.cookedWeight == nil)

        await harness.syncManager.drainPendingQueue()
        let bodies = harness.recordedBodies("PATCH", "/api/recipes/r1")
        #expect(bodies.count == 2)
        let lastBody = try #require(bodies.last)
        let last = try JSONSerialization.jsonObject(with: lastBody) as? [String: Any]
        #expect(last?["cookedWeight"] is NSNull)
    }

    @Test("Duplicating a recipe copies ingredients, servings and cooked weight but not favorite or image")
    func recipeDuplicateCopiesButDropsFavoriteAndImage() async throws {
        let harness = try RepositoryHarness(mode: .local)
        let repo = harness.recipeRepository
        try harness.context.insert(LocalFood(food: harness.food(id: "f1", name: "Rice")))
        try harness.context.save()
        let source = try await repo.createRecipe(RecipeCreate(
            name: "Rice Bowl",
            totalServings: 4,
            ingredients: [RecipeIngredientInput(foodId: "f1", quantity: 400, servingUnit: .g)],
            isFavorite: true,
            imageUrl: "/uploads/a1b2.webp",
            cookedWeight: 800
        ))

        let copy = try await repo.duplicateRecipe(id: source.id, name: "Rice Bowl (copy)")

        #expect(copy.id != source.id)
        #expect(copy.name == "Rice Bowl (copy)")
        #expect(copy.totalServings == 4)
        #expect(copy.cookedWeight == 800)
        #expect(copy.ingredients?.map(\.foodId) == ["f1"])
        #expect(copy.ingredients?.map(\.quantity) == [400])
        #expect(copy.calories == source.calories)
        #expect(copy.isFavorite == false)
        #expect(copy.imageUrl == nil)
        // The source recipe is untouched.
        #expect(repo.recipe(id: source.id) != nil)
    }

    // MARK: Weight

    @Test("Weight refresh upserts by id and updates changed rows")
    func weightRefreshUpsertsById() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.weightRepository
        try harness.context.insert(LocalWeightEntry(entry: harness.weight(id: "w1", date: "2026-06-01", kg: 80)))
        try harness.context.save()
        harness.stub("GET", "/api/weight", json: """
        {"entries": [
            {"id": "w1", "userId": "u1", "weightKg": 81, "entryDate": "2026-06-01"},
            {"id": "w2", "userId": "u1", "weightKg": 80.4, "entryDate": "2026-06-02"}
        ]}
        """)

        try await repo.refresh()

        let entries = repo.entries()
        #expect(entries.map(\.id) == ["w2", "w1"]) // newest first
        #expect(entries.last?.weightKg == 81)
        #expect(repo.latest()?.id == "w2")
    }

    @Test("Weight refresh leaves rows the server did not change untouched")
    func weightRefreshSkipsUnchangedRows() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.weightRepository
        // The same entry the server sends below, stored with another key order
        // and spacing than `JSONEncoder` writes: only a semantic compare keeps
        // this row out of the save.
        let stored = Data(#"{"weightKg": 74.2, "entryDate": "2026-06-01", "userId": "u1", "id": "w1"}"#.utf8)
        let row = try LocalWeightEntry(entry: harness.weight(id: "w1", date: "2026-06-01", kg: 74.2))
        row.jsonData = stored
        harness.context.insert(row)
        try harness.context.save()
        harness.stub("GET", "/api/weight", json: """
        {"entries": [{"id": "w1", "userId": "u1", "weightKg": 74.2, "entryDate": "2026-06-01"}]}
        """)

        try await repo.refresh()

        #expect(row.jsonData == stored)
        #expect(repo.entries().map(\.weightKg) == [74.2])
    }

    @Test("Weight pagination returns newest-first pages without overlap")
    func weightPaginationPages() throws {
        let harness = try RepositoryHarness()
        let repo = harness.weightRepository
        for day in 1 ... 7 {
            try harness.context.insert(LocalWeightEntry(entry: harness.weight(
                id: "w\(day)", date: String(format: "2026-06-%02d", day), kg: 80
            )))
        }
        try harness.context.save()

        #expect(repo.entries(offset: 0, limit: 3).map(\.id) == ["w7", "w6", "w5"])
        #expect(repo.entries(offset: 3, limit: 3).map(\.id) == ["w4", "w3", "w2"])
        // Last page is short; past the end is empty
        #expect(repo.entries(offset: 6, limit: 3).map(\.id) == ["w1"])
        #expect(repo.entries(offset: 7, limit: 3).isEmpty)
    }

    @Test("Weight closest picks the nearest day, preferring on-or-before on a tie")
    func weightClosestPicksNearestDay() throws {
        let harness = try RepositoryHarness()
        let repo = harness.weightRepository
        #expect(repo.closest(to: "2026-06-03") == nil)
        try harness.context.insert(LocalWeightEntry(entry: harness.weight(id: "w1", date: "2026-06-01", kg: 80)))
        try harness.context.insert(LocalWeightEntry(entry: harness.weight(id: "w5", date: "2026-06-05", kg: 79)))
        try harness.context.save()

        #expect(repo.closest(to: "2026-06-01")?.id == "w1")
        #expect(repo.closest(to: "2026-06-02")?.id == "w1")
        #expect(repo.closest(to: "2026-06-03")?.id == "w1") // tie → on-or-before wins
        #expect(repo.closest(to: "2026-06-04")?.id == "w5")
        #expect(repo.closest(to: "2026-05-20")?.id == "w1") // nothing before → nearest after
        #expect(repo.closest(to: "2026-06-20")?.id == "w5")
    }

    @Test("Drained weight create replaces the temp row with the server record")
    func weightCreateDrainReplacesTempId() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.weightRepository
        harness.stub("POST", "/api/weight", json: """
        {"entry": {"id": "w-server", "userId": "u1", "weightKg": 74.2, "entryDate": "2026-06-01"}}
        """)

        let temp = try await repo.createEntry(WeightCreate(weightKg: 74.2, entryDate: "2026-06-01"))
        #expect(LocalStore.isTempId(temp.id))
        await harness.syncManager.drainPendingQueue()

        #expect(repo.entries().map(\.id) == ["w-server"])
    }

    @Test("Weight create keeps the temp row when the upload fails")
    func weightCreateKeepsTempRowOnFailure() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.weightRepository
        harness.stub("POST", "/api/weight", status: 500, json: #"{"error": "boom"}"#)

        _ = try await repo.createEntry(WeightCreate(weightKg: 74.2, entryDate: "2026-06-01"))
        await harness.syncManager.drainPendingQueue()

        let entries = repo.entries()
        #expect(entries.count == 1)
        #expect(LocalStore.isTempId(entries.first?.id ?? ""))
        #expect(entries.first?.weightKg == 74.2)
    }

    /// Without this the next Health import brings the day back.
    @Test("A weight deleted here or elsewhere is dismissed for the Health import")
    func deletedWeightIsDismissed() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.weightRepository
        let days = [-40, -41, -42].map { DateFormatting.isoString(from: Date().adding(days: $0)) }
        defer { days.forEach { HealthImportLedger.record(nil, on: $0, .weight) } }
        for (index, day) in days.enumerated() {
            try harness.context.insert(LocalWeightEntry(entry: harness.weight(id: "w\(index)", date: day, kg: 80)))
            HealthImportLedger.record(.init(value: "80.0", at: Date()), on: day, .weight)
        }
        try harness.context.save()
        harness.stub("DELETE", "/api/weight/w0", json: #"{"success": true}"#)
        harness.stub("GET", "/api/weight", json: """
        {"entries": [{"id": "w2", "userId": "u1", "weightKg": 80, "entryDate": "\(days[2])"}]}
        """)

        try await repo.deleteEntry(id: "w0")
        #expect(HealthImportLedger.readings(.weight)[days[0]]?.value == nil)
        #expect(HealthImportLedger.readings(.weight)[days[1]]?.value == "80.0")
        try await repo.refresh()

        let readings = HealthImportLedger.readings(.weight)
        #expect(readings[days[0]] != nil)
        #expect(readings[days[1]] != nil)
        #expect(readings[days[1]]?.value == nil)
        #expect(readings[days[2]]?.value == "80.0")
    }

    /// A full list ends early, so what lies before it is no deletion.
    @Test("A night older than the server's list is not dismissed for the Health import")
    func oldNightIsNotDismissed() async throws {
        let harness = try RepositoryHarness()
        let days = [-50, -51, -52].map { DateFormatting.isoString(from: Date().adding(days: $0)) }
        defer { days.forEach { HealthImportLedger.record(nil, on: $0, .sleep) } }
        try harness.context.insert(LocalSleepEntry(entry: harness.sleepEntry(id: "newer", date: days[0])))
        try harness.context.insert(LocalSleepEntry(entry: harness.sleepEntry(id: "older", date: days[2])))
        try harness.context.save()
        let rows = (0 ..< 100).map {
            #"{"id": "s\#($0)", "userId": "u1", "entryDate": "\#(days[1])", "durationMinutes": 430, "quality": 8}"#
        }
        harness.stub("GET", "/api/sleep", json: #"{"entries": [\#(rows.joined(separator: ","))]}"#)

        try await harness.sleepRepository.refresh()

        let readings = HealthImportLedger.readings(.sleep)
        #expect(readings[days[0]] != nil)
        #expect(readings[days[2]] == nil)
    }

    // MARK: Sleep

    @Test("Sleep refresh upserts by id and drops rows deleted on the server")
    func sleepRefreshUpsertsById() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.sleepRepository
        try harness.context.insert(LocalSleepEntry(entry: harness.sleepEntry(
            id: "s1", date: "2026-06-01", durationMinutes: 400
        )))
        try harness.context.insert(LocalSleepEntry(entry: harness.sleepEntry(id: "gone", date: "2026-05-31")))
        try harness.context.save()
        harness.stub("GET", "/api/sleep", json: """
        {"entries": [
            {"id": "s1", "userId": "u1", "entryDate": "2026-06-01", "durationMinutes": 430, "quality": 8},
            {"id": "s2", "userId": "u1", "entryDate": "2026-06-02", "durationMinutes": 465, "quality": 6}
        ]}
        """)

        try await repo.refresh()

        let entries = repo.entries()
        #expect(entries.map(\.id) == ["s2", "s1"]) // newest first
        #expect(entries.last?.durationMinutes == 430)
        #expect(repo.latest()?.id == "s2")
    }

    @Test("Sleep refresh leaves rows the server did not change untouched")
    func sleepRefreshSkipsUnchangedRows() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.sleepRepository
        // See `weightRefreshSkipsUnchangedRows`: rewriting every unchanged row
        // made each refresh save the whole sleep history (BISSBILANZ-4C).
        let stored = Data(
            #"{"quality": 8, "durationMinutes": 430, "entryDate": "2026-06-01", "userId": "u1", "id": "s1"}"#.utf8
        )
        let row = try LocalSleepEntry(entry: harness.sleepEntry(
            id: "s1", date: "2026-06-01", durationMinutes: 430, quality: 8
        ))
        row.jsonData = stored
        harness.context.insert(row)
        try harness.context.save()
        harness.stub("GET", "/api/sleep", json: """
        {"entries": [{"id": "s1", "userId": "u1", "entryDate": "2026-06-01", "durationMinutes": 430, "quality": 8}]}
        """)

        try await repo.refresh()

        #expect(row.jsonData == stored)
        #expect(repo.entries().map(\.durationMinutes) == [430])
    }

    @Test("Sleep closest picks the nearest day, preferring on-or-before on a tie")
    func sleepClosestPicksNearestDay() throws {
        let harness = try RepositoryHarness()
        let repo = harness.sleepRepository
        #expect(repo.closest(to: "2026-06-03") == nil)
        try harness.context.insert(LocalSleepEntry(entry: harness.sleepEntry(id: "s1", date: "2026-06-01")))
        try harness.context.insert(LocalSleepEntry(entry: harness.sleepEntry(id: "s5", date: "2026-06-05")))
        try harness.context.save()

        #expect(repo.closest(to: "2026-06-02")?.id == "s1")
        #expect(repo.closest(to: "2026-06-03")?.id == "s1") // tie → on-or-before wins
        #expect(repo.closest(to: "2026-06-04")?.id == "s5")
        #expect(repo.closest(to: "2026-05-20")?.id == "s1") // nothing before → nearest after
    }

    @Test("Drained sleep create replaces the temp row with the server record")
    func sleepCreateDrainReplacesTempId() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.sleepRepository
        harness.stub("POST", "/api/sleep", json: """
        {"entry": {"id": "s-server", "userId": "u1", "entryDate": "2026-06-01", "durationMinutes": 450, "quality": 7}}
        """)

        let temp = try await repo.createEntry(SleepCreate(durationMinutes: 450, quality: 7, entryDate: "2026-06-01"))
        #expect(LocalStore.isTempId(temp.id))
        await harness.syncManager.drainPendingQueue()

        #expect(repo.entries().map(\.id) == ["s-server"])
    }

    @Test("Sleep create keeps the temp row when the upload fails")
    func sleepCreateKeepsTempRowOnFailure() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.sleepRepository
        harness.stub("POST", "/api/sleep", status: 500, json: #"{"error": "boom"}"#)

        _ = try await repo.createEntry(SleepCreate(durationMinutes: 450, quality: 7, entryDate: "2026-06-01"))
        await harness.syncManager.drainPendingQueue()

        let entries = repo.entries()
        #expect(entries.count == 1)
        #expect(LocalStore.isTempId(entries.first?.id ?? ""))
        #expect(entries.first?.durationMinutes == 450)
    }

    @Test("Editing a queued sleep create coalesces into the pending upload")
    func sleepUpdateCoalescesQueuedCreate() async throws {
        let harness = try RepositoryHarness(online: false)
        let repo = harness.sleepRepository

        let temp = try await repo.createEntry(SleepCreate(durationMinutes: 450, quality: 7, entryDate: "2026-06-01"))
        _ = try await repo.updateEntry(id: temp.id, SleepUpdate(durationMinutes: 480, quality: 9))

        let rows = harness.syncManager.queuedRows()
        #expect(rows.count == 1)
        guard case let .createSleep(body, _)? = rows.first?.operation() else {
            Issue.record("Expected a coalesced createSleep operation")
            return
        }
        #expect(body.durationMinutes == 480)
        #expect(body.quality == 9)
    }

    // MARK: Supplements

    @Test("Supplement log writes the local row and queues; the row survives upload failure")
    func supplementLogKeepsLocalOnFailure() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.supplementRepository
        try harness.context.insert(LocalSupplement(supplement: harness.supplement(id: "s1", name: "Vitamin D")))
        try harness.context.save()
        harness.stub("POST", "/api/supplements/s1/log", status: 500, json: #"{"error": "boom"}"#)

        try await repo.logSupplement(id: "s1", date: "2026-06-01")
        await harness.syncManager.drainPendingQueue()

        #expect(repo.loggedSupplementIds(date: "2026-06-01") == ["s1"])
        #expect(repo.localChecklist(date: "2026-06-01").first?.taken == true)
        #expect(harness.syncManager.queuedRows().count == 1)
    }

    @Test("Deleting a temp supplement removes its queued create and queued logs")
    func deleteTempSupplementCancelsQueuedCreateAndLogs() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.supplementRepository

        let temp = try await repo.createSupplement(
            SupplementCreate(name: "Magnesium", scheduleType: .daily, ingredients: [])
        )
        try await repo.logSupplement(id: temp.id, date: "2026-06-01")
        #expect(harness.syncManager.queuedRows().count == 2)

        try await repo.deleteSupplement(id: temp.id)
        await harness.syncManager.drainPendingQueue()

        #expect(repo.supplements().isEmpty)
        #expect(repo.loggedSupplementIds(date: "2026-06-01").isEmpty)
        #expect(harness.syncManager.queuedRows().isEmpty)
        #expect(harness.recordedRequests.isEmpty)
    }

    @Test("Unlogging a temp supplement cancels the queued log instead of queueing an unlog")
    func unlogTempSupplementCancelsQueuedLog() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.supplementRepository

        let temp = try await repo.createSupplement(
            SupplementCreate(name: "Zinc", scheduleType: .daily, ingredients: [])
        )
        try await repo.logSupplement(id: temp.id, date: "2026-06-01")
        try await repo.unlogSupplement(id: temp.id, date: "2026-06-01")

        let types = harness.syncManager.queuedRows().map(\.type)
        #expect(types == ["create_supplement"])
        #expect(repo.loggedSupplementIds(date: "2026-06-01").isEmpty)
    }

    @Test("Checklist refresh replaces the cached logs for the day")
    func checklistRefreshReplacesLogsByDate() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.supplementRepository
        try harness.context.insert(LocalSupplement(supplement: harness.supplement(id: "s1", name: "Vitamin D")))
        try harness.context.insert(LocalSupplement(supplement: harness.supplement(
            id: "s2",
            name: "Omega-3",
            sortOrder: 1
        )))
        harness.context.insert(LocalSupplementLog(supplementId: "s1", date: "2026-06-01", takenAt: "old"))
        try harness.context.save()
        harness.stub("GET", "/api/supplements/2026-06-01/checklist", json: """
        {"checklist": [
            {
                "supplement": {"id": "s1", "userId": "u1", "name": "Vitamin D", "scheduleType": "daily", "isActive": true, "sortOrder": 0, "ingredients": []},
                "taken": false, "takenAt": null
            },
            {
                "supplement": {"id": "s2", "userId": "u1", "name": "Omega-3", "scheduleType": "daily", "isActive": true, "sortOrder": 1, "ingredients": []},
                "taken": true, "takenAt": "2026-06-01T08:00:00Z"
            }
        ]}
        """)

        let checklist = try await repo.refreshChecklist(date: "2026-06-01")

        #expect(checklist.count == 2)
        #expect(repo.loggedSupplementIds(date: "2026-06-01") == ["s2"])
    }

    @Test("Drained supplement create replaces the temp id with the server record")
    func supplementCreateDrainReplacesTempId() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.supplementRepository
        harness.stub("POST", "/api/supplements", json: """
        {"supplement": {
            "id": "s-server", "userId": "u1", "name": "Magnesium",
            "scheduleType": "daily", "isActive": true, "sortOrder": 0, "ingredients": []
        }}
        """)

        let temp = try await repo.createSupplement(
            SupplementCreate(name: "Magnesium", scheduleType: .daily, ingredients: [])
        )
        #expect(LocalStore.isTempId(temp.id))
        await harness.syncManager.drainPendingQueue()

        #expect(repo.supplements().map(\.id) == ["s-server"])
    }

    @Test("Supplement ingredient edits apply to the local row in both modes")
    func supplementIngredientEditsApplyLocally() async throws {
        let harness = try RepositoryHarness(mode: .local)
        let repo = harness.supplementRepository

        // The supplement editor sends inline backing foods, not food ids.
        let inline = SupplementIngredientInput(
            foodId: nil,
            food: SupplementBackingFoodInput(
                name: "Magnesium citrate", servingSize: 1, servingUnit: "g",
                calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0,
                ingredientsText: "300 mg"
            ),
            servings: 1,
            sortOrder: 0
        )
        let created = try await repo.createSupplement(
            SupplementCreate(name: "Magnesium", scheduleType: .daily, ingredients: [inline])
        )
        #expect(created.ingredients.map(\.food.name) == ["Magnesium citrate"])
        #expect(repo.supplements().first?.ingredients.map(\.food.name) == ["Magnesium citrate"])

        var replacement = inline
        replacement.food = SupplementBackingFoodInput(
            name: "Magnesium glycinate", servingSize: 1, servingUnit: "g",
            calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0,
            ingredientsText: "200 mg"
        )
        _ = try await repo.updateSupplement(id: created.id, SupplementUpdate(ingredients: [replacement]))

        let updated = try #require(repo.supplements().first)
        #expect(updated.ingredients.map(\.food.name) == ["Magnesium glycinate"])
        #expect(updated.ingredients.first?.food.ingredientsText == "200 mg")
    }

    @Test("A supplement keeps its schedule rule through edits of other fields and of its ingredients")
    func supplementKeepsItsScheduleRule() async throws {
        let harness = try RepositoryHarness(mode: .local)
        let repo = harness.supplementRepository

        let created = try await repo.createSupplement(SupplementCreate(
            name: "Magnesium", scheduleType: .specificDays, scheduleDays: [1],
            scheduleStartDate: "2026-12-21", scheduleRule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO", ingredients: []
        ))
        #expect(created.scheduleRule == "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO")

        let inline = SupplementIngredientInput(
            foodId: nil,
            food: SupplementBackingFoodInput(
                name: "Magnesium citrate", servingSize: 1, servingUnit: "g",
                calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0, ingredientsText: "300 mg"
            ),
            servings: 1,
            sortOrder: 0
        )
        _ = try await repo.updateSupplement(
            id: created.id, SupplementUpdate(name: "Magnesium 2", ingredients: [inline])
        )
        let renamed = try #require(repo.supplements().first)
        #expect(renamed.scheduleRule == "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO")
        #expect(renamed.scheduleStartDate == "2026-12-21")
        #expect(renamed.ingredients.count == 1)

        _ = try await repo.updateSupplement(id: created.id, SupplementUpdate(
            scheduleType: .daily, scheduleRule: "FREQ=MONTHLY;BYMONTHDAY=1"
        ))
        let changed = try #require(repo.supplements().first)
        #expect(changed.scheduleRule == "FREQ=MONTHLY;BYMONTHDAY=1")
        #expect(changed.scheduleType == .daily)
        #expect(changed.ingredients.count == 1)
    }

    @Test("The local checklist lists a supplement on the days its rule is due")
    func localChecklistFollowsTheRule() async throws {
        let harness = try RepositoryHarness(mode: .local)
        let repo = harness.supplementRepository
        _ = try await repo.createSupplement(SupplementCreate(
            name: "Every other day", scheduleType: .everyOtherDay, scheduleStartDate: "2026-06-02",
            scheduleRule: "FREQ=DAILY;INTERVAL=2", ingredients: []
        ))
        _ = try await repo.createSupplement(SupplementCreate(
            name: "Monthly", scheduleType: .daily, scheduleRule: "FREQ=MONTHLY;BYMONTHDAY=-1", ingredients: []
        ))

        let names = ["2026-06-01", "2026-06-02", "2026-06-03", "2026-06-30"].map { day in
            repo.localChecklist(date: day).map(\.supplement.name).sorted()
        }
        #expect(names == [
            [],
            ["Every other day"],
            [],
            ["Every other day", "Monthly"],
        ])
    }

    // MARK: Reminders

    @Test("Drained reminder create replaces the temp row with the server record")
    func reminderCreateDrainReplacesTempId() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.reminderRepository
        harness.stub("POST", "/api/reminders", json: """
        {"reminder": {
            "id": "r-server", "userId": "u1", "kind": "meal", "mealType": "Breakfast",
            "time": "08:00", "weekdays": [0, 1, 2, 3, 4, 5, 6], "enabled": true
        }}
        """)

        let temp = try await repo.createReminder(ReminderCreate(
            kind: .meal, mealType: "Breakfast", time: "08:00", weekdays: Array(0 ... 6), enabled: true
        ))
        #expect(LocalStore.isTempId(temp.id))
        await harness.syncManager.drainPendingQueue()

        #expect(repo.reminders().map(\.id) == ["r-server"])
    }

    @Test("Toggling a reminder while its create is still queued coalesces into the pending upload")
    func reminderToggleCoalescesIntoQueuedCreate() async throws {
        let harness = try RepositoryHarness(online: false)
        let repo = harness.reminderRepository

        let temp = try await repo.createReminder(ReminderCreate(
            kind: .meal, mealType: "Breakfast", time: "08:00", weekdays: Array(0 ... 6), enabled: true
        ))
        _ = try await repo.updateReminder(id: temp.id, ReminderUpdate(enabled: false))

        let rows = harness.syncManager.queuedRows()
        #expect(rows.count == 1)
        guard case let .createReminder(body, _)? = rows.first?.operation() else {
            Issue.record("Expected a coalesced createReminder operation")
            return
        }
        #expect(body.enabled == false)
    }

    /// Reproduces the TestFlight report (1.49.0/107): creating a reminder and
    /// toggling it off before the screen reloaded from a background sync that
    /// had already drained. The create's local temp row is replaced wholesale
    /// (`LocalRemap.replaceReminder`), so a caller still holding the
    /// pre-drain id gets `.notFound` — the alert's "Not found" text is
    /// `APIError.notFound.errorDescription`. The real fix is `RemindersView`
    /// reloading its list whenever `SyncManager.pendingCount` changes rather
    /// than acting on a stale id; this pins down the repository contract that
    /// makes that reload necessary.
    @Test("Updating a reminder by its pre-drain temp id throws notFound once the create has resolved")
    func reminderUpdateAfterDrainThrowsNotFoundForStaleId() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.reminderRepository
        harness.stub("POST", "/api/reminders", json: """
        {"reminder": {
            "id": "r-server", "userId": "u1", "kind": "meal", "mealType": "Breakfast",
            "time": "08:00", "weekdays": [0, 1, 2, 3, 4, 5, 6], "enabled": true
        }}
        """)

        let temp = try await repo.createReminder(ReminderCreate(
            kind: .meal, mealType: "Breakfast", time: "08:00", weekdays: Array(0 ... 6), enabled: true
        ))
        await harness.syncManager.drainPendingQueue()
        #expect(repo.reminders().map(\.id) == ["r-server"])

        do {
            _ = try await repo.updateReminder(id: temp.id, ReminderUpdate(enabled: false))
            Issue.record("Expected updateReminder to throw for the now-replaced temp id")
        } catch APIError.notFound {
            // expected
        } catch {
            Issue.record("Expected APIError.notFound, got \(error)")
        }
    }

    @Test("A queued reminder update follows its reminder to the server id")
    func reminderUpdateRemapsTempId() {
        let op = SyncOperation.updateReminder(id: "temp-1", body: ReminderUpdate(enabled: false))
        let remapped = op.remappingReferences(from: "temp-1", to: "srv-1")
        guard case let .updateReminder(id, body)? = remapped else {
            Issue.record("expected a remapped updateReminder")
            return
        }
        #expect(id == "srv-1")
        #expect(body.enabled == false)
        #expect(op.remappingReferences(from: "other", to: "x") == nil)
    }

    @Test("A queued reminder delete follows its reminder to the server id")
    func reminderDeleteRemapsTempId() {
        let op = SyncOperation.deleteReminder(id: "temp-1")
        guard case let .deleteReminder(id)? = op.remappingReferences(from: "temp-1", to: "srv-1") else {
            Issue.record("expected a remapped deleteReminder")
            return
        }
        #expect(id == "srv-1")
        #expect(op.remappingReferences(from: "other", to: "x") == nil)
    }

    // MARK: Goals

    @Test("Goals write locally first and survive an upload failure")
    func goalsKeepLocalOnAPIFailure() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.goalsRepository
        harness.stub("POST", "/api/goals", status: 500, json: #"{"error": "boom"}"#)

        let goals = Goals(
            calorieGoal: 2100, proteinGoal: 155, carbGoal: 230,
            fatGoal: 68, fiberGoal: 32, sodiumGoal: nil, sugarGoal: nil
        )
        _ = try await repo.setGoals(goals)
        await harness.syncManager.drainPendingQueue()

        #expect(repo.goals()?.calorieGoal == 2100)
        #expect(repo.goals()?.proteinGoal == 155)
        #expect(harness.syncManager.queuedRows().count == 1)
    }

    @Test("Goals refresh caches the server value")
    func goalsRefreshCachesServerValue() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.goalsRepository
        harness.stub("GET", "/api/goals", json: """
        {"goals": {"calorieGoal": 1900, "proteinGoal": 140, "carbGoal": 200, "fatGoal": 60, "fiberGoal": 28}}
        """)

        try await repo.refresh()

        #expect(repo.goals()?.calorieGoal == 1900)
        #expect(repo.goals()?.fiberGoal == 28)
    }

    // MARK: Preferences

    @Test("Preferences update merges the partial update onto the cached value locally")
    func preferencesUpdateMergesLocally() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.preferencesRepository
        harness.context.insert(LocalPreferences(preferences: .defaults))
        try harness.context.save()
        harness.stub("PATCH", "/api/preferences", status: 500, json: #"{"error": "boom"}"#)

        var update = PreferencesUpdate()
        update.showWeightWidget = false
        update.visibleNutrients = ["sugar"]
        _ = try await repo.update(update)
        await harness.syncManager.drainPendingQueue()

        let merged = try #require(repo.preferences())
        #expect(merged.showWeightWidget == false)
        #expect(merged.visibleNutrients == ["sugar"])
        // Untouched fields keep their cached values.
        #expect(merged.showChartWidget == Preferences.defaults.showChartWidget)
        #expect(merged.startPage == Preferences.defaults.startPage)
    }

    @Test("A legacy day-properties toggle fans out to the three split toggles locally")
    func preferencesLegacyDayPropertiesFansOut() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.preferencesRepository
        harness.context.insert(LocalPreferences(preferences: .defaults))
        try harness.context.save()
        harness.stub("PATCH", "/api/preferences", status: 500, json: #"{"error": "boom"}"#)

        var update = PreferencesUpdate()
        update.showDayPropertiesWidget = false
        _ = try await repo.update(update)
        await harness.syncManager.drainPendingQueue()

        let hidden = try #require(repo.preferences())
        #expect(hidden.showWaterWidget == false)
        #expect(hidden.showActivityWidget == false)
        #expect(hidden.showNotesWidget == false)
        #expect(hidden.showDayPropertiesWidget == false)

        var single = PreferencesUpdate()
        single.showNotesWidget = true
        _ = try await repo.update(single)
        await harness.syncManager.drainPendingQueue()

        let merged = try #require(repo.preferences())
        #expect(merged.showWaterWidget == false)
        #expect(merged.showActivityWidget == false)
        #expect(merged.showNotesWidget == true)
        #expect(merged.showDayPropertiesWidget == true)
    }

    @Test("Choosing Claude stores the kind and keeps the legacy field on assistant")
    func preferencesClaudeChoiceMapsLegacyField() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.preferencesRepository
        harness.context.insert(LocalPreferences(preferences: .defaults))
        try harness.context.save()
        harness.stub("PATCH", "/api/preferences", status: 500, json: #"{"error": "boom"}"#)

        var update = PreferencesUpdate()
        update.aiTaskProcessor = Preferences.aiTaskProcessorClaude
        _ = try await repo.update(update)
        await harness.syncManager.drainPendingQueue()

        let claude = try #require(repo.preferences())
        #expect(claude.aiTaskProcessorKind == "claude")
        #expect(claude.aiTaskProcessor == "assistant")
        #expect(claude.effectiveAiTaskProcessor == "claude")

        var device = PreferencesUpdate()
        device.aiTaskProcessor = Preferences.aiTaskProcessorDevice
        _ = try await repo.update(device)
        await harness.syncManager.drainPendingQueue()

        let switched = try #require(repo.preferences())
        #expect(switched.aiTaskProcessorKind == "device")
        #expect(switched.aiTaskProcessor == "device")
        #expect(switched.effectiveAiTaskProcessor == "device")
    }

    @Test("Choosing today's big number stores it and sends it with PATCH /api/preferences")
    func preferencesTodayHeroFigureSyncs() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.preferencesRepository
        harness.context.insert(LocalPreferences(preferences: .defaults))
        try harness.context.save()
        harness.stub("PATCH", "/api/preferences", json: """
        {"preferences": {
            "showChartWidget": true, "showFavoritesWidget": true, "showSupplementsWidget": true,
            "showWeightWidget": true, "showMealBreakdownWidget": true, "showTopFoodsWidget": true,
            "showSleepWidget": true, "widgetOrder": [], "startPage": "dashboard", "favoriteTapAction": "instant",
            "favoriteMealAssignmentMode": "time_based", "visibleNutrients": [], "todayHeroFigure": "budget"
        }}
        """)

        var update = PreferencesUpdate()
        update.todayHeroFigure = TodayHeroFigure.budget.rawValue
        let merged = try await repo.update(update)
        #expect(merged.todayHeroFigure == "budget")
        #expect(repo.preferences()?.todayHeroFigure == "budget")
        #expect(repo.preferences()?.showChartWidget == Preferences.defaults.showChartWidget)

        await harness.syncManager.drainPendingQueue()
        let body = try #require(harness.recordedBodies("PATCH", "/api/preferences").first)
        let sent = try #require(JSONSerialization.jsonObject(with: body) as? [String: Any])
        #expect(sent["todayHeroFigure"] as? String == "budget")
        #expect(sent.count == 1)
        #expect(harness.syncManager.queuedRows().isEmpty)
    }

    @Test("Today's big number works on the device in Local mode")
    func preferencesTodayHeroFigureLocalMode() async throws {
        let harness = try RepositoryHarness(mode: .local)
        let repo = harness.preferencesRepository

        var update = PreferencesUpdate()
        update.todayHeroFigure = TodayHeroFigure.eaten.rawValue
        _ = try await repo.update(update)

        #expect(repo.preferences()?.todayHeroFigure == "eaten")
        #expect(harness.syncManager.queuedRows().isEmpty)
        #expect(harness.recordedRequests.isEmpty)
    }

    @Test("Switching off \"How was it?\" stores it, sends only it and leaves the widgets alone")
    func preferencesRatingPromptSyncs() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.preferencesRepository
        harness.context.insert(LocalPreferences(preferences: .defaults))
        try harness.context.save()
        #expect(repo.preferences()?.showsRatingPrompt == true)
        harness.stub("PATCH", "/api/preferences", json: """
        {"preferences": {
            "showChartWidget": true, "showFavoritesWidget": true, "showSupplementsWidget": true,
            "showWeightWidget": true, "showMealBreakdownWidget": true, "showTopFoodsWidget": true,
            "showSleepWidget": true, "widgetOrder": [], "startPage": "dashboard", "favoriteTapAction": "instant",
            "favoriteMealAssignmentMode": "time_based", "visibleNutrients": [], "showRatingPromptWidget": false
        }}
        """)

        var update = PreferencesUpdate()
        update.showRatingPromptWidget = false
        let merged = try await repo.update(update)
        #expect(merged.showsRatingPrompt == false)
        #expect(repo.preferences()?.showsRatingPrompt == false)

        await harness.syncManager.drainPendingQueue()
        let body = try #require(harness.recordedBodies("PATCH", "/api/preferences").first)
        let sent = try #require(JSONSerialization.jsonObject(with: body) as? [String: Any])
        #expect(sent["showRatingPromptWidget"] as? Bool == false)
        #expect(sent.count == 1)
        #expect(harness.syncManager.queuedRows().isEmpty)
        #expect(PreferencesRepository.affectsWidgets(sent) == false)
    }

    @Test("\"How was it?\" can be switched off on the device in Local mode")
    func preferencesRatingPromptLocalMode() async throws {
        let harness = try RepositoryHarness(mode: .local)
        let repo = harness.preferencesRepository

        var update = PreferencesUpdate()
        update.showRatingPromptWidget = false
        _ = try await repo.update(update)
        var other = PreferencesUpdate()
        other.showChartWidget = false
        _ = try await repo.update(other)

        #expect(repo.preferences()?.showsRatingPrompt == false)
        #expect(harness.recordedRequests.isEmpty)
    }

    @Test("A fresh device credits half of the workout calories, a stored 100 stays")
    func preferencesActivityCreditDefault() async throws {
        let harness = try RepositoryHarness(mode: .local)
        let repo = harness.preferencesRepository

        var update = PreferencesUpdate()
        update.activityGoalAdjustment = true
        let fresh = try await repo.update(update)
        #expect(fresh.activityCreditPercent == 50)

        update.activityCreditPercent = 100
        _ = try await repo.update(update)
        var other = PreferencesUpdate()
        other.timeZone = "Europe/Zurich"
        let kept = try await repo.update(other)
        #expect(kept.activityCreditPercent == 100)
    }

    @Test("Only a patch of today's big number leaves the widgets alone")
    func preferencesTodayHeroFigureSkipsWidgets() {
        #expect(PreferencesRepository.affectsWidgets(["todayHeroFigure": "eaten"]) == false)
        #expect(PreferencesRepository.affectsWidgets([:]) == false)
        #expect(PreferencesRepository.affectsWidgets(["todayHeroFigure": "eaten", "showWeightWidget": false]))
        #expect(PreferencesRepository.affectsWidgets(["activityCreditPercent": 50]))
        #expect(PreferencesRepository.affectsWidgets(["trainingEnabled": true, "showTrainingWidget": true]) == false)
    }

    @Test("Turning on one approval of the chat stores it, sends only it and leaves the widgets alone")
    func preferencesChatApprovalSyncs() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.preferencesRepository
        var stored = Preferences.defaults
        stored.chatAutoApproveAll = false
        stored.chatAutoApproveBulkChanges = true
        harness.context.insert(LocalPreferences(preferences: stored))
        try harness.context.save()
        harness.stub("PATCH", "/api/preferences", json: """
        {"preferences": {
            "showChartWidget": true, "showFavoritesWidget": true, "showSupplementsWidget": true,
            "showWeightWidget": true, "showMealBreakdownWidget": true, "showTopFoodsWidget": true,
            "showSleepWidget": true, "widgetOrder": [], "startPage": "dashboard", "favoriteTapAction": "instant",
            "favoriteMealAssignmentMode": "time_based", "visibleNutrients": [], "chatAutoApproveAll": true
        }}
        """)

        let merged = try await repo.update(ChatApproval.all.update(on: true))
        #expect(ChatApproval.all.isOn(in: merged))
        #expect(ChatApproval.bulkChanges.isOn(in: merged))
        #expect(repo.preferences()?.chatAutoApproveAll == true)

        await harness.syncManager.drainPendingQueue()
        let body = try #require(harness.recordedBodies("PATCH", "/api/preferences").first)
        let sent = try #require(JSONSerialization.jsonObject(with: body) as? [String: Any])
        #expect(sent["chatAutoApproveAll"] as? Bool == true)
        #expect(sent.count == 1)
        for approval in ChatApproval.allCases {
            let patch = try JSONPatch.dictionary(of: approval.update(on: true))
            #expect(patch.count == 1)
            #expect(PreferencesRepository.affectsWidgets(patch) == false)
        }
    }

    @Test("Custom reference values replace the stored map as a whole and are sent with PATCH /api/preferences")
    func preferencesNutrientReferencesSync() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.preferencesRepository
        var stored = Preferences.defaults
        stored.customNutrientReferences = ["iron": 18, "zinc": 11]
        harness.context.insert(LocalPreferences(preferences: stored))
        try harness.context.save()
        harness.stub("PATCH", "/api/preferences", json: """
        {"preferences": {
            "showChartWidget": true, "showFavoritesWidget": true, "showSupplementsWidget": true,
            "showWeightWidget": true, "showMealBreakdownWidget": true, "showTopFoodsWidget": true,
            "showSleepWidget": true, "widgetOrder": [], "startPage": "dashboard", "favoriteTapAction": "instant",
            "favoriteMealAssignmentMode": "time_based", "visibleNutrients": [], "nutrientReferenceSet": "custom"
        }}
        """)

        var update = PreferencesUpdate()
        update.nutrientReferenceSet = NutrientReferenceSet.custom.rawValue
        update.customNutrientReferences = .some(["sodium": 1500])
        let merged = try await repo.update(update)
        #expect(merged.nutrientReferenceSet == "custom")
        #expect(merged.customNutrientReferences == ["sodium": 1500])
        #expect(repo.preferences()?.customNutrientReferences == ["sodium": 1500])

        var clear = PreferencesUpdate()
        clear.customNutrientReferences = .some(nil)
        let cleared = try await repo.update(clear)
        #expect(cleared.customNutrientReferences == nil)
        #expect(cleared.nutrientReferenceSet == "custom")

        await harness.syncManager.drainPendingQueue()
        let bodies = harness.recordedBodies("PATCH", "/api/preferences")
        #expect(bodies.count == 2)
        let firstBody = try #require(bodies.first)
        let first = try #require(JSONSerialization.jsonObject(with: firstBody) as? [String: Any])
        #expect(first["nutrientReferenceSet"] as? String == "custom")
        #expect(first["customNutrientReferences"] as? [String: Double] == ["sodium": 1500])
        let secondBody = try #require(bodies.last)
        let second = try #require(JSONSerialization.jsonObject(with: secondBody) as? [String: Any])
        #expect(second["customNutrientReferences"] is NSNull)
        #expect(second.count == 1)
    }

    @Test("A refresh replays queued preference edits over the server's copy instead of skipping it")
    func preferencesRefreshReplaysPendingEdits() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.preferencesRepository
        harness.stub("GET", "/api/preferences", json: """
        {"preferences": {
            "showChartWidget": true, "showFavoritesWidget": true, "showSupplementsWidget": true,
            "showWeightWidget": true, "showMealBreakdownWidget": true, "showTopFoodsWidget": true,
            "showSleepWidget": true, "widgetOrder": [], "startPage": "insights", "favoriteTapAction": "instant",
            "favoriteMealAssignmentMode": "time_based", "visibleNutrients": [], "nutrientReferenceSet": "us",
            "customNutrientReferences": {"iron": 15, "vitaminD": 20}, "biologicalSex": "female"
        }}
        """)

        var choose = PreferencesUpdate()
        choose.nutrientReferenceSet = NutrientReferenceSet.custom.rawValue
        _ = try await repo.update(choose)
        try await repo.refresh()

        let refreshed = try #require(repo.preferences())
        #expect(refreshed.nutrientReferenceSet == "custom")
        #expect(refreshed.customNutrientReferences == ["iron": 15, "vitaminD": 20])
        #expect(refreshed.startPage == "insights")
        #expect(refreshed.biologicalSex == "female")

        var clear = PreferencesUpdate()
        clear.customNutrientReferences = .some(nil)
        _ = try await repo.update(clear)
        try await repo.refresh()

        let cleared = try #require(repo.preferences())
        #expect(cleared.customNutrientReferences == nil)
        #expect(cleared.nutrientReferenceSet == "custom")
        #expect(harness.syncManager.pendingPreferenceUpdates().count == 2)
    }

    @Test("Reference values work on the device in Local mode")
    func preferencesNutrientReferencesLocalMode() async throws {
        let harness = try RepositoryHarness(mode: .local)
        let repo = harness.preferencesRepository

        var update = PreferencesUpdate()
        update.nutrientReferenceSet = NutrientReferenceSet.ch.rawValue
        update.customNutrientReferences = .some(["vitaminD": 20])
        _ = try await repo.update(update)

        #expect(repo.preferences()?.nutrientReferenceSet == "ch")
        #expect(repo.preferences()?.customNutrientReferences == ["vitaminD": 20])
        #expect(harness.syncManager.queuedRows().isEmpty)
        #expect(harness.recordedRequests.isEmpty)
    }

    @Test("Only a patch of the reference values leaves the widgets alone")
    func preferencesNutrientReferencesSkipWidgets() {
        #expect(PreferencesRepository.affectsWidgets(["nutrientReferenceSet": "ch"]) == false)
        #expect(PreferencesRepository.affectsWidgets(["customNutrientReferences": NSNull()]) == false)
        #expect(PreferencesRepository.affectsWidgets(["nutrientReferenceSet": "custom", "customNutrientReferences": [
            "sodium": 1500,
        ]]) == false)
        #expect(PreferencesRepository.affectsWidgets(["nutrientReferenceSet": "ch", "biologicalSex": "female"]))
    }

    @Test("Refresh keeps the Claude capability from GET, persists it and clears it when omitted")
    func preferencesRefreshStoresClaudeCapability() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.preferencesRepository
        #expect(repo.claudeCapability == nil)

        let withClaude = PreferencesResponse(
            preferences: .defaults, claude: ClaudeCapability(available: true, remainingBudgetUsd: 8.31)
        )
        let withClaudeJSON = String(decoding: try JSONEncoder().encode(withClaude), as: UTF8.self)
        harness.stub("GET", "/api/preferences", json: withClaudeJSON)
        try await repo.refresh()
        #expect(repo.claudeCapability == ClaudeCapability(available: true, remainingBudgetUsd: 8.31))

        let reloaded = PreferencesRepository.decodeCapability(
            harness.defaults.data(forKey: PreferencesRepository.claudeCapabilityKey)
        )
        #expect(reloaded == ClaudeCapability(available: true, remainingBudgetUsd: 8.31))
        #expect(harness.preferencesRepository.claudeCapability == reloaded)

        let without = PreferencesResponse(preferences: .defaults, claude: nil)
        let withoutJSON = String(decoding: try JSONEncoder().encode(without), as: UTF8.self)
        harness.stub("GET", "/api/preferences", json: withoutJSON)
        try await repo.refresh()
        #expect(repo.claudeCapability == nil)
        #expect(harness.defaults.data(forKey: PreferencesRepository.claudeCapabilityKey) == nil)
    }

    // MARK: The note that the assistant was enabled

    private static let noChatAccess = ClaudeCapability(
        available: false, chat: ChatCapability(available: false, blockedReason: "no_access")
    )
    private static let chatAccess = ClaudeCapability(available: true, chat: ChatCapability(available: true))

    private func refresh(
        _ repo: PreferencesRepository, in harness: RepositoryHarness, seeing capability: ClaudeCapability?
    ) async throws {
        let response = PreferencesResponse(preferences: .defaults, claude: capability)
        harness.stub("GET", "/api/preferences", json: try Self.json(response))
        try await repo.refresh()
    }

    @Test("The note shows once the account has access it did not have before, until it is settled")
    func aiUnlockedAfterNoAccess() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.preferencesRepository
        try await refresh(repo, in: harness, seeing: Self.noChatAccess)
        #expect(!repo.aiUnlocked)

        // Relaunched: the device still knows, and a server that says nothing changes nothing.
        let relaunched = harness.preferencesRepository
        try await refresh(relaunched, in: harness, seeing: nil)
        #expect(!relaunched.aiUnlocked)
        try await refresh(relaunched, in: harness, seeing: Self.chatAccess)
        #expect(relaunched.aiUnlocked)
        #expect(harness.preferencesRepository.aiUnlocked)

        relaunched.settleAiUnlock()

        #expect(!relaunched.aiUnlocked)
        try await refresh(relaunched, in: harness, seeing: Self.chatAccess)
        #expect(!relaunched.aiUnlocked)
        #expect(!harness.preferencesRepository.aiUnlocked)
    }

    @Test("An account that always had access is told nothing")
    func aiUnlockedOnlyAfterNoAccess() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.preferencesRepository
        try await refresh(repo, in: harness, seeing: Self.chatAccess)
        #expect(!repo.aiUnlocked)
    }

    @Test("The capability an older build stored counts, also after a relaunch")
    func aiUnlockedFromStoredCapability() async throws {
        let harness = try RepositoryHarness()
        harness.defaults.set(
            PreferencesRepository.encodeCapability(Self.noChatAccess),
            forKey: PreferencesRepository.claudeCapabilityKey
        )
        try await refresh(harness.preferencesRepository, in: harness, seeing: Self.chatAccess)
        #expect(harness.preferencesRepository.aiUnlocked)
    }

    @Test("The next account starts without the previous one's note")
    func aiUnlockForgottenOnSignOut() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.preferencesRepository
        try await refresh(repo, in: harness, seeing: Self.noChatAccess)

        repo.clearClaudeCapability()

        try await refresh(repo, in: harness, seeing: Self.chatAccess)
        #expect(!repo.aiUnlocked)
    }

    // MARK: AI task proposals

    private static func proposalTask(status: String = "pending", proposed: Bool = true) -> AiTask {
        let item = AiTaskProposalItem(
            id: "i1", name: "Egg", quantityDescription: nil, foodId: nil, recipeId: nil,
            servings: 1, calories: 78, protein: 6, carbs: 0.6, fat: 5, fiber: 0
        )
        let second = AiTaskProposalItem(
            id: "i2", name: "Toast", quantityDescription: nil, foodId: nil, recipeId: nil,
            servings: 1, calories: 80, protein: 3, carbs: 15, fat: 1, fiber: 1
        )
        let processing = proposed
            ? AiTaskClaudeProcessing(state: "proposed", proposal: AiTaskProposal(summary: nil, items: [item, second]))
            : nil
        return AiTask(
            id: "t1", userId: "u1", status: status, description: "eggs", photoUrl: nil, photoUrls: [],
            date: "2026-10-12", mealType: nil, eatenAt: nil, source: nil, resultSummary: nil,
            createdEntryIds: nil, completedAt: nil, dismissedAt: nil, acknowledgedAt: nil, processedBy: nil,
            createdAt: nil, updatedAt: nil, claudeProcessing: processing
        )
    }

    private static func json(_ value: some Encodable) throws -> String {
        String(decoding: try JSONEncoder().encode(value), as: UTF8.self)
    }

    private func storeWithProposal(_ harness: RepositoryHarness) async throws -> AiTaskStore {
        let store = harness.aiTaskStore
        let listed = AiTasksResponse(tasks: [Self.proposalTask()], total: 1)
        harness.stub("GET", "/api/ai-tasks", json: try Self.json(listed))
        try await store.refresh()
        #expect(store.tasks.first?.openProposal != nil)
        return store
    }

    @Test("Accepting a proposal posts only the selected ids and replaces the task")
    func acceptProposalSuccess() async throws {
        let harness = try RepositoryHarness()
        let store = try await storeWithProposal(harness)
        var completed = Self.proposalTask(status: "completed", proposed: false)
        completed.processedByKind = "claude"
        harness.stub(
            "POST", "/api/ai-tasks/t1/proposal/accept", json: try Self.json(AiTaskResponse(task: completed))
        )

        let result = await store.acceptProposal(id: "t1", itemIds: ["i2"])

        #expect(result == .done)
        #expect(store.tasks.first?.status == "completed")
        #expect(store.tasks.first?.isProcessedByClaude == true)
        let bodies = harness.recordedBodies("POST", "/api/ai-tasks/t1/proposal/accept")
        #expect(bodies.count == 1)
        let sent = try JSONDecoder().decode(AiTaskProposalAccept.self, from: try #require(bodies.first))
        #expect(sent.itemIds == ["i2"])
    }

    @Test("A 409, 404 or 400 on accept refreshes the list and reports a conflict")
    func acceptProposalGone() async throws {
        for status in [409, 404, 400] {
            let harness = try RepositoryHarness()
            let store = try await storeWithProposal(harness)
            let reopened = AiTasksResponse(tasks: [Self.proposalTask(status: "dismissed", proposed: false)], total: 1)
            harness.stub("GET", "/api/ai-tasks", json: try Self.json(reopened))
            harness.stub("POST", "/api/ai-tasks/t1/proposal/accept", status: status, json: #"{"error": "gone"}"#)

            let result = await store.acceptProposal(id: "t1", itemIds: ["i1"])

            #expect(result == .conflict)
            #expect(store.tasks.first?.status == "dismissed")
            #expect(harness.recordedRequests.filter { $0 == "GET /api/ai-tasks" }.count == 2)
        }
    }

    @Test("An accept the server does not answer waits, shows as done and goes out again under its key", arguments: [
        true, false
    ])
    func acceptProposalWaits(isOffline: Bool) async throws {
        let harness = try RepositoryHarness()
        let outbox = harness.makeOutbox()
        let store = harness.makeAiTaskStore(outbox: outbox)
        let path = "/api/ai-tasks/t1/proposal/accept"
        let listed = AiTasksResponse(tasks: [Self.proposalTask()], total: 1)
        harness.stub("GET", "/api/ai-tasks", json: try Self.json(listed))
        try await store.refresh()
        if isOffline {
            harness.stubError("POST", path, code: .notConnectedToInternet)
        } else {
            harness.stub("POST", path, status: 500, json: #"{"error": "boom"}"#)
        }

        #expect(await store.acceptProposal(id: "t1", itemIds: ["i1"]) == .waiting)
        #expect(store.hasWaitingChange("t1"))
        #expect(store.tasks.first?.status == "completed")
        #expect(store.tasks.first?.openProposal == nil)

        // A list read before the accept is through does not undo it on screen.
        try await store.refresh()
        #expect(store.tasks.first?.status == "completed")

        let completed = Self.proposalTask(status: "completed", proposed: false)
        harness.stub("POST", path, json: try Self.json(AiTaskResponse(task: completed)))
        outbox.retryNow()
        await harness.waitUntil { !store.hasWaitingChange("t1") }

        #expect(!store.hasWaitingChange("t1"))
        #expect(store.tasks.first?.status == "completed")
        let keys = harness.recordedHeaders("POST", path).compactMap { $0["Idempotency-Key"] }
        #expect(keys.count == 2)
        #expect(Set(keys).count == 1)
    }

    @Test("Clearing the Claude capability drops it from memory and from storage")
    func clearClaudeCapability() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.preferencesRepository
        let response = PreferencesResponse(preferences: .defaults, claude: ClaudeCapability(available: true))
        harness.stub("GET", "/api/preferences", json: try Self.json(response))
        try await repo.refresh()
        #expect(repo.claudeCapability != nil)

        repo.clearClaudeCapability()

        #expect(repo.claudeCapability == nil)
        #expect(harness.defaults.data(forKey: PreferencesRepository.claudeCapabilityKey) == nil)
    }

    // MARK: Local mode

    @Test("Local recent foods come from the saved entries, read off the main actor")
    func localRecentFoodsReadSavedEntries() async throws {
        let harness = try RepositoryHarness(mode: .local)
        try harness.context.insert(LocalFood(food: harness.food(id: "f1", name: "Oats")))
        try harness.context.insert(LocalFood(food: harness.food(id: "f2", name: "Rice")))
        let older = try harness.entry(id: "e1", date: "2026-06-09", foodId: "f1", eatenAt: "2026-06-09T07:00:00.000Z")
        let newer = try harness.entry(id: "e2", date: "2026-06-10", foodId: "f2", eatenAt: "2026-06-10T07:00:00.000Z")
        harness.context.insert(LocalEntry(entry: older, date: "2026-06-09"))
        harness.context.insert(LocalEntry(entry: newer, date: "2026-06-10"))
        try harness.context.save()

        let recents = await harness.foodRepository.localRecentFoods()

        #expect(recents.map(\.id) == ["f2", "f1"])
    }

    @Test("Local mode repositories never hit the network and never enqueue")
    func localModeNeverHitsNetwork() async throws {
        let harness = try RepositoryHarness(mode: .local)
        let entryRepo = harness.entryRepository
        let foodRepo = harness.foodRepository
        let recipeRepo = harness.recipeRepository
        let weightRepo = harness.weightRepository
        let supplementRepo = harness.supplementRepository
        let goalsRepo = harness.goalsRepository
        let preferencesRepo = harness.preferencesRepository

        // Refreshes are no-ops.
        try await entryRepo.refresh(date: "2026-06-01")
        try await entryRepo.refreshDayProperties(date: "2026-06-01")
        try await entryRepo.refreshDayProperties(from: "2026-06-01", to: "2026-06-07")
        try await foodRepo.refreshFavorites()
        try await foodRepo.refreshFood(id: "f1")
        _ = await foodRepo.refreshRecentFoods()
        try await recipeRepo.refresh()
        try await weightRepo.refresh()
        try await supplementRepo.refresh()
        _ = try await supplementRepo.refreshChecklist(date: "2026-06-01")
        _ = await supplementRepo.history(startDate: "2026-06-01", endDate: "2026-06-07")
        try await goalsRepo.refresh()
        try await preferencesRepo.refresh()

        // Reads stay local.
        _ = await foodRepo.searchFoods(query: "rice")
        _ = try await foodRepo.findByBarcode("123")

        // Writes are purely local — temp ids are permanent until migration.
        let food = try await foodRepo.createFood(FoodCreate(
            name: "Local Rice", servingSize: 100, servingUnit: .g,
            calories: 130, protein: 2.7, carbs: 28, fat: 0.3, fiber: 0.4
        ))
        _ = try await entryRepo.createEntry(
            EntryCreate(foodId: food.id, mealType: "lunch", servings: 1, date: "2026-06-01"),
            food: food
        )
        _ = try await weightRepo.createEntry(WeightCreate(weightKg: 74, entryDate: "2026-06-01"))
        let supplement = try await supplementRepo.createSupplement(
            SupplementCreate(name: "Vitamin D", scheduleType: .daily, ingredients: [])
        )
        try await supplementRepo.logSupplement(id: supplement.id, date: "2026-06-01")
        _ = try await goalsRepo.setGoals(.defaults)
        try await entryRepo.setFastingDay(date: "2026-06-01", isFastingDay: true)
        try await foodRepo.deleteFood(id: food.id)

        // Even an explicit drain uploads nothing in Local mode.
        let drained = await harness.syncManager.drainPendingQueue()

        #expect(drained == 0)
        #expect(harness.syncManager.queuedRows().isEmpty)
        #expect(harness.recordedRequests.isEmpty)
        #expect(LocalStore.isTempId(food.id))
        #expect(weightRepo.entries().count == 1)
        #expect(entryRepo.entries(date: "2026-06-01").count == 1)
    }
}
