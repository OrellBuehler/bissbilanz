@testable import Bissbilanz
import Foundation
import SwiftData
import Testing

/// The user's own foods in a food search: the store's rows at once, then the
/// server's answer in its order, keeping only the device's rows that still wait
/// to upload; the store search's order and how a superseded search stops.
@Suite("Own food search")
@MainActor
struct OwnFoodSearchTests {
    private static func food(_ id: String, _ name: String? = nil, calories: Double = 100) throws -> Food {
        var dict: [String: Any] = ["id": id, "userId": "u1", "servingSize": 100, "servingUnit": "g"]
        dict["name"] = name ?? "Food \(id)"
        dict["calories"] = calories
        dict["protein"] = 10
        dict["carbs"] = 20
        dict["fat"] = 5
        dict["fiber"] = 3
        dict["isFavorite"] = false
        return try JSONPatch.decode(Food.self, from: dict)
    }

    private static let edit = FoodCreate(
        name: "Apple, peeled", servingSize: 100, servingUnit: .g,
        calories: 48, protein: 0.3, carbs: 11, fat: 0.1, fiber: 1.5
    )

    // MARK: - Merge

    @Test("The server's rows in its order replace the store's")
    func serverOrderWins() throws {
        let apple = try Self.food("a", "Apple")
        let juice = try Self.food("b", "Apple juice")
        let serverJuice = try Self.food("b", "Apple juice", calories: 46)
        let pie = try Self.food("c", "Apple pie")

        let merged = FoodSearchMerge.own(
            device: [juice, apple],
            server: [apple, serverJuice, pie],
            backlog: FoodUploadBacklog()
        )

        #expect(merged.map(\.id) == ["a", "b", "c"])
        #expect(merged[1].calories == 46)
    }

    @Test("A store row the server no longer has is dropped")
    func staleRowDropped() throws {
        let apple = try Self.food("a", "Apple")
        let merged = try FoodSearchMerge.own(
            device: [apple, Self.food("gone", "Apple tart")],
            server: [apple],
            backlog: FoodUploadBacklog()
        )

        #expect(merged.map(\.id) == ["a"])
    }

    @Test("Rows waiting to upload stay, below the server's, whatever the case of their id")
    func waitingRowsKept() throws {
        let tempId = LocalStore.makeTempId()
        let device = try [
            Self.food("gone"),
            Self.food(tempId),
            Self.food("queued"),
            Self.food("BULK-1"),
        ]

        let merged = try FoodSearchMerge.own(
            device: device,
            server: [Self.food("s1"), Self.food("s2")],
            backlog: FoodUploadBacklog(["QUEUED", "bulk-1"])
        )

        #expect(merged.map(\.id) == ["s1", "s2", tempId, "queued", "BULK-1"])
    }

    @Test("A change still waiting to upload wins for its row, which keeps the server's place")
    func pendingEditWins() throws {
        let edited = try Self.food("a", "Apple, peeled", calories: 48)
        let server = try [Self.food("x", "Apple cake"), Self.food("a", "Apple")]
        let backlog = FoodUploadBacklog(["a"])

        let fromRows = FoodSearchMerge.own(device: [edited], server: server, backlog: backlog)
        let fromStore = FoodSearchMerge.own(device: [], server: server, backlog: backlog, stored: [edited])
        let deleted = FoodSearchMerge.own(device: [], server: server, backlog: backlog)

        #expect(fromRows.map(\.id) == ["x", "a"])
        #expect(fromRows[1].name == "Apple, peeled")
        #expect(fromRows[1].calories == 48)
        #expect(fromStore.map(\.name) == ["Apple cake", "Apple, peeled"])
        #expect(deleted.map(\.id) == ["x"])
    }

