@testable import Bissbilanz
import Foundation
import SwiftData
import Testing

/// The user's own foods in a food search: signed in and online the server's
/// answer is the list, with the device's rows still waiting to upload below it;
/// offline, in Local mode and when the server fails, the store's rows. Also the
/// store search's order and how a cancelled scan stops.
@Suite("Own food search")
@MainActor
struct OwnFoodSearchTests {
    private static func food(
        _ id: String,
        _ name: String? = nil,
        calories: Double = 100,
        labels: [String] = []
    ) throws -> Food {
        var dict: [String: Any] = ["id": id, "userId": "u1", "servingSize": 100, "servingUnit": "g"]
        dict["name"] = name ?? "Food \(id)"
        dict["calories"] = calories
        dict["protein"] = 10
        dict["carbs"] = 20
        dict["fat"] = 5
        dict["fiber"] = 3
        dict["isFavorite"] = false
        dict["labels"] = labels
        return try JSONPatch.decode(Food.self, from: dict)
    }

    private static let edit = FoodCreate(
        name: "Apple, peeled", servingSize: 100, servingUnit: .g,
        calories: 48, protein: 0.3, carbs: 11, fat: 0.1, fiber: 1.5
    )

    // MARK: - Rules

    @Test("The server's rows in its order, once; a change waiting to upload shows the device's copy in its place")
    func listedInServerOrder() throws {
        let edited = try Self.food("A", "Apple, peeled", calories: 48)
        let server = try [
            Self.food("x", "Apple cake"),
            Self.food("a", "Apple"),
            Self.food("d", "Apple tart"),
            Self.food("X", "Apple cake"),
        ]

        let listed = FoodSearchMerge.listed(server, backlog: FoodUploadBacklog(["a", "D"]), stored: [edited])
        let plain = FoodSearchMerge.listed(server, backlog: FoodUploadBacklog())

        #expect(listed.map(\.name) == ["Apple cake", "Apple, peeled"])
        #expect(listed[1].calories == 48)
        #expect(plain.map(\.id) == ["x", "a", "d"])
    }

    @Test("Only the store's rows waiting to upload are added, as the device holds them now, unless listed")
    func waitingRows() throws {
        let tempId = LocalStore.makeTempId()
        let uploaded = LocalStore.makeTempId()
        let device = try [
            Self.food("gone", "Apple tart"),
            Self.food(tempId, "Apple crumble"),
            Self.food("QUEUED", "Apple sauce"),
            Self.food("listed", "Apple"),
            Self.food(uploaded, "Apple chips"),
            Self.food("deleted", "Apple pie"),
        ]
        let listed = try [Self.food("LISTED", "Apple"), Self.food("s1", "Apple juice")]
        let renamed = try Self.food("s2", "Apple chips")

        let added = FoodSearchMerge.waiting(
            device,
            listed: listed,
            backlog: FoodUploadBacklog(["queued", "listed", "deleted"])
        ) { row in
            if row.id == uploaded { return renamed }
            return row.id == "deleted" ? nil : row
        }

        #expect(added.map(\.id) == [tempId, "QUEUED", "s2"])
    }

    @Test("Waiting to upload: a temporary id or a listed id, compared without case")
    func backlogPredicate() {
        let backlog = FoodUploadBacklog(["AbC"])

        #expect(backlog.awaitsUpload(LocalStore.makeTempId()))
        #expect(backlog.awaitsUpload("abc"))
        #expect(backlog.awaitsUpload("ABC"))
        #expect(!backlog.awaitsUpload("abd"))
        #expect(!FoodUploadBacklog().awaitsUpload("abc"))
    }

    // MARK: - Repository

    @Test("Waiting to upload: queued before or after the request, a temporary id, the bulk upload")
    func repositoryLists() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.foodRepository
        let tempId = LocalStore.makeTempId()
        for food in try [
            Self.food("edited", "Apple, peeled", calories: 48),
            Self.food("kept", "Apple"),
            Self.food("gone", "Apple tart"),
            Self.food(tempId, "Apple crumble"),
            Self.food("bulk-1", "Apple chips"),
            Self.food("deleted", "Apple strudel"),
        ] {
            harness.context.insert(LocalFood(food: food))
        }
        harness.context.insert(BulkUploadJob(userId: "u1", foodId: "bulk-1"))
        try harness.context.save()
        harness.syncManager.enqueue(.updateFood(id: "edited", body: Self.edit))
        try await repo.deleteFood(id: "deleted")
        let device = ["edited", "gone", tempId, "bulk-1", "kept"].compactMap { repo.food(id: $0) }
        let server = try [
            Self.food("deleted", "Apple strudel"),
            Self.food("kept", "Apple", calories: 52),
            Self.food("edited", "Apple"),
            Self.food("new", "Apple sauce"),
        ]

