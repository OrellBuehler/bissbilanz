import Foundation
import Observation
import SwiftData

/// Workouts and own exercises. A document is replaced as a whole under an id this device
/// chose, so there are no temp ids; the queue keeps only the newest write of each document.
/// A written document carries the version of this build, whatever the stored one said: by it a
/// later server knows which fields this build could not send, and keeps them.
@MainActor
@Observable
final class TrainingRepository {
    /// Newest first, a workout that runs on another device included; nil until they were read.
    private(set) var sessions: [TrainingSession]?
    /// Own exercises, archived ones included; nil until they were read.
    private(set) var exercises: [TrainingExercise]?
    /// The catalogue with the own exercises, in the language of the app; nil until it was read.
    private(set) var library: TrainingLibrary?

    private let context: ModelContext
    private let api: BissbilanzAPI
    private let appMode: AppModeManager
    private let syncManager: SyncManager
    private let weightRepository: WeightRepository
    private let defaults: UserDefaults
    /// Counts the writes, so a read that a write overtook is done again.
    @ObservationIgnored private var writes = 0
    /// The number of the last write of every row changed since the app was started.
    @ObservationIgnored private var lastWrites: [String: Int] = [:]

    init(
        context: ModelContext,
        api: BissbilanzAPI,
        appMode: AppModeManager,
        syncManager: SyncManager,
        weightRepository: WeightRepository,
        defaults: UserDefaults = .standard
    ) {
        self.context = context
        self.api = api
        self.appMode = appMode
        self.syncManager = syncManager
        self.weightRepository = weightRepository
        self.defaults = defaults
    }

    // MARK: - Reads

    func load() async {
        var contents: TrainingReader.Contents
        var before: Int
        repeat {
            before = writes
            contents = await TrainingReader.read(container: context.container)
        } while before != writes
        sessions = contents.sessions
        exercises = contents.exercises
        rebuildLibrary()
    }

    /// Reads the store unless that has happened already.
    func loadIfNeeded() async {
        if sessions == nil || exercises == nil { await load() }
    }

    /// Reads all a training screen shows: the store and the exercises shipped with the app.
    func prepare(language: String) async {
        await loadIfNeeded()
        guard library?.language != language else { return }
        do {
            let catalog = try await TrainingAssets.shared.catalog()
            library = TrainingLibrary(catalog: catalog, own: exercises ?? [], language: language)
        } catch {
            ErrorReporter.capture(error, context: ["operation": "TrainingRepository.prepare"])
        }
    }

    private func rebuildLibrary() {
        guard let library else { return }
        self.library = TrainingLibrary(catalog: library.catalog, own: exercises ?? [], language: library.language)
    }

    func session(id: String) -> TrainingSession? {
        sessions?.first { $0.id == id } ?? TrainingStore.row(.session, id: id, in: context)?.toSession()
    }

    /// The done sets of the newest finished workout with this exercise.
    func lastTime(_ exerciseId: String, except sessionId: String? = nil) -> TrainingLastTime? {
        sessions?.lazy.filter { $0.id != sessionId }.compactMap { $0.lastSets(of: exerciseId) }.first
    }

    /// The body weight on a day: the newest entry up to it.
    func bodyWeight(on date: String) -> Double? {
        weightRepository.latest(upTo: date)?.weightKg
    }

    // MARK: - Refresh (API → store)

    /// Training was just switched on, or on another device: nothing was read from the server yet.
    var isHistoryMissing: Bool {
        !appMode.isLocal && defaults.object(forKey: TrainingStore.loadedKey) == nil
    }

    /// All workouts the first time and once a week, the last 90 days otherwise, and the own
    /// exercises. In Local mode iCloud brings the changes of other devices into the store, which
    /// is read again.
    func refresh() async throws {
        guard !appMode.isLocal else {
            if sessions != nil { await load() }
            return
        }
        let now = AppClock.now
        let read = defaults.object(forKey: TrainingStore.loadedKey) as? Date
        let isRecent = read.map { now.timeIntervalSince($0) < TrainingStore.historyInterval } ?? false
        let from = isRecent ? DateFormatting.isoDay(daysBefore: TrainingStore.refreshDays) : nil
        // A write that was sent while the server was asked has left the queue, but its answer
        // does not have it yet.
        let before = writes
        let queued = syncManager.pendingAffectedIds(table: TrainingKind.session.queueTable)
            .union(syncManager.pendingAffectedIds(table: TrainingKind.exercise.queueTable))
        let fetchedSessions = try await api.trainingSessions(from: from)
        let fetchedExercises = try await api.trainingExercises()
        guard !appMode.isLocal else { return }
        let changed = queued.union(lastWrites.filter { $0.value > before }.keys)
        replaceRows(
            .session, with: fetchedSessions, except: changed,
            isInWindow: { date in from.map { (date ?? "") >= $0 } ?? true }
        ) {
            TrainingStore.upsert($0, in: context)
        }
        replaceRows(.exercise, with: fetchedExercises, except: changed) {
            TrainingStore.upsert($0, in: context)
        }
        save()
        if from == nil { defaults.set(now, forKey: TrainingStore.loadedKey) }
        await load()
    }

