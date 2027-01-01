import Foundation

/// A meal queued for the assistant, as builds before the outbox kept it on disk.
/// The photos sit next to it as `photo_<n>.jpg`, already downscaled.
struct PersistedAiTaskUpload: Codable, Equatable, Sendable {
    var description: String?
    var date: String
    var mealType: String?
    var eatenAt: String?
    var photoCount: Int
    var queuedAt: Date
    /// The last failure the user has to act on. Nil while the upload is still
    /// worth retrying on its own.
    var failure: String?
    /// False once the server rejected the payload itself (a 4xx): retrying the
    /// same bytes cannot succeed, so a relaunch shows it as failed instead of
    /// re-sending it.
    var retryable: Bool = true
    var restoreReportedAt: Date?
}

/// Reads the meals an earlier build left behind, so `OutboxDisk.adoptMeals` can
/// take them over: one directory per meal under Application Support, holding
/// `meta.json` plus the encoded photos.
enum AiTaskUploadDisk {
    static let directoryName = "AiTaskUploads"
    private static let metaFilename = "meta.json"

    static var defaultRoot: URL {
        let base = FileManager.default
            .urls(for: .applicationSupportDirectory, in: .userDomainMask)
            .first ?? FileManager.default.temporaryDirectory
        return base.appendingPathComponent(directoryName, isDirectory: true)
    }

    static func directory(for id: UUID, root: URL) -> URL {
        root.appendingPathComponent(id.uuidString, isDirectory: true)
    }

    static func photoFilename(_ index: Int) -> String {
        "photo_\(index).jpg"
    }

    static func loadMeta(id: UUID, root: URL) -> PersistedAiTaskUpload? {
        let url = directory(for: id, root: root).appendingPathComponent(metaFilename)
        guard let data = try? Data(contentsOf: url) else { return nil }
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        return try? decoder.decode(PersistedAiTaskUpload.self, from: data)
    }

    /// Every upload with a readable record, oldest first.
    static func loadAll(root: URL) -> [(id: UUID, meta: PersistedAiTaskUpload)] {
        guard let names = try? FileManager.default.contentsOfDirectory(atPath: root.path) else {
            return []
        }
        return names
            .compactMap { name -> (id: UUID, meta: PersistedAiTaskUpload)? in
                guard let id = UUID(uuidString: name), let meta = loadMeta(id: id, root: root) else {
                    return nil
                }
                return (id, meta)
            }
            .sorted { $0.meta.queuedAt < $1.meta.queuedAt }
    }

    /// The photos in upload order. A missing file is skipped rather than failing
    /// the whole meal: the description still reaches the assistant.
    static func photos(id: UUID, root: URL) -> [Data] {
        guard let meta = loadMeta(id: id, root: root) else { return [] }
        let dir = directory(for: id, root: root)
        return (0 ..< meta.photoCount).compactMap { index in
            try? Data(contentsOf: dir.appendingPathComponent(photoFilename(index)))
        }
    }

    static func remove(id: UUID, root: URL) {
        try? FileManager.default.removeItem(at: directory(for: id, root: root))
    }
}
