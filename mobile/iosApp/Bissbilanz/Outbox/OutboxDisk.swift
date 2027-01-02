import Foundation

/// A folder in Application Support that stays out of backups.
enum DeviceFolder {
    static func url(_ name: String) -> URL {
        let base = FileManager.default
            .urls(for: .applicationSupportDirectory, in: .userDomainMask)
            .first ?? FileManager.default.temporaryDirectory
        return base.appendingPathComponent(name, isDirectory: true)
    }

    static func create(_ url: URL) throws {
        guard !FileManager.default.fileExists(atPath: url.path) else { return }
        try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        var folder = url
        var values = URLResourceValues()
        values.isExcludedFromBackup = true
        try folder.setResourceValues(values)
    }
}

/// Disk layout of the outbox: a folder per item with its `item.json` and its
/// photos as `photo_<n>.jpg`, already the size the server keeps.
struct OutboxDisk: Sendable {
    let root: URL

    init(root: URL = DeviceFolder.url("Outbox")) {
        self.root = root
    }

    private func folder(_ id: String) -> URL {
        root.appendingPathComponent(id, isDirectory: true)
    }

    private func photo(_ index: Int, of id: String) -> URL {
        folder(id).appendingPathComponent("photo_\(index).jpg")
    }

    private func record(_ id: String) -> URL {
        folder(id).appendingPathComponent("item.json")
    }

    /// Photos go first: a crash between the two leaves a folder without a
    /// record, which `loadAll` clears away.
    func save(_ item: OutboxItem, photos: [Data]? = nil) throws {
        try DeviceFolder.create(root)
        try FileManager.default.createDirectory(at: folder(item.id), withIntermediateDirectories: true)
        for (index, data) in (photos ?? []).enumerated() {
            try data.write(to: photo(index, of: item.id), options: .atomic)
        }
        try JSONEncoder().encode(item).write(to: record(item.id), options: .atomic)
    }

    /// Every item with a readable record, oldest first. One a newer build wrote
    /// stays where it is.
    func loadAll() -> [OutboxItem] {
        let names = (try? FileManager.default.contentsOfDirectory(atPath: root.path)) ?? []
        var items: [OutboxItem] = []
        for name in names {
            guard let data = try? Data(contentsOf: record(name)) else {
                remove(name)
                continue
            }
            do {
                items.append(try JSONDecoder().decode(OutboxItem.self, from: data))
            } catch {
                ErrorReporter.capture(error, context: ["op": "loadOutboxItem"])
            }
        }
        return items.sorted { $0.createdAt < $1.createdAt }
    }

    /// In the order they were added. A missing file is skipped rather than
    /// failing the whole item: its text still reaches the assistant.
    func photos(of id: String, count: Int) -> [Data] {
        (0 ..< count).compactMap { try? Data(contentsOf: photo($0, of: id)) }
    }

    func remove(_ id: String) {
        try? FileManager.default.removeItem(at: folder(id))
    }

    func clear() {
        try? FileManager.default.removeItem(at: root)
    }

    /// Takes over the meals the app kept before there was an outbox, under the
    /// idempotency key they already went out with.
    func adoptMeals(from legacyRoot: URL) {
        guard FileManager.default.fileExists(atPath: legacyRoot.path) else { return }
        var isComplete = true
        for (id, meta) in AiTaskUploadDisk.loadAll(root: legacyRoot) {
            let photos = AiTaskUploadDisk.photos(id: id, root: legacyRoot)
            do {
                try save(Self.item(id: id, meta: meta, photoCount: photos.count), photos: photos)
                AiTaskUploadDisk.remove(id: id, root: legacyRoot)
            } catch {
                isComplete = false
                ErrorReporter.capture(error, context: ["op": "adoptAiTaskUpload"])
            }
        }
        if isComplete {
            try? FileManager.default.removeItem(at: legacyRoot)
        }
    }

    private static func item(id: UUID, meta: PersistedAiTaskUpload, photoCount: Int) -> OutboxItem {
        let meal = OutboxMeal(
            date: meta.date, description: meta.description, mealType: meta.mealType, eatenAt: meta.eatenAt
        )
        var item = OutboxItem(
            id: id.uuidString,
            lane: AiTaskStore.lane,
            createdAt: meta.queuedAt,
            payload: .aiMeal(meal),
            photoCount: photoCount,
            key: id.uuidString
        )
        // It may have gone out before, so it counts as tried.
        item.attempts = 1
        if !meta.retryable {
            item.refusal = OutboxRefusal(code: AiTaskStore.failedCode)
        }
        return item
    }
}