    /// Rows with a change that was not uploaded survive, the ones the server refused included:
    /// the copy on this device may be the only one.
    private func replaceRows<Document: Identifiable & Decodable & Equatable>(
        _ kind: TrainingKind,
        with documents: [Document],
        except changed: Set<String>,
        isInWindow: (String?) -> Bool = { _ in true },
        store: (Document) -> Void
    ) where Document.ID == String {
        let unsynced = syncManager.unsyncedIds(table: kind.queueTable).union(changed)
        let serverIds = Set(documents.map(\.id))
        var stored: [String: Data] = [:]
        for row in TrainingStore.rows(kind, in: context) {
            if unsynced.contains(row.id) || serverIds.contains(row.id) || !isInWindow(row.date) {
                stored[row.id] = row.jsonData
            } else {
                context.delete(row)
            }
        }
        for document in documents where !unsynced.contains(document.id) {
            let known = stored[document.id].flatMap { LocalStoreCoding.decode(Document.self, from: $0) }
            if known != document { store(document) }
        }
    }

    // MARK: - Writes

    /// Stores a workout and queues it as a whole; an older write of it still waiting is dropped.
    /// False when it could not be written to the disk.
    @discardableResult
    func save(_ session: TrainingSession) -> Bool {
        var stored = session
        stored.updatedAt = WorkoutInstant.string(WorkoutInstant.millis(AppClock.now))
        stored.doc.schemaVersion = TrainingValue.schemaVersion
        TrainingStore.upsert(stored, in: context)
        let isStored = save(writing: stored.id)
        if var known = sessions {
            known.removeAll { $0.id == stored.id }
            known.insert(stored, at: known.firstIndex { $0.startedAt < stored.startedAt } ?? known.count)
            sessions = known
        }
        let body = LocalStoreCoding.encode(TrainingSessionBody(stored))
        syncManager.enqueueDocument(.upsertTraining(kind: .session, id: stored.id, body: body))
        return isStored
    }

    /// Applies `events` to a workout of the past and works out its results again.
    func edit(sessionId: String, _ events: [WorkoutEvent]) {
        guard let session = session(id: sessionId) else { return }
        save(TrainingResults.applied(to: session.applying(events)))
    }

    func deleteSession(id: String) {
        TrainingStore.delete(.session, id: id, in: context)
        save(writing: id)
        sessions?.removeAll { $0.id == id }
        syncManager.enqueueDocument(.deleteTraining(kind: .session, id: id))
    }

    /// Uploads the queue; false when it still holds a change to this workout after ten seconds.
    func deliver(sessionId: String) async -> Bool {
        Task { await syncManager.drainPendingQueue() }
        let limit = ContinuousClock.now.advanced(by: .seconds(10))
        repeat {
            try? await Task.sleep(for: .milliseconds(100))
        } while syncManager.isSyncing && isUnsent(sessionId) && ContinuousClock.now < limit
        return !isUnsent(sessionId)
    }

    private func isUnsent(_ sessionId: String) -> Bool {
        syncManager.unsyncedIds(table: TrainingKind.session.queueTable).contains(sessionId)
    }

    func save(_ exercise: TrainingExercise) {
        var stored = exercise
        stored.updatedAt = WorkoutInstant.string(WorkoutInstant.millis(AppClock.now))
        stored.doc.schemaVersion = TrainingValue.schemaVersion
        TrainingStore.upsert(stored, in: context)
        save(writing: stored.id)
        if let index = exercises?.firstIndex(where: { $0.id == stored.id }) {
            exercises?[index] = stored
        } else {
            exercises?.append(stored)
        }
        rebuildLibrary()
        let body = LocalStoreCoding.encode(TrainingExerciseBody(stored))
        syncManager.enqueueDocument(.upsertTraining(kind: .exercise, id: stored.id, body: body))
    }

    /// Everything in memory belongs to the account that just went.
    func reset() {
        writes += 1
        sessions = nil
        exercises = nil
        library = nil
    }

    @discardableResult
    private func save(writing id: String? = nil) -> Bool {
        writes += 1
        if let id { lastWrites[id] = writes }
        return context.saveReportingFailure("TrainingRepository.save")
    }
}
