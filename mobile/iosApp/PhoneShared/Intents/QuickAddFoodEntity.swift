import AppIntents
import Foundation
import SwiftData

/// A favorite or recently logged food, offered when configuring the Quick
/// Add control (`AppIntentControlConfiguration` in
/// `BissbilanzWidgets/ControlCenterControls.swift`). The control's "add"
/// configuration sheet runs in the widget extension's process, so — like
/// `QuickAddFoodIntent` — this resolves against the extension's own SwiftData
/// container (the App Group store) rather than `FoodEntity`/`FoodEntityQuery`,
/// which depend on the app-only `EntryWriter` and its network search.
struct QuickAddFoodEntity: AppEntity {
    let id: String
    let name: String
    let calories: Double

    static var typeDisplayRepresentation: TypeDisplayRepresentation {
        TypeDisplayRepresentation(name: "Food")
    }

    static let defaultQuery = QuickAddFoodEntityQuery()

    var displayRepresentation: DisplayRepresentation {
        DisplayRepresentation(title: "\(name)", subtitle: "\(Int(calories.rounded())) kcal")
    }
}

/// Resolves `QuickAddFoodEntity` values from the local store only — favorites
/// first, then recently logged foods (`LocalEntry.recentFoodIds`, the rule
/// `FoodRepository.localRecentFoods` uses too).
struct QuickAddFoodEntityQuery: EntityQuery {
    @MainActor
    func entities(for identifiers: [String]) async throws -> [QuickAddFoodEntity] {
        let context = ModelContext(Self.extensionContainer())
        var results: [QuickAddFoodEntity] = []
        for id in identifiers {
            var descriptor = FetchDescriptor<LocalFood>(predicate: #Predicate<LocalFood> { $0.id == id })
            descriptor.fetchLimit = 1
            guard let row = (try? context.fetch(descriptor))?.first else { continue }
            results.append(QuickAddFoodEntity(id: row.id, name: row.name, calories: row.calories))
        }
        return results
    }

    @MainActor
    func suggestedEntities() async throws -> [QuickAddFoodEntity] {
        let context = ModelContext(Self.extensionContainer())

        var favoritesDescriptor = FetchDescriptor<LocalFood>(
            predicate: #Predicate<LocalFood> { $0.isFavorite },
            sortBy: [SortDescriptor(\.name)]
        )
        favoritesDescriptor.fetchLimit = 20
        let favorites = (try? context.fetch(favoritesDescriptor)) ?? []

        let entryDescriptor = FetchDescriptor<LocalEntry>(
            predicate: #Predicate<LocalEntry> { $0.foodId != nil },
            sortBy: [SortDescriptor(\.date, order: .reverse)]
        )
        let entries = (try? context.fetch(entryDescriptor)) ?? []
        let recentIds = LocalEntry.recentFoodIds(in: entries, limit: 20)
        let recentRows = (try? context.fetch(FetchDescriptor<LocalFood>(
            predicate: #Predicate<LocalFood> { recentIds.contains($0.id) }
        ))) ?? []
        let foodsById = Dictionary(recentRows.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        let recents = recentIds.compactMap { foodsById[$0] }

        var seenIds = Set<String>()
        let merged = (favorites + recents).filter { seenIds.insert($0.id).inserted }
        return merged.prefix(20).map { QuickAddFoodEntity(id: $0.id, name: $0.name, calories: $0.calories) }
    }

    @MainActor
    private static func extensionContainer() -> ModelContainer {
        LocalStore.extensionContainer(
            cloudKitEnabled: AppModeSnapshot.isLocal,
            onError: { error, context in
                QuickAddDiagnostics.record(phase: context["phase"] as? String ?? "quick_add_control_query", error: error)
            }
        )
    }
}
