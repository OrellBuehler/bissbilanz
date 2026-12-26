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

    var workout: WorkoutState? {
        draft?.state
    }

    init(repository: TrainingRepository, file: WorkoutDraftFile = .standard()) {
        self.repository = repository
        self.file = file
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
    func upload(force: Bool = false) {
        guard var running = draft, !running.state.doc.items.isEmpty || running.uploadedAt != nil else { return }
        let now = Self.now
        if !force, let sent = running.uploadedAt, now >= sent, now - sent < Self.uploadEvery { return }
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
        guard let id = draft?.state.id else { return true }
        upload(force: true)
        return await repository.deliver(sessionId: id)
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

    /// Ends the workout nobody finished at its last set, or drops it when none is done.
    func finishForgotten() {
        guard let workout else { return }
        if workout.lastDoneAt == nil { discard() } else { finish(at: workout.suggestedEnd) }
    }

    /// Finishes a workout nobody has touched for a day. Once other devices may change the copy
    /// that was sent, theirs wins; without an answer from the server nothing is closed.
    func closeForgotten() async {
        guard let found = quiet else { return }
        if found.uploadedAt != nil {
            guard await (try? repository.refresh()) != nil else { return }
        }
        guard let running = quiet else { return }
        if isOvertaken(running) {
            forget()
        } else if running.state.quiet(at: Self.now) >= Self.finishAfter {
            finishForgotten()
        }
    }

    private var quiet: WorkoutDraft? {
        draft.flatMap { $0.state.quiet(at: Self.now) >= Self.forgottenAfter ? $0 : nil }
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
    }

    private func forget() {
        draft = nil
        isUnsaved = false
        file.delete()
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
