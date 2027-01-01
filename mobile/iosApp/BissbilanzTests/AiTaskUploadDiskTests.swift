@testable import Bissbilanz
import Foundation
import Testing

@Suite("AI Task Upload Disk Tests")
struct AiTaskUploadDiskTests {
    private func tempRoot() -> URL {
        FileManager.default.temporaryDirectory
            .appendingPathComponent("ai-task-upload-tests-\(UUID().uuidString)", isDirectory: true)
    }

    /// Writes a meal the way builds before the outbox did.
    private func store(_ meta: PersistedAiTaskUpload, photos: [Data], id: UUID, root: URL) throws {
        let folder = AiTaskUploadDisk.directory(for: id, root: root)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        for (index, data) in photos.enumerated() {
            try data.write(to: folder.appendingPathComponent("photo_\(index).jpg"))
        }
        let encoder = JSONEncoder()
        encoder.dateEncodingStrategy = .iso8601
        try encoder.encode(meta).write(to: folder.appendingPathComponent("meta.json"))
    }

    private func meal(
        _ description: String?,
        queuedAt: TimeInterval,
        photoCount: Int = 0,
        retryable: Bool = true
    ) -> PersistedAiTaskUpload {
        var meta = PersistedAiTaskUpload(
            description: description, date: "2026-09-09", mealType: "Lunch", eatenAt: "2026-09-09T10:00:00Z",
            photoCount: photoCount, queuedAt: Date(timeIntervalSince1970: queuedAt)
        )
        meta.retryable = retryable
        return meta
    }

    @Test("Reads what an older build left, oldest first, its photos in the order they were taken")
    func reads() throws {
        let root = tempRoot()
        defer { try? FileManager.default.removeItem(at: root) }
        let older = UUID()
        let newer = UUID()
        let photos = (0 ..< AiTaskLimits.maxPhotos).map { Data([UInt8($0)]) }
        try store(meal(nil, queuedAt: 2000), photos: [], id: newer, root: root)
        try store(meal("Lunch", queuedAt: 1000, photoCount: photos.count), photos: photos, id: older, root: root)

        let all = AiTaskUploadDisk.loadAll(root: root)
        #expect(all.map(\.id) == [older, newer])
        #expect(all.first?.meta.description == "Lunch")
        #expect(AiTaskUploadDisk.photos(id: older, root: root) == photos)
        #expect(AiTaskUploadDisk.photos(id: newer, root: root).isEmpty)
    }

    @Test("Ignores directories without a readable record")
    func skipsHalfWrittenUploads() throws {
        let root = tempRoot()
        defer { try? FileManager.default.removeItem(at: root) }
        let id = UUID()
        try FileManager.default.createDirectory(
            at: AiTaskUploadDisk.directory(for: id, root: root), withIntermediateDirectories: true
        )
        try FileManager.default.createDirectory(
            at: root.appendingPathComponent("not-a-uuid"), withIntermediateDirectories: true
        )
        #expect(AiTaskUploadDisk.loadAll(root: root).isEmpty)
        #expect(AiTaskUploadDisk.photos(id: id, root: root).isEmpty)
    }

    @Test("The outbox takes over the meals of an older build under the key they went out with")
    func adoption() throws {
        let legacy = tempRoot()
        let disk = OutboxDisk(root: tempRoot())
        defer {
            try? FileManager.default.removeItem(at: legacy)
            disk.clear()
        }
        let waiting = UUID()
        let refused = UUID()
        try store(meal("Soup", queuedAt: 1000, photoCount: 1), photos: [Data([7])], id: waiting, root: legacy)
        try store(meal("Cake", queuedAt: 2000, retryable: false), photos: [], id: refused, root: legacy)

        disk.adoptMeals(from: legacy)

        let items = disk.loadAll()
        #expect(items.map(\.id) == [waiting.uuidString, refused.uuidString])
        #expect(items.map(\.key) == [waiting.uuidString, refused.uuidString])
        #expect(items.map(\.attempts) == [1, 1])
        #expect(items.first?.payload == .aiMeal(OutboxMeal(
            date: "2026-09-09", description: "Soup", mealType: "Lunch", eatenAt: "2026-09-09T10:00:00Z"
        )))
        #expect(items.first?.refusal == nil)
        #expect(items.last?.refusal?.code == AiTaskStore.failedCode)
        #expect(disk.photos(of: waiting.uuidString, count: 1) == [Data([7])])
        #expect(!FileManager.default.fileExists(atPath: legacy.path))
    }

    @Test("Only payload rejections are permanent")
    func retryability() {
        #expect(!AiTaskStore.isRetryable(APIError.badRequest("nope")))
        #expect(!AiTaskStore.isRetryable(APIError.serverError(422, nil)))
        #expect(AiTaskStore.isRetryable(APIError.serverError(429, nil)))
        #expect(AiTaskStore.isRetryable(APIError.serverError(503, nil)))
        #expect(AiTaskStore.isRetryable(APIError.networkError(URLError(.timedOut))))
        #expect(AiTaskStore.isRetryable(APIError.unauthorized))
        #expect(AiTaskStore.isRetryable(APIError.updateRequired(minVersion: "1.53.0")))
        #expect(AiTaskStore.isRetryable(CancellationError()))
    }
}
