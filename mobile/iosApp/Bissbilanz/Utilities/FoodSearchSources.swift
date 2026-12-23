import Foundation
import Observation

/// The order of a food search: the user's own foods first, then the Swiss Food
/// Composition Database, then Open Food Facts.
enum FoodSearchMerge {
    /// The server's answer as a signed-in search lists it, in its order (match
    /// tier, then similarity, so "Ei" leads a search for "ei"): a row with a
    /// change still waiting to upload (`backlog`) as this device holds it
    /// (`stored`), and left out when the device holds none: its delete waits
    /// to upload. Ids compare case-insensitively, as `pruneMissing` does.
    static func listed(_ server: [Food], backlog: FoodUploadBacklog, stored: [Food] = []) -> [Food] {
        var copies: [String: Food] = [:]
        for food in stored {
            copies[food.id.lowercased()] = food
        }
        var seen = Set<String>()
        var listed: [Food] = []
        for food in server where seen.insert(food.id.lowercased()).inserted {
            if !backlog.awaitsUpload(food.id) {
                listed.append(food)
            } else if let copy = copies[food.id.lowercased()] {
                listed.append(copy)
            }
        }
        return listed
    }

    /// The store's rows a signed-in search adds below the server's: those
    /// still waiting to upload when the store was read (`backlog`, judged by
    /// the id the row had then, so a create that uploads while the server is
    /// asked still counts), as the device holds them now (`current`: under the
    /// server's id once that create uploaded, nil once deleted), unless the
    /// list holds them already. In the store's order: the server could not
    /// rank them.
    static func waiting(
        _ device: [Food],
        listed: [Food],
        backlog: FoodUploadBacklog,
        current: (Food) -> Food?
    ) -> [Food] {
        var seen = Set(listed.map { $0.id.lowercased() })
        return device.filter { backlog.awaitsUpload($0.id) }
            .compactMap(current)
            .filter { seen.insert($0.id.lowercased()).inserted }
    }

    /// The Swiss foods worth a row: none named like an own food listed above.
    static func swiss(_ products: [SwissFoodProduct], own: [Food]) -> [SwissFoodProduct] {
        let names = Set(own.map { $0.name.lowercased() })
        return products.filter { !names.contains($0.name.lowercased()) }
    }
}

/// When a food search asks Open Food Facts. Its API allows 10 text searches a
/// minute and none while the user types, so unlike the other sources it is
/// asked only after `typingPause` without a keystroke, and only online, for a
/// query of `minimumLength` characters that found few own foods.
enum OpenFoodFactsSearchRule {
    static let minimumLength = 3
    static let typingPause = Duration.seconds(1)

    static func shouldSearch(query: String, isOnline: Bool, ownMatches: Int) -> Bool {
        isOnline
            && query.trimmingCharacters(in: .whitespacesAndNewlines).count >= minimumLength
            && ownMatches < SwissFoodSource.catalogThreshold
    }
}

/// The sources of the food picker (a recipe's ingredient, a food's merge target, a food package's
/// mapping), asked as Android's picker asks them (`FoodSearch.update`): the user's own foods, then
/// the Swiss Food Composition Database, then Open Food Facts. The other two only when the picker
/// allows them (a hit is copied into the user's own foods before it is picked, which a merge
/// target or a package mapping cannot take) and the own foods found are few, `sparseThreshold`
/// counted on everything the search found, before the picker leaves any out.
enum FoodPickerSources {
    typealias OpenFoodFactsHit = BissbilanzAPI.OpenFoodFactsSearchHit

    static let sparseThreshold = SwissFoodSource.catalogThreshold

    static func asksOpenFoodFacts(allowsExternal: Bool, query: String, isOnline: Bool, ownMatches: Int) -> Bool {
        allowsExternal && OpenFoodFactsSearchRule.shouldSearch(
            query: query,
            isOnline: isOnline,
            ownMatches: ownMatches
        )
    }