    @Test("Without the server's answer the store's rows stand")
    func serverFailureKeepsDeviceRows() throws {
        let device = try [Self.food("b", "Apple juice"), Self.food("gone", "Apple tart")]

        let merged = FoodSearchMerge.own(device: device, server: nil, backlog: FoodUploadBacklog())

        #expect(merged == device)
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

    @Test("The merge reads what waits to upload from the queue, the temporary ids and the bulk upload")
    func repositoryMerge() async throws {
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

        let merged = repo.ownSearchResults(device: device, server: server)

        #expect(merged.map(\.id) == ["kept", "edited", "new", tempId, "bulk-1"])
        #expect(merged[0].calories == 52)
        #expect(merged[1].name == "Apple, peeled")
    }

    // MARK: - One search

    @Test("The store's rows show first; the server's answer is merged into the result")
    func runShowsDeviceThenMerges() async throws {
        let search = OwnFoodSearch()
        let shown = ShownRows()
        let device = try [Self.food("a", "Apple")]
        let server = try [Self.food("b", "Apple pie"), Self.food("a", "Apple")]

        let result = await search.run(
            device: { device },
            server: { server },
            isCurrent: { true },
            merge: { found, answer in
                FoodSearchMerge.own(device: found, server: answer, backlog: FoodUploadBacklog())
            },
            show: { shown.rows.append($0.map(\.id)) }
        )

        #expect(shown.rows == [["a"]])
        #expect(result?.map(\.id) == ["b", "a"])
    }

    @Test("A server that could not answer leaves the store's rows")
    func runKeepsDeviceRowsWithoutAnswer() async throws {
        let search = OwnFoodSearch()
        let device = try [Self.food("a", "Apple")]
        var merged = false

        let result = await search.run(
            device: { device },
            server: { nil },
            isCurrent: { true },
            merge: { found, _ in
                merged = true
                return found
            },
            show: { _ in }
        )

        #expect(result == device)
        #expect(!merged)
    }

    @Test("A late answer of an earlier search is dropped; the latest search's list stays")
    func lateAnswerDropped() async throws {
        let search = OwnFoodSearch()
        let gate = OwnSearchGate()
        let shown = ShownRows()
        let apples = try [Self.food("a", "Apple")]
        let pears = try [Self.food("p", "Pear")]
        let late = try [Self.food("late", "Apple pie")]
        let first = Task {
            await search.run(
                device: { apples },
                server: {
                    await gate.wait()
                    return late
                },
                isCurrent: { true },
                merge: { $1 },
                show: { shown.rows.append($0.map(\.id)) }
            )
        }
        while !gate.isWaiting || shown.rows.isEmpty {
            await Task.yield()
        }

        let second = await search.run(
            device: { pears },
            server: { pears },
            isCurrent: { true },
            merge: { $1 },
            show: { shown.rows.append($0.map(\.id)) }
        )
        gate.open()
        let firstResult = await first.value

        #expect(second?.map(\.id) == ["p"])
        #expect(firstResult == nil)
        #expect(shown.rows == [["a"], ["p"]])
    }

    @Test("A search whose query left the field, or that was cancelled, shows nothing")
    func supersededSearchShowsNothing() async throws {
        let search = OwnFoodSearch()
        let shown = ShownRows()
        let apples = try [Self.food("a", "Apple")]

        let moved = await search.run(
            device: { apples },
            server: { apples },
            isCurrent: { false },
            merge: { $1 },
            show: { shown.rows.append($0.map(\.id)) }
        )
        let cancelled = Task {
            await search.run(
                device: { apples },
                server: { apples },
                isCurrent: { true },
                merge: { $1 },
                show: { shown.rows.append($0.map(\.id)) }
            )
        }
        cancelled.cancel()

        #expect(moved == nil)
        #expect(await cancelled.value == nil)
        #expect(shown.rows.isEmpty)
    }

    @Test("A search whose query left the field while the server was asked answers nil, even when it failed")
    func queryLeftWhileServerAsked() async throws {
        let search = OwnFoodSearch()
        let shown = ShownRows()
        let apples = try [Self.food("a", "Apple")]
        let field = QueryField()

        let result = await search.run(
            device: { apples },
            server: {
                await field.type("apple pie")
                return nil
            },
            isCurrent: { field.query == "apple" },
            merge: { $1 },
            show: { shown.rows.append($0.map(\.id)) }
        )

        #expect(shown.rows == [["a"]])
        #expect(result == nil)
    }

    @Test("The Swiss database is marked asked for a query until the group is cleared")
    func swissRequestedQuery() {
        let results = SwissFoodResults()
        #expect(results.requested == nil)

        results.markRequested("apple")
        #expect(results.requested == "apple")

        results.clear()
        #expect(results.requested == nil)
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

    @Test("A cancelled store search returns nothing, on the main context and in the background")
    func cancelledStoreSearch() async throws {
        let harness = try RepositoryHarness()
        try harness.context.insert(LocalFood(food: Self.food("1", "Ei")))
        try harness.context.save()
        let repo = harness.foodRepository

        let onMain = Task { repo.searchLocal("ei") }
        onMain.cancel()
        let inBackground = Task { await repo.searchStore("ei") }
        inBackground.cancel()

        #expect(await onMain.value.isEmpty)
        #expect(await inBackground.value.isEmpty)
        #expect(repo.searchLocal("ei").map(\.id) == ["1"])
        #expect(await repo.searchStore("ei").map(\.id) == ["1"])
    }
}

/// What a search showed, in order.
@MainActor
private final class ShownRows {
    var rows: [[String]] = []
}

/// The search field's text, typed into while a search runs.
@MainActor
private final class QueryField {
    private(set) var query = "apple"

    func type(_ text: String) {
        query = text
    }
}

/// Holds a server answer until the test lets it through.
@MainActor
private final class OwnSearchGate {
    private var waiting: CheckedContinuation<Void, Never>?
    private(set) var isWaiting = false

    func wait() async {
        await withCheckedContinuation { continuation in
            waiting = continuation
            isWaiting = true
        }
    }

    func open() {
        waiting?.resume()
        waiting = nil
    }
}
