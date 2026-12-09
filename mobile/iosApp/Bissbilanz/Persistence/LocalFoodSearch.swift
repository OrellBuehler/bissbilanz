import Foundation
import SwiftData

/// The store's food search: name matches ahead of label matches ahead of
/// brand-only matches; each tier stays alphabetical. Same tiers as the
/// server's search: name, then English label, then brand. The query is folded
/// exactly like a stored label, so "Breads" meets a food labelled "bread"
/// whatever language its name is in.
///
/// Backs the food search field (through `LocalFoodSearchReader`, off the main
/// actor), offline and Local-mode search, and the on-device meal estimator's
/// `searchLocalFoods` tool (once per item while the model waits), so it must
/// stay cheap on a catalog of 100k foods: the name and brand tiers are
/// `fetchLimit`-bounded predicate fetches, and the label tier — a predicate
/// cannot reach into `labels` — only runs when the name tier left room, over
/// just the id and labels columns.
enum LocalFoodSearch {
    static func search(_ query: String, limit: Int, in context: ModelContext) -> [Food] {
        guard limit > 0, !query.isEmpty else { return [] }
        var nameDescriptor = FetchDescriptor<LocalFood>(
            predicate: #Predicate { $0.name.localizedStandardContains(query) },
            sortBy: [SortDescriptor(\.name)]
        )
        nameDescriptor.fetchLimit = limit
        var rows = fetchRows(nameDescriptor, in: context)
        if rows.count < limit, let label = LabelNormalizer.normalize(query) {
            let matched = Set(rows.map(\.id))
            let labelIds = labelMatchIds(label, excluding: matched, limit: limit - rows.count, in: context)
            rows += fetchRows(FetchDescriptor<LocalFood>(
                predicate: #Predicate { labelIds.contains($0.id) },
                sortBy: [SortDescriptor(\.name)]
            ), in: context)
        }
        if rows.count < limit {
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
        return rows.prefix(limit).compactMap { $0.toFood() }
    }

    private static func labelMatchIds(
        _ label: String,
        excluding: Set<String>,
        limit: Int,
        in context: ModelContext
    ) -> [String] {
        var descriptor = FetchDescriptor<LocalFood>(sortBy: [SortDescriptor(\.name)])
        descriptor.propertiesToFetch = [\.id, \.labels]
        var ids: [String] = []
        for row in fetchRows(descriptor, in: context) where row.labels.contains(label) && !excluding.contains(row.id) {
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

/// `LocalFoodSearch` on a background context: the search field runs it on
/// every pause in typing, and its label tier reads every food's labels when
/// the names match few, which a 100k-food package makes too slow for the
/// main actor.
@ModelActor
actor LocalFoodSearchReader {
    /// Detached so the actor, and with it every fetch, is created off the
    /// main actor (see `RecentFoodsReader`).
    static func search(container: ModelContainer, query: String, limit: Int) async -> [Food] {
        await Task.detached(priority: .userInitiated) {
            await LocalFoodSearchReader(modelContainer: container).search(query, limit: limit)
        }.value
    }

    func search(_ query: String, limit: Int) -> [Food] {
        LocalFoodSearch.search(query, limit: limit, in: modelContext)
    }
}
