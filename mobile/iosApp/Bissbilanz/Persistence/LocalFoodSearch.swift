import Foundation
import SwiftData

/// The store's food search: name matches ahead of label matches ahead of
/// brand-only matches. Same tiers as the server's search: name, then English
/// label, then brand. The name tier lists the names that start with the query
/// first (so "Ei" leads a search for "ei", which the web's local search does
/// with a prefix tier of its own); otherwise each tier stays alphabetical. The
/// query is folded exactly like a stored label, so "Breads" meets a food
/// labelled "bread" whatever language its name is in.
///
/// Backs offline and Local-mode search, the rows waiting to upload that a
/// signed-in search adds below the server's (both through
/// `LocalFoodSearchReader`, off the main actor), and the on-device meal
/// estimator's `searchLocalFoods` tool (once per item while the model waits),
/// so it must stay cheap on a catalog of 100k foods: the name and brand tiers
/// are `fetchLimit`-bounded predicate fetches, and the label tier — a
/// predicate cannot reach into `labels` — only runs when the name tier left
/// room, over just the id and labels columns. The "starts with" order is one
/// pass over the name tier's rows, so it only reorders the first `limit`
/// alphabetical name matches: a name starting with the query past them is not
/// reached. A cancelled search (`isCancelled`, the task's cancellation) stops
/// at its next step and returns nothing; the search field cancels it on every
/// keystroke.
enum LocalFoodSearch {
    static func search(
        _ query: String,
        limit: Int,
        in context: ModelContext,
        isCancelled: () -> Bool = { Task.isCancelled }
    ) -> [Food] {
        guard limit > 0, !query.isEmpty, !isCancelled() else { return [] }
        var nameDescriptor = FetchDescriptor<LocalFood>(
            predicate: #Predicate { $0.name.localizedStandardContains(query) },
            sortBy: [SortDescriptor(\.name)]
        )
        nameDescriptor.fetchLimit = limit
        var rows = startingWithQueryFirst(fetchRows(nameDescriptor, in: context), query: query)
        if rows.count < limit, let label = LabelNormalizer.normalize(query) {
            guard !isCancelled() else { return [] }
            let matched = Set(rows.map(\.id))
            let remaining = limit - rows.count
            guard let labelIds = labelMatchIds(label, excluding: matched, limit: remaining, in: context, isCancelled) else {
                return []
            }
            rows += fetchRows(FetchDescriptor<LocalFood>(
                predicate: #Predicate { labelIds.contains($0.id) },
                sortBy: [SortDescriptor(\.name)]
            ), in: context)
        }
        if rows.count < limit {
            guard !isCancelled() else { return [] }
            var brandDescriptor = FetchDescriptor<LocalFood>(
                predicate: #Predicate {
                    !$0.name.localizedStandardContains(query) && $0.brand?.localizedStandardContains(query) == true
                },
                sortBy: [SortDescriptor(\.name)]
            )
            brandDescriptor.fetchLimit = limit
            let labeled = Set(rows.map(\.id))
            rows += fetchRows(brandDescriptor, in: context).filter { !labeled.contains($0.id) }
        }
        guard !isCancelled() else { return [] }
        return rows.prefix(limit).compactMap { $0.toFood() }
    }

    /// Whether `name` starts with the query, compared like
    /// `localizedStandardContains`: ignoring case and accents.
    static func startsWith(_ name: String, query: String) -> Bool {
        name.range(of: query, options: [.anchored, .caseInsensitive, .diacriticInsensitive], locale: .current) != nil
    }

    /// The name tier with the names that start with the query first, each
    /// part in the order it came: one pass over the rows already matched.
    private static func startingWithQueryFirst(_ rows: [LocalFood], query: String) -> [LocalFood] {
        var leading: [LocalFood] = []
        var rest: [LocalFood] = []
        for row in rows {
            if startsWith(row.name, query: query) {
                leading.append(row)
            } else {
                rest.append(row)
            }
        }
        return leading + rest
    }

    /// Nil once the search is cancelled: the loop reads every food's labels
    /// when few names match, the longest step on a large catalog.
    private static func labelMatchIds(
        _ label: String,
        excluding: Set<String>,
        limit: Int,
        in context: ModelContext,
        _ isCancelled: () -> Bool
    ) -> [String]? {
        var descriptor = FetchDescriptor<LocalFood>(sortBy: [SortDescriptor(\.name)])
        descriptor.propertiesToFetch = [\.id, \.labels]
        var ids: [String] = []
        for row in fetchRows(descriptor, in: context) {
            if isCancelled() { return nil }
            guard row.labels.contains(label), !excluding.contains(row.id) else { continue }
            ids.append(row.id)
            if ids.count == limit { break }
        }
        return ids
    }

    private static func fetchRows(_ descriptor: FetchDescriptor<LocalFood>, in context: ModelContext) -> [LocalFood] {
        do {
            return try context.fetch(descriptor)
        } catch {
            ErrorReporter.capture(error, context: ["operation": "LocalFoodSearch.fetchRows"])
            return []
        }
    }
}

/// `LocalFoodSearch` off the main actor, one scan at a time: the search field
/// scans on every pause in typing, and the label tier reads every food's
/// labels when the names match few, which a 100k-food package makes too slow
/// for the main actor. One shared actor runs the scans in turn, so the scan of
/// the next keystroke starts once the cancelled one has stopped (at its next
/// step) instead of running beside it; the caller's cancellation reaches the
/// scan because it runs in the caller's task. Each scan reads through a
/// context of its own, made here and so off the main thread, which sees what
/// the main context saved last.
actor LocalFoodSearchReader {
    static let shared = LocalFoodSearchReader()

    func search(container: ModelContainer, query: String, limit: Int) -> [Food] {
        guard !Task.isCancelled else { return [] }
        return LocalFoodSearch.search(query, limit: limit, in: ModelContext(container))
    }
}