        let listed = repo.listedServerFoods(server, queuedBefore: [])
        let added = repo.waitingStoreFoods(device, listed: listed, queuedBefore: [])
        let drained = repo.listedServerFoods(server, queuedBefore: ["KEPT"])

        #expect(listed.map(\.id) == ["kept", "edited", "new"])
        #expect(listed[0].calories == 52)
        #expect(listed[1].name == "Apple, peeled")
        #expect(added.map(\.id) == [tempId, "bulk-1"])
        #expect(drained[0].calories == 100)
    }

    @Test("A row whose create uploads while the server is asked stays, under its server id, once")
    func createUploadedMidFlight() throws {
        let harness = try RepositoryHarness()
        let repo = harness.foodRepository
        let tempId = LocalStore.makeTempId()
        try harness.context.insert(LocalFood(food: Self.food(tempId, "Apple crumble")))
        try harness.context.save()
        let scanned = try #require(repo.food(id: tempId))
        let uploaded = try Self.food("srv-crumble", "Apple crumble")
        LocalRemap.replaceFood(id: tempId, with: uploaded, in: harness.context)
        let answer = try [Self.food("kept", "Apple")]

        let listed = repo.listedServerFoods(answer, queuedBefore: [])
        let added = repo.waitingStoreFoods([scanned], listed: listed, queuedBefore: [])
        let alreadyListed = repo.waitingStoreFoods([scanned], listed: [uploaded], queuedBefore: [])

        #expect(added.map(\.id) == ["srv-crumble"])
        #expect(alreadyListed.isEmpty)
    }

    // MARK: - One search

    @Test("Online, the server's answer is listed without waiting for the store; waiting rows follow when the scan ends")
    func answerNotHeldByScan() async throws {
        let search = OwnFoodSearch()
        let shown = ShownRows()
        let scan = OwnSearchGate()
        let tempId = LocalStore.makeTempId()
        let rows = try [Self.food("a", "Apple"), Self.food(tempId, "Apple crumble")]
        let answer = try [Self.food("b", "Apple pie"), Self.food("a", "Apple")]
        let running = Task {
            await Self.run(search, shown, server: { answer }, device: {
                await scan.wait()
                return rows
            })
        }
        try await Self.until { !shown.lists.isEmpty && scan.isWaiting }

        #expect(scan.isWaiting)
        #expect(shown.lists == [["b", "a"]])
        #expect(shown.appends.isEmpty)

        scan.open()
        await running.value

        #expect(shown.lists == [["b", "a"]])
        #expect(shown.appends == [[tempId]])
    }

    @Test("Online, nothing is listed before the server answers; then its rows with the waiting ones below")
    func nothingBeforeAnswer() async throws {
        let search = OwnFoodSearch()
        let shown = ShownRows()
        let gate = OwnSearchGate()
        let scanned = Flag()
        let tempId = LocalStore.makeTempId()
        let rows = try [Self.food("a", "Apple"), Self.food(tempId, "Apple crumble")]
        let answer = try [Self.food("b", "Apple pie"), Self.food("a", "Apple")]
        let running = Task {
            await Self.run(search, shown, server: {
                await gate.wait()
                return answer
            }, device: {
                await scanned.set()
                return rows
            })
        }
        try await Self.until { gate.isWaiting && scanned.isSet }
        try await Task.sleep(for: .milliseconds(50))

        #expect(shown.lists.isEmpty)

        gate.open()
        await running.value

        #expect(shown.lists.count == 1)
        #expect(shown.rows == ["b", "a", tempId])
    }

    @Test("Offline, in Local mode and when the server fails, the store's rows are the list")
    func storeRowsWithoutServer() async throws {
        let rows = try [Self.food("a", "Apple"), Self.food("gone", "Apple tart")]
        let offline = ShownRows()
        let failed = ShownRows()

        await Self.run(OwnFoodSearch(), offline, server: nil, device: { rows })
        await Self.run(OwnFoodSearch(), failed, server: { nil }, device: { rows })

        #expect(offline.lists == [["a", "gone"]])
        #expect(failed.lists == [["a", "gone"]])
        #expect(offline.appends.isEmpty)
        #expect(failed.appends.isEmpty)
    }

    @Test("A late answer of an earlier search shows nothing; the latest search's list stays")
    func lateAnswerDropped() async throws {
        let search = OwnFoodSearch()
        let shown = ShownRows()
        let gate = OwnSearchGate()
        let late = try [Self.food("late", "Apple pie")]
        let pears = try [Self.food("p", "Pear")]
        let first = Task {
            await Self.run(search, shown, server: {
                await gate.wait()
                return late
            }, device: { late })
        }
        try await Self.until { gate.isWaiting }

        await Self.run(search, shown, server: { pears }, device: { [] })
        gate.open()
        await first.value

        #expect(shown.lists == [["p"]])
        #expect(shown.appends.isEmpty)
    }

    @Test("A search whose query left the field, or that more typing cancelled, shows nothing")
    func supersededSearchShowsNothing() async throws {
        let shown = ShownRows()
        let apples = try [Self.food("a", "Apple")]
        let answered = QueryField()
        let failed = QueryField()
        let offline = QueryField()

        await Self.run(OwnFoodSearch(), shown, server: {
            await answered.type("apple pie")
            return apples
        }, device: { apples }, isCurrent: { answered.query == "apple" })
        await Self.run(OwnFoodSearch(), shown, server: {
            await failed.type("apple pie")
            return nil
        }, device: { apples }, isCurrent: { failed.query == "apple" })
        await Self.run(OwnFoodSearch(), shown, server: nil, device: {
            await offline.type("apple pie")
            return apples
        }, isCurrent: { offline.query == "apple" })
        let cancelled = Task {
            await Self.run(OwnFoodSearch(), shown, server: { apples }, device: { apples })
        }
        cancelled.cancel()
        await cancelled.value

        #expect(shown.lists.isEmpty)
        #expect(shown.appends.isEmpty)
    }

    @Test("The list is set once per search, so the Swiss group is asked once, on the count listed")
    func swissAskedOnce() async throws {
        let search = OwnFoodSearch()
        let shown = ShownRows()
        let scan = OwnSearchGate()
        let answer = try [Self.food("s1", "Apple"), Self.food("s2", "Apple pie"), Self.food("s3", "Apple tart")]
        let rows = try [
            Self.food(LocalStore.makeTempId(), "Apple crumble"),
            Self.food(LocalStore.makeTempId(), "Apple chips"),
        ]
        let running = Task {
            await Self.run(search, shown, server: { answer }, device: {
                await scan.wait()
                return rows
            })
        }
        try await Self.until { !shown.lists.isEmpty && scan.isWaiting }
        scan.open()
        await running.value

        #expect(shown.lists.count == 1)
        #expect(shown.rows.count == 5)
        #expect(Self.asksSwiss(logMode: false, own: shown.lists[0].count))
        #expect(!Self.asksSwiss(logMode: false, own: shown.rows.count))
        #expect(Self.asksSwiss(logMode: true, own: shown.rows.count))
    }

    @Test("The Foods tab lists the Swiss group below five own foods, Log food always")
    func swissGroupListed() {
        #expect(SwissFoodSource.listsGroup(isLogMode: false, ownListed: 4))
        #expect(!SwissFoodSource.listsGroup(isLogMode: false, ownListed: 5))
        #expect(SwissFoodSource.listsGroup(isLogMode: true, ownListed: 40))
    }

    // MARK: - Store search

    @Test("Names starting with the query come first, each part alphabetical, whatever the case")
    func storeSearchPrefixTier() throws {
        let harness = try RepositoryHarness()
        for (id, name) in [("1", "Rührei"), ("2", "Eier"), ("3", "Brei"), ("4", "Ei"), ("5", "Bein"), ("6", "Apfel")] {
            try harness.context.insert(LocalFood(food: Self.food(id, name)))
        }
        try harness.context.save()
        let repo = harness.foodRepository

        #expect(repo.searchLocal("ei").map(\.name) == ["Ei", "Eier", "Bein", "Brei", "Rührei"])
        #expect(repo.searchLocal("EI").map(\.name) == ["Ei", "Eier", "Bein", "Brei", "Rührei"])
    }

    @Test("A name starts with the query ignoring case and accents")
    func startsWithQuery() {
        #expect(LocalFoodSearch.startsWith("Ei", query: "ei"))
        #expect(LocalFoodSearch.startsWith("Éclair", query: "ecl"))
        #expect(LocalFoodSearch.startsWith("apfel", query: "Äpf"))
        #expect(!LocalFoodSearch.startsWith("Rührei", query: "ei"))
        #expect(!LocalFoodSearch.startsWith("Ei", query: "eier"))
    }

    @Test("A scan cancelled while it runs stops at its next step and returns nothing; so does one cancelled before")
    func cancelledStoreSearch() async throws {
        let harness = try RepositoryHarness()
        try harness.context.insert(LocalFood(food: Self.food("1", "Vollkornbrot", labels: ["bread"])))
        try harness.context.insert(LocalFood(food: Self.food("2", "Toastbrot")))
        try harness.context.save()
        let repo = harness.foodRepository
        var checks = 0

        let stopped = LocalFoodSearch.search("bread", limit: 50, in: harness.context) {
            checks += 1
            return checks > 2
        }
        let whole = LocalFoodSearch.search("bread", limit: 50, in: harness.context) { false }
        let onMain = Task { repo.searchLocal("bread") }
        onMain.cancel()
        let inBackground = Task { await repo.searchStore("bread") }
        inBackground.cancel()

        #expect(stopped.isEmpty)
        #expect(checks == 3)
        #expect(whole.map(\.id) == ["1"])
        #expect(await onMain.value.isEmpty)
        #expect(await inBackground.value.isEmpty)
        #expect(await repo.searchStore("bread").map(\.id) == ["1"])
    }

    // MARK: - Helpers

    /// One search; the store's rows with a temporary id are the ones waiting
    /// to upload.
    private static func run(
        _ search: OwnFoodSearch,
        _ shown: ShownRows,
        server: (@Sendable () async -> [Food]?)?,
        device: @escaping @Sendable () async -> [Food],
        isCurrent: @MainActor () -> Bool = { true }
    ) async {
        await search.run(
            server: server,
            device: device,
            isCurrent: isCurrent,
            listed: { $0 },
            waiting: { found, listed in
                FoodSearchMerge.waiting(found, listed: listed, backlog: FoodUploadBacklog()) { $0 }
            },
            list: { shown.lists.append($0.map(\.id)) },
            append: { shown.appends.append($0.map(\.id)) }
        )
    }

    /// The view asks the Swiss database on the All tab, online and signed in,
    /// with the count of own foods its list shows.
    private static func asksSwiss(logMode: Bool, own: Int) -> Bool {
        SwissFoodSource.shouldSearch(
            query: "apple",
            isLocalMode: false,
            isOnline: true,
            isLogMode: logMode,
            showsGroup: true,
            ownMatches: own
        )
    }

    /// Lets the searches run until `done` holds, for about ten seconds at most.
    private static func until(_ done: @MainActor () -> Bool) async throws {
        var waited = 0
        while !done(), waited < 1000 {
            waited += 1
            try await Task.sleep(for: .milliseconds(10))
        }
    }
}

/// What a search listed and then added, in order.
@MainActor
private final class ShownRows {
    var lists: [[String]] = []
    var appends: [[String]] = []

    /// The list at the end: the last one set, then the rows added to it.
    var rows: [String] {
        (lists.last ?? []) + appends.flatMap { $0 }
    }
}

/// The search field's text, typed into while a search runs.
@MainActor
private final class QueryField {
    private(set) var query = "apple"

    func type(_ text: String) {
        query = text
    }
}

/// Set once something has happened.
@MainActor
private final class Flag {
    private(set) var isSet = false

    func set() {
        isSet = true
    }
}

/// Holds a server answer or a store scan until the test lets it through.
@MainActor
private final class OwnSearchGate {
    private var waiting: CheckedContinuation<Void, Never>?
    private var isOpen = false
    private(set) var isWaiting = false

    func wait() async {
        guard !isOpen else { return }
        await withCheckedContinuation { continuation in
            waiting = continuation
            isWaiting = true
        }
    }

    func open() {
        isOpen = true
        waiting?.resume()
        waiting = nil
    }
}
