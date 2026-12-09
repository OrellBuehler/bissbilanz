import Foundation
import Observation

/// The order of a food search: the user's own foods first, straight from the
/// store, then the Swiss Food Composition Database, then Open Food Facts.
enum FoodSearchMerge {
    /// The user's own foods: what the store found, in its order, then what only
    /// the server found (a food not mirrored yet), so the rows already shown
    /// never move when the server answers.
    static func own(local: [Food], server: [Food]) -> [Food] {
        var seen = Set(local.map(\.id))
        var merged = local
        for food in server where seen.insert(food.id).inserted {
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
    @ObservationIgnored private var latest = 0

    var products: [SwissFoodProduct] {
        outcome.products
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
        isLoading = false
    }

    /// Whether the group is worth asking for again for `query`: nothing loads,
    /// and it holds no answer for it (another query's, or none at all, as after
    /// a search the device could not send).
    func needsSearch(for query: String) -> Bool {
        !isLoading && (self.query != query || outcome == .absent)
    }
}
