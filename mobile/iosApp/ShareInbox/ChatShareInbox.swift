import Foundation

/// The App Group folder the share extension (`BissbilanzShare`) leaves photos
/// in for the app: `SharedImages/<batch-uuid>/<index>.jpg`, in the order they
/// were shared. The extension writes a batch and opens
/// `bissbilanz://chat?share=<batch-uuid>`; the app asks which chat it is for, reads
/// it into that chat's composer and deletes it. Foundation only, because the same file compiles
/// into the extension, which has none of the app's dependencies.
struct ChatShareInbox: Sendable {
    struct Batch: Equatable {
        let id: UUID
        let created: Date
    }

    struct LoadedBatch {
        let images: [Data]
        let failures: [Error]

        var unreadable: Int {
            failures.count
        }
    }

    enum InboxError: Error, Equatable {
        case containerUnavailable
        case nothingToWrite
        case missingBatch
    }

    static let appGroupId = "group.com.bissbilanz"
    static let folderName = "SharedImages"
    static let urlScheme = "bissbilanz"
    static let urlHost = "chat"
    static let urlQueryName = "share"
    static let partialSuffix = ".partial"
    static let maxAge: TimeInterval = 24 * 60 * 60

    let root: URL

    init(root: URL) {
        self.root = root
    }

    static func standard() throws -> ChatShareInbox {
        guard let container = FileManager.default.containerURL(
            forSecurityApplicationGroupIdentifier: appGroupId
        ) else {
            throw InboxError.containerUnavailable
        }
        return ChatShareInbox(root: container.appendingPathComponent(folderName, isDirectory: true))
    }

    /// `nil` unless `value` is a canonical UUID, so nothing but a UUID ever
    /// becomes part of a path.
    static func batchId(_ value: String) -> UUID? {
        guard value.count == 36 else { return nil }
        return UUID(uuidString: value)
    }

    static func url(for batch: UUID) -> URL? {
        var components = URLComponents()
        components.scheme = urlScheme
        components.host = urlHost
        components.queryItems = [URLQueryItem(name: urlQueryName, value: batch.uuidString)]
        return components.url
    }

    private func directory(for batch: UUID) -> URL {
        root.appendingPathComponent(batch.uuidString, isDirectory: true)
    }

    /// Writes `images` as `0.jpg`, `1.jpg`, … into a new batch. The batch is
    /// assembled in a `.partial` folder and renamed, so a reader never sees a
    /// half-written one.
    func write(_ images: [Data], batch: UUID = UUID()) throws -> UUID {
        guard !images.isEmpty else { throw InboxError.nothingToWrite }
        let manager = FileManager.default
        let staging = root.appendingPathComponent(batch.uuidString + Self.partialSuffix, isDirectory: true)
        try manager.createDirectory(at: staging, withIntermediateDirectories: true)
        do {
            for (index, data) in images.enumerated() {
                try data.write(to: staging.appendingPathComponent("\(index).jpg"), options: .atomic)
            }
            try manager.moveItem(at: staging, to: directory(for: batch))
        } catch {
            try? manager.removeItem(at: staging)
            throw error
        }
        return batch
    }

    /// The photos of `batch` in the order they were shared. Unreadable files
    /// are counted, not fatal, so one bad photo does not cost the others.
    func load(_ batch: UUID) throws -> LoadedBatch {
        let folder = directory(for: batch)
        var isFolder: ObjCBool = false
        guard FileManager.default.fileExists(atPath: folder.path, isDirectory: &isFolder), isFolder.boolValue else {
            throw InboxError.missingBatch
        }
        let files = try FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)
            .compactMap { url -> (Int, URL)? in
                Int(url.deletingPathExtension().lastPathComponent).map { ($0, url) }
            }
            .sorted { $0.0 < $1.0 }
        var images: [Data] = []
        var failures: [Error] = []
        for (_, url) in files {
            do {
                images.append(try Data(contentsOf: url))
            } catch {
                failures.append(error)
            }
        }
        return LoadedBatch(images: images, failures: failures)
    }

    func remove(_ batch: UUID) throws {
        let folder = directory(for: batch)
        guard FileManager.default.fileExists(atPath: folder.path) else { return }
        try FileManager.default.removeItem(at: folder)
    }

    /// Complete batches, newest first.
    func pendingBatches() throws -> [Batch] {
        guard FileManager.default.fileExists(atPath: root.path) else { return [] }
        let entries = try FileManager.default.contentsOfDirectory(
            at: root,
            includingPropertiesForKeys: [.contentModificationDateKey]
        )
        var batches: [Batch] = []
        for entry in entries {
            guard let id = Self.batchId(entry.lastPathComponent) else { continue }
            let created = try entry.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate
            batches.append(Batch(id: id, created: created ?? .distantPast))
        }
        return batches.sorted { $0.created > $1.created }
    }

    /// Deletes every entry, finished batch or leftover `.partial` folder,
    /// older than `maxAge`; returns how many went.
    @discardableResult
    func removeExpired(now: Date = Date()) throws -> Int {
        guard FileManager.default.fileExists(atPath: root.path) else { return 0 }
        let entries = try FileManager.default.contentsOfDirectory(
            at: root,
            includingPropertiesForKeys: [.contentModificationDateKey]
        )
        var removed = 0
        for entry in entries {
            let modified = try entry.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate
            guard let modified, now.timeIntervalSince(modified) > Self.maxAge else { continue }
            try FileManager.default.removeItem(at: entry)
            removed += 1
        }
        return removed
    }

    /// Drops what has expired and returns the newest batch left, if any.
    func newestPendingBatch(now: Date = Date()) throws -> UUID? {
        try removeExpired(now: now)
        return try pendingBatches().first?.id
    }
}
