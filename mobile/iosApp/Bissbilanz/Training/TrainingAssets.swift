import Foundation

/// The exercises, activities, rules and instructions shipped with the app, read once and off
/// the main thread.
actor TrainingAssets {
    static let shared = TrainingAssets()

    private var loadedCatalog: TrainingCatalog?
    private var loadedHowTo: [String: TrainingText]?

    func catalog() throws -> TrainingCatalog {
        if let loadedCatalog { return loadedCatalog }
        let catalog = try TrainingCatalog(
            catalog: Self.data("catalog"), activities: Self.data("activities"), rules: Self.data("rules")
        )
        loadedCatalog = catalog
        return catalog
    }

    /// The two or three lines on how to do an exercise, by its id.
    func howTo() throws -> [String: TrainingText] {
        if let loadedHowTo { return loadedHowTo }
        let texts = try JSONDecoder().decode([String: TrainingText].self, from: Self.data("texts"))
        loadedHowTo = texts
        return texts
    }

    static func data(_ name: String) throws -> Data {
        guard let url = Bundle.main.url(forResource: name, withExtension: "json", subdirectory: "dist") else {
            throw CocoaError(.fileNoSuchFile, userInfo: [NSFilePathErrorKey: "dist/\(name).json"])
        }
        return try Data(contentsOf: url)
    }
}
