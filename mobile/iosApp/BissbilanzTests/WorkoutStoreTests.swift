@testable import Bissbilanz
import Foundation
import Testing

/// The running workout must survive a killed app, a full disk and being forgotten.
@Suite("Running workout")
@MainActor
struct WorkoutStoreTests {
    private let harness: RepositoryHarness
    private let repository: TrainingRepository
    private let file: WorkoutDraftFile

    init() throws {
        harness = try RepositoryHarness()
        repository = harness.trainingRepository
        file = WorkoutDraftFile(directory: FileManager.default.temporaryDirectory
            .appendingPathComponent("WorkoutStoreTests-\(UUID().uuidString)", isDirectory: true))
    }

    /// A new launch: nothing but the files is left of the one before.
    private func store() -> WorkoutStore {
        WorkoutStore(repository: repository, file: file)
    }

    private static func squat() -> TrainingItem {
        TrainingSamples.item(sets: ["a1", "a2"].map { TrainingSamples.set($0, status: TrainingValue.Status.open) })
    }

    private static func done(_ setId: String) -> WorkoutEvent {
        .done(setId: setId, needsWeight: true, effortPrompt: .never, remote: false)
    }

    /// A workout whose first set was done `hours` ago, as an app killed right after leaves it.
    private func abandon(hoursAgo hours: Double, done: Bool = true) throws -> WorkoutState {
        let at = WorkoutInstant.millis(Date().addingTimeInterval(-hours * 3600))
        var state = WorkoutState.new(at: at - 600_000, date: "2026-03-02", bodyWeightKg: nil, name: nil, items: [Self.squat()])
        if done { state = state.apply(Self.done("a1"), at: at) }
        try file.write(WorkoutDraft(state: state))
        return state
    }

    @Test("A killed app goes on where it was")
    func survivesAKill() throws {
        try harness.context.insert(LocalWeightEntry(entry: harness.weight(id: "w", date: "2026-03-01", kg: 80)))
        try harness.context.save()
        let first = store()
        first.start(name: "Legs", items: [Self.squat()])
        #expect(first.dispatch(Self.done("a1")))
        first.setNotes("Left knee fine")

        let second = store()

        #expect(second.workout == first.workout)
        #expect(second.workout?.doc.notes == "Left knee fine")
        #expect(second.workout?.doc.bodyWeightKg == 80)
        #expect(second.workout?.rest != nil, "the rest goes on from its end, not from a counter")
    }

    @Test("Starting while a workout runs keeps the running one")
    func startsOnce() {
        let store = store()
        store.start(name: "Legs", items: [Self.squat()])
        let running = store.workout
        store.start(name: "Push")
        #expect(store.workout == running)
    }

    @Test("Finishing stores the workout with its results and clears the draft")
    func finishes() throws {
        let store = store()
        store.start(items: [Self.squat()])
        store.dispatch(Self.done("a1"))

        let session = try #require(store.finish())

        #expect(session.endedAt != nil)
        #expect(session.doneSets.count == 1)
        #expect(repository.session(id: session.id)?.doc == session.doc)
        #expect(store.workout == nil)
        #expect(file.read() == nil)
    }

    @Test("A draft that cannot be written stays in memory and says so")
    func fullDisk() throws {
        let blocked = FileManager.default.temporaryDirectory.appendingPathComponent("blocked-\(UUID().uuidString)")
        try Data("a file where the folder should be".utf8).write(to: blocked)
        defer { try? FileManager.default.removeItem(at: blocked) }
        let store = WorkoutStore(repository: repository, file: WorkoutDraftFile(directory: blocked))

        store.start(items: [Self.squat()])

        #expect(store.isUnsaved)
        #expect(store.workout != nil)
    }

    @Test("An unreadable draft is put aside, not deleted")
    func unreadableDraft() throws {
        try FileManager.default.createDirectory(at: file.directory, withIntermediateDirectories: true)
        try Data("{\"state\":".utf8).write(to: file.directory.appendingPathComponent("workout.json"))

        #expect(store().workout == nil)

        let left = try FileManager.default.contentsOfDirectory(atPath: file.directory.path)
        #expect(left.count == 1)
        #expect(left.first?.hasPrefix("unreadable-") == true)
    }

    @Test("A copy goes to the server at most every five minutes, an empty workout never")
    func uploads() {
        let store = store()
        store.start()
        store.upload()
        #expect(harness.syncManager.queuedRows().isEmpty)

        store.dispatch(.addItem(Self.squat()))
        store.upload()
        store.dispatch(Self.done("a1"))
        store.upload()

        #expect(harness.syncManager.queuedRows().map(\.type) == ["upsert_training"])
        #expect(repository.session(id: store.workout?.id ?? "")?.doneSets.isEmpty == true)
    }

    @Test("A workout that was emptied replaces its fuller copy on the server")
    func uploadsAnEmptiedWorkout() throws {
        let state = WorkoutState.new(
            at: WorkoutInstant.millis(Date()), date: "2026-03-02", bodyWeightKg: nil, name: nil, items: []
        )
        try file.write(WorkoutDraft(state: state, uploadedAt: 1))

        store().upload()

        #expect(repository.session(id: state.id)?.doc.items.isEmpty == true)
        #expect(harness.syncManager.queuedRows().map(\.type) == ["upsert_training"])
    }

    @Test("Discarding deletes the server's copy only when there is one")
    func discards() {
        let store = store()
        store.start(items: [Self.squat()])
        store.discard()
        #expect(store.workout == nil)
        #expect(harness.syncManager.queuedRows().isEmpty)

        store.start(items: [Self.squat()])
        store.upload()
        store.discard()
        #expect(harness.syncManager.queuedRows().map(\.type) == ["delete_training"])
    }

    @Test("A workout forgotten for a day ends at its last set")
    func forgotten() throws {
        let state = try abandon(hoursAgo: 25)

        store().closeForgotten()

        let session = try #require(repository.session(id: state.id))
        #expect(session.endedAt == state.doc.items.first?.sets.first?.doneAt)
        #expect(file.read() == nil)
    }

    @Test("A forgotten workout without a set is dropped, and a recent one left alone")
    func forgottenWithoutSets() throws {
        let empty = try abandon(hoursAgo: 25, done: false)
        store().closeForgotten()
        #expect(file.read() == nil)
        #expect(repository.session(id: empty.id) == nil)

        _ = try abandon(hoursAgo: 3)
        store().closeForgotten()
        #expect(file.read() != nil)
    }

    @Test("Signing out wipes the draft and what was put aside")
    func wipes() throws {
        let store = store()
        store.start(items: [Self.squat()])
        try Data("{}".utf8).write(to: file.directory.appendingPathComponent("unreadable-1.json"))

        store.wipe()

        #expect(store.workout == nil)
        #expect(!FileManager.default.fileExists(atPath: file.directory.path))
    }
}
