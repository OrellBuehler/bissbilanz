import Foundation

/// A review of Local mode kept on the device. A settled one is never
/// calculated again.
struct StoredRecap: Codable, Equatable, Sendable {
    /// The page's result as it posted it, a JSON object.
    var recap: String?
    var shareItems: [String]?
    var settled = false
}

/// One JSON file per year in Application Support, which device backups keep.
struct RecapArchive: Sendable {
    let root: URL

    static var standard: RecapArchive {
        let base = FileManager.default
            .urls(for: .applicationSupportDirectory, in: .userDomainMask)
            .first ?? FileManager.default.temporaryDirectory
        return RecapArchive(root: base.appendingPathComponent("Recaps", isDirectory: true))
    }

    func years() -> [Int] {
        let names = (try? FileManager.default.contentsOfDirectory(atPath: root.path)) ?? []
        return names.compactMap { $0.hasSuffix(".json") ? Int($0.dropLast(".json".count)) : nil }
    }

    func read(_ year: Int) -> StoredRecap? {
        guard let data = try? Data(contentsOf: file(year)) else { return nil }
        return try? JSONDecoder().decode(StoredRecap.self, from: data)
    }

    func write(_ recap: StoredRecap, for year: Int) throws {
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        try JSONEncoder().encode(recap).write(to: file(year), options: .atomic)
    }

    /// The share choice of the newest review before `year`, offered for the next one.
    func shareItems(before year: Int) -> [String]? {
        years().filter { $0 < year }.sorted(by: >).lazy.compactMap { read($0)?.shareItems }.first
    }

    func clear() {
        try? FileManager.default.removeItem(at: root)
    }

    private func file(_ year: Int) -> URL {
        root.appendingPathComponent("\(year).json")
    }
}
