import Foundation
import Observation
import SwiftData

/// Workouts and own exercises. A document is replaced as a whole under an id this device
/// chose, so there are no temp ids; the queue keeps only the newest write of each document.
@MainActor
@Observable
final class TrainingRepository {
    /// Newest first, a workout that runs on another device included; nil until they were read.
    private(set) var sessions: [TrainingSession]?
    /// Own exercises, archived ones included; nil until they were read.
    private(set) var exercises: [TrainingExercise]?

    private let context: ModelContext
    private let api: BissbilanzAPI
    private let appMode: AppModeManager
    private let syncManager: SyncManager
    private let weightRepository: WeightRepository
    private let defaults: UserDefaults
    /// Counts the writes, so a read that a write overtook is done again.
    @ObservationIgnored private var writes = 0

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
    }

    /// Reads the store unless that has happened already.
    func loadIfNeeded() async {
        if sessions == nil || exercises == nil { await load() }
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

    /// All workouts the first time, the last 90 days after that, and the own exercises.
    func refresh() async throws {
        guard !appMode.isLocal else { return }
        let from = defaults.bool(forKey: TrainingStore.loadedKey)
            ? DateFormatting.isoDay(daysBefore: TrainingStore.refreshDays) : nil
        let fetchedSessions = try await api.trainingSessions(from: from)
        let fetchedExercises = try await api.trainingExercises()
        guard !appMode.isLocal else { return }
        replaceRows(.session, with: fetchedSessions, isInWindow: { date in from.map { (date ?? "") >= $0 } ?? true }) {
            TrainingStore.upsert($0, in: context)
        }
        replaceRows(.exercise, with: fetchedExercises) { TrainingStore.upsert($0, in: context) }
        save()
        defaults.set(true, forKey: TrainingStore.loadedKey)
        await load()
    }

    /// Rows with a change that was not uploaded survive, the ones the server refused included:
    /// the copy on this device may be the only one.
    private func replaceRows<Document: Identifiable & Decodable & Equatable>(
        _ kind: TrainingKind,
        with documents: [Document],
        isInWindow: (String?) -> Bool = { _ in true },
        store: (Document) -> Void
    ) where Document.ID == String {
        let unsynced = syncManager.unsyncedDocumentIds(table: kind.queueTable)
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
    func save(_ session: TrainingSession) {
        var stored = session
        stored.updatedAt = WorkoutInstant.string(WorkoutInstant.millis(AppClock.now))
        TrainingStore.upsert(stored, in: context)
        save()
        if var known = sessions {
            known.removeAll { $0.id == stored.id }
            known.insert(stored, at: known.firstIndex { $0.startedAt < stored.startedAt } ?? known.count)
            sessions = known
        }
        let body = LocalStoreCoding.encode(TrainingSessionBody(stored))
        syncManager.enqueueDocument(.upsertTraining(kind: .session, id: stored.id, body: body))
    }

    func deleteSession(id: String) {
        TrainingStore.delete(.session, id: id, in: context)
        save()
        sessions?.removeAll { $0.id == id }
        syncManager.enqueueDocument(.deleteTraining(kind: .session, id: id))
    }

    func save(_ exercise: TrainingExercise) {
        var stored = exercise
        stored.updatedAt = WorkoutInstant.string(WorkoutInstant.millis(AppClock.now))
        TrainingStore.upsert(stored, in: context)
        save()
        if let index = exercises?.firstIndex(where: { $0.id == stored.id }) {
            exercises?[index] = stored
        } else {
            exercises?.append(stored)
        }
        let body = LocalStoreCoding.encode(TrainingExerciseBody(stored))
        syncManager.enqueueDocument(.upsertTraining(kind: .exercise, id: stored.id, body: body))
    }

    /// Everything in memory belongs to the account that just went.
    func reset() {
        writes += 1
        sessions = nil
        exercises = nil
    }

    private func save() {
        writes += 1
        context.saveReportingFailure("TrainingRepository.save")
    }
}
