import Foundation
import SwiftData

/// The ids of the most recently logged foods (`LocalEntry.recentFoodIds`),
/// read on a background context: the order needs a stamp decoded from every
/// entry, too much for the main actor on a long diary.
@ModelActor
actor RecentFoodsReader {
    /// Detached so the actor, and with it every fetch, is created off the
    /// main actor (see `WidgetSnapshotWriter.build`).
    static func read(container: ModelContainer, limit: Int) async -> [String] {
        await Task.detached(priority: .userInitiated) {
            await RecentFoodsReader(modelContainer: container).foodIds(limit: limit)
        }.value
    }

    func foodIds(limit: Int) -> [String] {
        let descriptor = FetchDescriptor<LocalEntry>(predicate: #Predicate { $0.foodId != nil })
        let rows = (try? modelContext.fetch(descriptor)) ?? []
        return LocalEntry.recentFoodIds(in: rows, limit: limit)
    }
}
