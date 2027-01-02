import Foundation
import Observation

/// The running workout of this device. Every tap goes through `WorkoutState.apply` and is
/// written to `file` as a whole before the next one, so an app that is killed loses nothing;
/// the server gets a copy now and then, and the finished workout goes through the repository
/// like any other write.
@MainActor
@Observable
final class WorkoutStore {
    /// While a workout runs, the server gets a copy at most this often.
    private nonisolated static let uploadEvery: Int64 = 5 * 60 * 1000
    /// After this long without a set the app asks whether the workout still runs.
    nonisolated static let forgottenAfter: Int64 = 2 * 60 * 60 * 1000
    /// After this long it finishes the workout itself, with the time of the last set.
    private nonisolated static let finishAfter: Int64 = 24 * 60 * 60 * 1000

    private var draft: WorkoutDraft?
    /// True while the last tap could not be written: the workout then lives in memory only.
    private(set) var isUnsaved = false

    private let file: WorkoutDraftFile
    private let repository: TrainingRepository
    /// Runs after every change with the workout as it is now, nil when none runs any more.
    private let onChange: @MainActor (WorkoutState?) -> Void

    var workout: WorkoutState? {
        draft?.state
    }

    init(
        repository: TrainingRepository, file: WorkoutDraftFile = .standard(),
        onChange: @escaping @MainActor (WorkoutState?) -> Void = { _ in }
    ) {
        self.repository = repository
        self.file = file
        self.onChange = onChange
        draft = file.read()
    }

    /// Reads the file again when it could not be opened at launch, before the first unlock.
    func reload() {
        if draft == nil { draft = file.read() }
    }

    private static var now: Int64 {
        WorkoutInstant.millis(AppClock.now)
    }

    private func store(_ next: WorkoutDraft) {
        draft = next
        do {
            try file.write(next)
            isUnsaved = false
        } catch {
            if !isUnsaved { ErrorReporter.capture(error, context: ["operation": "WorkoutStore.store"]) }
            isUnsaved = true
        }
        onChange(next.state)
    }

    /// Starts a workout unless one already runs.
    func start(name: String? = nil, items: [TrainingItem] = []) {
        guard draft == nil else { return }
        let date = DateFormatting.isoString(from: AppClock.now)
        store(WorkoutDraft(state: .new(
            at: Self.now, date: date, bodyWeightKg: repository.bodyWeight(on: date), name: name, items: items
        )))
    }

    /// Applies one tap; false when it was ignored.
    @discardableResult
    func dispatch(_ event: WorkoutEvent) -> Bool {
        guard var running = draft else { return false }
        let before = running.state
        running.state = before.apply(event, at: Self.now)
        guard running.state != before else { return false }
        store(running)
        return running.state.doc.rev != before.doc.rev
    }

    func setNotes(_ notes: String?) {
        guard var running = draft, running.state.doc.notes != notes else { return }
        running.state.doc.notes = notes
        running.state.doc.rev += 1
        store(running)
    }

    /// Closes holds and rests that are over; true when a hold just completed its set.
    @discardableResult
    func settle() -> Bool {
        guard var running = draft else { return false }
        let before = running.state
        running.state = before.settled(at: Self.now)
        guard running.state != before else { return false }
        store(running)
        return running.state.doc.rev != before.doc.rev
    }

    /// Sends a copy of the running workout, for the case that this device never comes back.
    func upload() {
        guard let running = draft else { return }
        let now = Self.now
        if let sent = running.uploadedAt {
            if isQuiet(running) || (now >= sent && now - sent < Self.uploadEvery) { return }
        }
        uploadCopy()
    }

    /// Does not look at what the server has: `askServer` comes first once others may change it.
    private func uploadCopy() {
        guard var running = draft, !running.isBlank, !running.isSent else { return }
        let now = Self.now
        running.uploadedAt = now
        running.uploadedRev = nil
        store(running)
        guard repository.save(running.state.session) else { return }
        running.uploadedRev = running.state.doc.rev
        store(running)
    }

