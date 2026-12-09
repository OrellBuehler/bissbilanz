import Foundation
import Observation

/// The order of a food search: the user's own foods first (the store's rows at
/// once, then the server's answer), then the Swiss Food Composition Database,
/// then Open Food Facts.
enum FoodSearchMerge {
    /// The user's own foods of a search. Without the server's answer (offline,
    /// an error, Local mode) the store's rows stand. With it, the server's rows
    /// in its order (match tier, then similarity, so "Ei" leads a search for
    /// "ei"), each one that still waits to upload (`backlog`) as this device
    /// holds it (`stored`, else the store's row), and left out when the device
    /// holds none: its delete waits to upload. Then the store's rows the server
    /// cannot know yet (a temporary id, a queued write, an import the bulk
    /// upload has not delivered), in the store's order: below the server's
    /// rows, since the server could not rank them, and so the server's ranking
    /// stays as it answered. Every other store row is dropped: the server no
    /// longer has it (deleted or merged elsewhere) or it no longer matches
    /// (edited elsewhere). Ids compare case-insensitively, as `pruneMissing`
    /// does.
    static func own(
        device: [Food],
        server: [Food]?,
        backlog: FoodUploadBacklog,
        stored: [Food] = []
    ) -> [Food] {
        guard let server else { return device }
        var copies: [String: Food] = [:]
        for food in device + stored {
            copies[food.id.lowercased()] = food
        }
        var seen = Set<String>()
        var merged: [Food] = []
        for food in server {
            let key = food.id.lowercased()
            guard seen.insert(key).inserted else { continue }
            if !backlog.awaitsUpload(food.id) {
                merged.append(food)
            } else if let copy = copies[key] {
                merged.append(copy)
            }
        }
        for food in device where backlog.awaitsUpload(food.id) && seen.insert(food.id.lowercased()).inserted {
            merged.append(food)
        }
        return merged
    }

    /// The Swiss foods worth a row: none named like an own food listed above.
    static func swiss(_ products: [SwissFoodProduct], own: [Food]) -> [SwissFoodProduct] {
        let names = Set(own.map { $0.name.lowercased() })
        return products.filter { !names.contains($0.name.lowercased()) }
    }
}

/// One search of the user's own foods. The server is asked at once, beside the
/// store's scan rather than after it; the store's rows go to `show` as soon as
/// they are read (instant, and all there is offline and in Local mode), and the
/// server's answer, when there is one, is merged with them (`merge`, see
/// `FoodSearchMerge.own`) into the result. Only the latest search counts: one
/// that a newer `run` replaced, that was cancelled by more typing or whose
/// query has left the field (`isCurrent`) shows nothing and answers nil, so a
/// late answer never replaces the list of the query in the field.
@MainActor
final class OwnFoodSearch {
    private var latest = 0

    func run(
        device: @MainActor () async -> [Food],
        server: @escaping @Sendable () async -> [Food]?,
        isCurrent: @MainActor () -> Bool,
        merge: @MainActor ([Food], [Food]) -> [Food],
        show: @MainActor ([Food]) -> Void
    ) async -> [Food]? {
        latest += 1
        let request = latest
        async let answer = server()
        let found = await device()
        guard request == latest, !Task.isCancelled, isCurrent() else { return nil }
        show(found)
        let answered = await answer
        guard request == latest, !Task.isCancelled, isCurrent() else { return nil }
        guard let answered else { return found }
        return merge(found, answered)
    }
}

/// The Swiss group of a food search. Only the answer to the latest `load`
/// counts: an earlier answer arriving later, or one whose search was cancelled
/// by more typing, is dropped, so the group never shows foods for a query no
/// longer in the field. What the previous search found stays up while the next
/// one loads.
@MainActor
@Observable
final class SwissFoodResults {
    private(set) var outcome: SwissFoodSearchOutcome = .absent
    /// The query `outcome` answers; nil once cleared.
    private(set) var query: String?
    private(set) var isLoading = false
    /// The query the database was last asked for, until `clear`. Marked the
    /// moment a search decides to ask (`markRequested`), before the task that
    /// loads it first runs, so a search of the own foods asks once per query:
    /// with the store's count of own matches or, when that held it back, the
    /// server's.
    @ObservationIgnored private(set) var requested: String?
    @ObservationIgnored private var latest = 0

    var products: [SwissFoodProduct] {
        outcome.products
    }

    func markRequested(_ query: String) {
        requested = query
    }

    func load(for query: String, _ search: @MainActor () async -> SwissFoodSearchOutcome) async {
        latest += 1
        let request = latest
        isLoading = true
        let next = await search()
        guard request == latest else { return }
        isLoading = false
        guard !Task.isCancelled else { return }
        outcome = next
        self.query = query
    }

    func clear() {
        latest += 1
        outcome = .absent
        query = nil
        requested = nil
        isLoading = false
    }

    /// Whether the group is worth asking for again for `query`: nothing loads,
    /// and it holds no answer for it (another query's, or none at all, as after
    /// a search the device could not send).
    func needsSearch(for query: String) -> Bool {
        !isLoading && (self.query != query || outcome == .absent)
    }
}
