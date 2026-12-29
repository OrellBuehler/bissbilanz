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

    /// A workout whose copy was sent; the server answers with what other devices left of it.
    private func abandonSent(hoursAgo hours: Double, left: (TrainingSession) -> [TrainingSession]) throws -> WorkoutState {
        let state = try abandon(hoursAgo: hours)
        try file.write(WorkoutDraft(state: state, uploadedAt: 1, uploadedRev: state.doc.rev))
        try harness.stub("GET", "/api/training/sessions", json: TrainingSamples.page(left(state.session)))
        harness.stub("GET", "/api/training/exercises", json: #"{"exercises": []}"#)
        return state
    }

    private nonisolated static func corrected(_ session: TrainingSession) -> [TrainingSession] {
        var session = session
        session.doc.rev += 1
        return [session]
    }

    @Test("What another device did to a forgotten workout wins", arguments: [3.0, 25.0])
    func overtaken(hours: Double) async throws {
        _ = try abandonSent(hoursAgo: hours) { _ in [] }
        await store().closeForgotten()
        #expect(file.read() == nil)

        let state = try abandonSent(hoursAgo: hours, left: { Self.corrected($0) })
        await store().closeForgotten()
        #expect(file.read() == nil)
        #expect(repository.session(id: state.id)?.doc.rev == state.doc.rev + 1)
        #expect(harness.syncManager.queuedRows().isEmpty)
    }

    @Test("A forgotten workout nobody else touched ends as usual")
    func forgottenAndSent() async throws {
        _ = try abandonSent(hoursAgo: 3) { [$0] }
        await store().closeForgotten()
        #expect(file.read() != nil)

        let state = try abandonSent(hoursAgo: 25) { [$0] }
        await store().closeForgotten()
        #expect(file.read() == nil)
        #expect(repository.session(id: state.id)?.endedAt != nil)
    }

    @Test("Without an answer from the server a workout it knows stays open")
    func forgottenOffline() async throws {
        _ = try abandonSent(hoursAgo: 25) { _ in [] }
        harness.stubError("GET", "/api/training/sessions", code: .notConnectedToInternet)

        await store().closeForgotten()

        #expect(file.read() != nil)
        #expect(harness.syncManager.queuedRows().isEmpty)
    }

    /// Does the second set at the time of the first one, so the copy that was sent lacks it.
    private func addUnsentSet() throws {
        var draft = try #require(file.read())
        let doneAt = try #require(draft.state.lastDoneAt)
        draft.state = draft.state.apply(Self.done("a2"), at: doneAt)
        try file.write(draft)
    }

    @Test("The sets of a quiet workout are sent once the server said that nobody changed it")
    func sendsQuietSets() async throws {
        let state = try abandonSent(hoursAgo: 3) { [$0] }
        try addUnsentSet()
        let store = store()

        store.upload()
        #expect(harness.syncManager.queuedRows().isEmpty)

        await store.closeForgotten()
        #expect(repository.session(id: state.id)?.doneSets.count == 2)
        #expect(harness.syncManager.queuedRows().map(\.type) == ["upsert_training"])
        #expect(store.workout != nil)
    }

    @Test("Ending a forgotten workout by hand asks the server first")
    func endsByHand() async throws {
        let corrected = try abandonSent(hoursAgo: 3) { Self.corrected($0) }
        #expect(await store().finishForgotten())
        #expect(file.read() == nil)
        #expect(repository.session(id: corrected.id)?.doc.rev == corrected.doc.rev + 1)
        #expect(harness.syncManager.queuedRows().isEmpty)

        let state = try abandonSent(hoursAgo: 3) { [$0] }
        harness.stubError("GET", "/api/training/sessions", code: .notConnectedToInternet)
        #expect(await store().finishForgotten() == false)
        #expect(file.read() != nil)
        #expect(harness.syncManager.queuedRows().isEmpty)

        try harness.stub("GET", "/api/training/sessions", json: TrainingSamples.page([state.session]))
        #expect(await store().finishForgotten())
        #expect(file.read() == nil)
        #expect(repository.session(id: state.id)?.endedAt == state.suggestedEnd)
    }

    @Test("Signing out writes nothing over a quiet workout without an answer from the server")
    func handsOverOffline() async throws {
        _ = try abandonSent(hoursAgo: 3) { [$0] }
        harness.stubError("GET", "/api/training/sessions", code: .notConnectedToInternet)
        #expect(await store().handOver())

        try addUnsentSet()
        #expect(await store().handOver() == false)
        #expect(harness.syncManager.queuedRows().isEmpty)
    }

    @Test("Before signing out the workout is sent as it is now")
    func handsOver() async {
        let store = store()
        #expect(await store.handOver())

        store.start(items: [Self.squat()])
        store.upload()
        store.dispatch(Self.done("a1"))
        let id = store.workout?.id ?? ""
        harness.connectivity.isOnline = false
        #expect(await store.handOver() == false)
        #expect(repository.session(id: id)?.doneSets.count == 1)

        harness.connectivity.isOnline = true
        harness.stub("PUT", "/api/training/sessions/\(id)")
        #expect(await store.handOver())
        #expect(file.read()?.uploadedRev == store.workout?.doc.rev)
    }

    @Test("A workout forgotten for a day ends at its last set")
    func forgotten() async throws {
        let state = try abandon(hoursAgo: 25)

        await store().closeForgotten()

        let session = try #require(repository.session(id: state.id))
        #expect(session.endedAt == state.doc.items.first?.sets.first?.doneAt)
        #expect(file.read() == nil)
    }

    @Test("A forgotten workout without a set is dropped, and a recent one left alone")
    func forgottenWithoutSets() async throws {
        let empty = try abandon(hoursAgo: 25, done: false)
        await store().closeForgotten()
        #expect(file.read() == nil)
        #expect(repository.session(id: empty.id) == nil)

        _ = try abandon(hoursAgo: 3)
        await store().closeForgotten()
        #expect(file.read() != nil)
    }

    @MainActor
    private final class Told {
        var states: [WorkoutState?] = []
    }

    @Test("Every change is told, and that no workout runs any more")
    func tellsChanges() {
        let told = Told()
        let store = WorkoutStore(repository: repository, file: file) { told.states.append($0) }

        store.start(items: [Self.squat()])
        store.dispatch(Self.done("a1"))
        #expect(told.states.count == 2)
        #expect(told.states.last??.rest != nil)
        store.dispatch(Self.done("a1"))
        #expect(told.states.count == 2, "a tap that was ignored changes nothing")

        store.finish()
        #expect(told.states.count == 3)
        #expect(told.states.last == .some(nil))
        store.start()
        store.discard()
        #expect(told.states.last == .some(nil))
        store.start()
        store.wipe()
        #expect(told.states.count == 7)
        #expect(told.states.last == .some(nil))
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
