import Foundation
import SwiftData

/// The foods the user has given stars, read on a background context: the
/// rating is only in a row's JSON (a column would need a CloudKit schema
/// change), so every row is looked at and only the rated ones are decoded.
@ModelActor
actor RatedFoodsReader {
    /// Detached so the actor, and with it every fetch, is created off the
    /// main actor (see `WidgetSnapshotWriter.build`).
    static func read(container: ModelContainer) async -> [Food] {
        await Task.detached(priority: .userInitiated) {
            await RatedFoodsReader(modelContainer: container).foods()
        }.value
    }

    static func hasAny(container: ModelContainer) async -> Bool {
        await Task.detached(priority: .utility) {
            await RatedFoodsReader(modelContainer: container).hasAny()
        }.value
    }

    /// By name.
    func foods() -> [Food] {
        rows(sortBy: [SortDescriptor(\.name)]).compactMap(Self.ratedFood)
    }

    func hasAny() -> Bool {
        rows(sortBy: []).contains { Self.ratedFood($0) != nil }
    }

    private func rows(sortBy: [SortDescriptor<LocalFood>]) -> [LocalFood] {
        do {
            return try modelContext.fetch(FetchDescriptor<LocalFood>(sortBy: sortBy))
        } catch {
            ErrorReporter.capture(error, context: ["operation": "RatedFoodsReader.rows"])
            return []
        }
    }

    /// An unrated food's JSON leaves the key out, so most rows stop here.
    private static let ratingKey = Data(#""rating":"#.utf8)

    private static func ratedFood(_ row: LocalFood) -> Food? {
        guard row.jsonData.range(of: ratingKey) != nil,
              let food = row.toFood(), Rating.stars(food.rating) != nil
        else { return nil }
        return food
    }
}
