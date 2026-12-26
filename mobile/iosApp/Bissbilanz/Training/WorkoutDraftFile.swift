import Foundation

struct WorkoutDraft: Codable, Equatable, Sendable {
    var state: WorkoutState
    /// When it was last sent to the server, in epoch milliseconds.
    var uploadedAt: Int64?
    /// The `rev` of that copy, nil until it is stored. Another one there is a change made elsewhere.
    var uploadedRev: Int?
}

/// The running workout on disk, replaced as a whole on every tap. An unreadable one is put
/// aside under another name, never deleted: it may hold an hour of sets.
struct WorkoutDraftFile: Sendable {
    let directory: URL

    private var url: URL {
        directory.appendingPathComponent("workout.json")
    }

    /// In the App Group, where the widgets and the watch bridge can read it too.
    static func standard() -> WorkoutDraftFile {
        let container = FileManager.default.containerURL(
            forSecurityApplicationGroupIdentifier: WidgetSnapshotStore.appGroupId
        ) ?? URL.applicationSupportDirectory
        return WorkoutDraftFile(directory: container.appendingPathComponent("Workout", isDirectory: true))
    }

    func read() -> WorkoutDraft? {
        guard FileManager.default.fileExists(atPath: url.path) else { return nil }
        do {
            return try JSONDecoder().decode(WorkoutDraft.self, from: Data(contentsOf: url))
        } catch {
            ErrorReporter.capture(error, context: ["operation": "WorkoutDraftFile.read"])
            // A file that could not be opened (a device still locked) stays where it is.
            if error is DecodingError { putAside() }
            return nil
        }
    }

    func write(_ draft: WorkoutDraft) throws {
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        try JSONEncoder().encode(draft).write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

    func delete() {
        remove(url)
    }

    /// Unreadable copies included.
    func wipe() {
        remove(directory)
    }

    private func putAside() {
        let copy = directory.appendingPathComponent("unreadable-\(UUID().uuidString).json")
        do {
            try FileManager.default.moveItem(at: url, to: copy)
        } catch {
            ErrorReporter.capture(error, context: ["operation": "WorkoutDraftFile.putAside"])
        }
    }

    private func remove(_ url: URL) {
        guard FileManager.default.fileExists(atPath: url.path) else { return }
        do {
            try FileManager.default.removeItem(at: url)
        } catch {
            ErrorReporter.capture(error, context: ["operation": "WorkoutDraftFile.remove"])
        }
    }
}