    /// The Swiss group's own conditions as the Foods tab has them: signed in and online, for a
    /// query the server searches.
    static func asksSwiss(
        allowsExternal: Bool,
        query: String,
        isLocalMode: Bool,
        isOnline: Bool,
        ownMatches: Int
    ) -> Bool {
        allowsExternal && SwissFoodSource.shouldSearch(
            query: query,
            isLocalMode: isLocalMode,
            isOnline: isOnline,
            isLogMode: false,
            showsGroup: true,
            ownMatches: ownMatches
        )
    }

    /// The own foods the picker lists, each once (ids compare case-insensitively, as
    /// `FoodSearchMerge.listed` does), without the excluded ones and, when `dimension` is set,
    /// those measured in the other dimension.
    static func pickable(_ foods: [Food], excluding: Set<String>, dimension: ServingUnit.Dimension?) -> [Food] {
        var seen = Set<String>()
        return foods.filter { food in
            guard !excluding.contains(food.id), dimension == nil || food.servingUnit.dimension == dimension else {
                return false
            }
            return seen.insert(food.id.lowercased()).inserted
        }
    }

    /// The Swiss foods worth a row: each once, none named like an own food listed above.
    static func swiss(_ products: [SwissFoodProduct], own: [Food]) -> [SwissFoodProduct] {
        var seen = Set<String>()
        return FoodSearchMerge.swiss(products, own: own).filter { seen.insert($0.id).inserted }
    }

    /// The Open Food Facts hits worth a row: each barcode once.
    static func openFoodFacts(_ hits: [OpenFoodFactsHit]) -> [OpenFoodFactsHit] {
        var seen = Set<String>()
        return hits.filter { seen.insert($0.barcode).inserted }
    }
}

/// One search of the user's own foods. Signed in and online, the server's
/// answer is the list (`listed`): it is asked at once and waits for no store
/// scan, and until it answers the previous list stays up with the loading
/// state. The store is read beside it (`device`) only for the rows the server
/// cannot know yet (`waiting`), which go below the server's rows: with them
/// when the scan ended first, else appended once it ends (`append`), so no row
/// moves once shown. Offline and in Local mode (`server` nil, decided before
/// the search starts) and when the server fails, the store's rows are the
/// list. `list` runs once per search. Only the latest search writes: one that
/// a newer `run` replaced, that more typing cancelled (which also stops its
/// scan) or whose query left the field (`isCurrent`) shows nothing.
@MainActor
final class OwnFoodSearch {
    private var latest = 0

    func run(
        server: (@Sendable () async -> [Food]?)?,
        device: @escaping @Sendable () async -> [Food],
        isCurrent: @MainActor () -> Bool,
        listed: @MainActor ([Food]) -> [Food],
        waiting: @MainActor (_ device: [Food], _ listed: [Food]) -> [Food],
        list: @MainActor ([Food]) -> Void,
        append: @MainActor ([Food]) -> Void
    ) async {
        latest += 1
        let request = latest
        guard let server else {
            let found = await device()
            if isLatest(request, isCurrent) {
                list(found)
            }
            return
        }
        let scan = OwnFoodScan()
        async let scanned: Void = scan.read(device)
        let answer = await server()
        guard isLatest(request, isCurrent) else { return }
        guard let answer else {
            await scanned
            if isLatest(request, isCurrent) {
                list(scan.rows ?? [])
            }
            return
        }
        let rows = listed(answer)
        if let found = scan.rows {
            list(rows + waiting(found, rows))
            return
        }
        list(rows)
        await scanned
        guard isLatest(request, isCurrent) else { return }
        let added = waiting(scan.rows ?? [], rows)
        if !added.isEmpty {
            append(added)
        }
    }

    private func isLatest(_ request: Int, _ isCurrent: @MainActor () -> Bool) -> Bool {
        request == latest && !Task.isCancelled && isCurrent()
    }
}

/// The store's rows of one search, once its scan has ended.
@MainActor
private final class OwnFoodScan {
    private(set) var rows: [Food]?

    func read(_ device: @Sendable () async -> [Food]) async {
        rows = await device()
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