    /// Sends the running workout as it is now, before the user signs out, and waits for it. False
    /// when the server does not have it: its last sets are then on this device only.
    func handOver() async -> Bool {
        let asked = await askServer()
        guard let found = draft, !found.isBlank else { return true }
        if asked { uploadCopy() }
        let isDelivered = await repository.deliver(sessionId: found.state.id)
        guard let running = draft else { return true }
        return isDelivered && running.isSent
    }

    /// Ends the workout and stores it; the running copy goes only once that has worked.
    @discardableResult
    func finish(at end: String? = nil) -> TrainingSession? {
        guard let running = draft else { return nil }
        let session = TrainingResults.applied(to: running.state.apply(.finish(at: end), at: Self.now).session)
        guard repository.save(session) else {
            isUnsaved = true
            return nil
        }
        forget()
        return session
    }

    func discard() {
        guard let running = draft else { return }
        forget()
        if running.uploadedAt != nil { repository.deleteSession(id: running.state.id) }
    }

    /// The user ends a forgotten workout; false when it stays because the server did not answer.
    func finishForgotten() async -> Bool {
        guard await askServer() else { return false }
        endAtLastSet()
        return true
    }

    /// Finishes a workout nobody has touched for a day; one without a set is dropped. Before that
    /// its last sets are sent, unless the server has them or does not answer.
    func closeForgotten() async {
        guard quiet != nil, await askServer(), let running = quiet else { return }
        if running.state.quiet(at: Self.now) >= Self.finishAfter {
            endAtLastSet()
        } else if running.uploadedAt != nil {
            uploadCopy()
        }
    }

    /// Ends the workout at its last set, or drops it when none is done.
    private func endAtLastSet() {
        guard let workout else { return }
        if workout.lastDoneAt == nil { discard() } else { finish(at: workout.suggestedEnd) }
    }

    /// What other devices did to the copy of a quiet workout wins: the one here is then dropped.
    /// False when the server did not answer, so that nothing may be written over that copy.
    private func askServer() async -> Bool {
        guard quiet?.uploadedAt != nil else { return true }
        guard await (try? repository.refresh()) != nil else { return false }
        if let running = quiet, isOvertaken(running) { forget() }
        return true
    }

    /// Quiet for so long that other devices may correct or delete the copy that was sent.
    private func isQuiet(_ running: WorkoutDraft) -> Bool {
        running.state.quiet(at: Self.now) >= Self.forgottenAfter
    }

    private var quiet: WorkoutDraft? {
        draft.flatMap { isQuiet($0) ? $0 : nil }
    }

    /// The copy that was sent has been deleted or corrected on another device since.
    private func isOvertaken(_ running: WorkoutDraft) -> Bool {
        guard let sent = running.uploadedRev else { return false }
        return repository.session(id: running.state.id)?.doc.rev != sent
    }

    /// Everything on this device belongs to whoever just signed out.
    func wipe() {
        draft = nil
        isUnsaved = false
        file.wipe()
        onChange(nil)
    }

    private func forget() {
        draft = nil
        isUnsaved = false
        file.delete()
        onChange(nil)
    }
}

private extension WorkoutDraft {
    /// Nothing in it, and no copy on the server either.
    var isBlank: Bool {
        state.doc.items.isEmpty && uploadedAt == nil
    }

    /// The copy that was sent holds everything.
    var isSent: Bool {
        uploadedRev == state.doc.rev
    }
}

extension TrainingSession {
    /// Still running, here or on another device. A copy without news for some hours is a
    /// workout that was never finished and opens like any past one.
    func isLive(at now: Date) -> Bool {
        endedAt == nil
            && WorkoutInstant.millis(now) - WorkoutInstant.millis(updatedAt ?? startedAt) < WorkoutStore.forgottenAfter
    }
}
