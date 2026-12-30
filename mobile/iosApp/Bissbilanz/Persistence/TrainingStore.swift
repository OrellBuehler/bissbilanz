import Foundation
import SwiftData

/// The rows of the training module in the local store, shared by the repository, the sync
/// queue and the moves between Local mode and an account.
@MainActor
enum TrainingStore {
    /// When the whole history was read last; between two such reads a refresh covers the last
    /// `refreshDays` days. It is read again once a week, since an old workout can change on
    /// another device too.
    static let loadedKey = "training_history_loaded"
    static let refreshDays = 90
    static let historyInterval: TimeInterval = 7 * 86400

    static func forgetRefresh(_ defaults: UserDefaults = .standard) {
        defaults.removeObject(forKey: loadedKey)
    }

    static func rows(_ kind: TrainingKind, in context: ModelContext) -> [LocalTrainingDocument] {
        let kind = kind.rawValue
        let descriptor = FetchDescriptor<LocalTrainingDocument>(predicate: #Predicate { $0.kind == kind })
        do {
            return try context.fetch(descriptor)
        } catch {
            ErrorReporter.capture(error, context: ["operation": "TrainingStore.rows"])
            return []
        }
    }

    static func row(_ kind: TrainingKind, id: String, in context: ModelContext) -> LocalTrainingDocument? {
        let kind = kind.rawValue
        var descriptor = FetchDescriptor<LocalTrainingDocument>(
            predicate: #Predicate { $0.kind == kind && $0.id == id }
        )
        descriptor.fetchLimit = 1
        return (try? context.fetch(descriptor))?.first
    }

    static func upsert(_ session: TrainingSession, in context: ModelContext) {
        upsert(
            .session, id: session.id, date: session.date, startedAt: session.startedAt,
            jsonData: LocalStoreCoding.encode(session), in: context
        )
    }

    static func upsert(_ exercise: TrainingExercise, in context: ModelContext) {
        upsert(.exercise, id: exercise.id, jsonData: LocalStoreCoding.encode(exercise), in: context)
    }

    static func delete(_ kind: TrainingKind, id: String, in context: ModelContext) {
        if let row = row(kind, id: id, in: context) {
            context.delete(row)
        }
    }

    private static func upsert(
        _ kind: TrainingKind, id: String, date: String? = nil, startedAt: String? = nil, jsonData: Data,
        in context: ModelContext
    ) {
        if let row = row(kind, id: id, in: context) {
            row.update(date: date, startedAt: startedAt, jsonData: jsonData)
        } else {
            context.insert(
                LocalTrainingDocument(kind: kind, id: id, date: date, startedAt: startedAt, jsonData: jsonData)
            )
        }
    }
}

/// Reads and decodes the whole history off the main actor.
@ModelActor
actor TrainingReader {
    struct Contents: Sendable {
        /// Newest first, a running workout included.
        var sessions: [TrainingSession] = []
        var exercises: [TrainingExercise] = []
    }

    static func read(container: ModelContainer) async -> Contents {
        await Task.detached(priority: .userInitiated) {
            await TrainingReader(modelContainer: container).contents()
        }.value
    }

    func contents() -> Contents {
        do {
            let rows = try modelContext.fetch(FetchDescriptor<LocalTrainingDocument>(
                sortBy: [SortDescriptor(\.startedAt, order: .reverse)]
            ))
            return Contents(
                sessions: rows.filter { $0.kind == TrainingKind.session.rawValue }.compactMap { $0.toSession() },
                exercises: rows.filter { $0.kind == TrainingKind.exercise.rawValue }.compactMap { $0.toExercise() }
            )
        } catch {
            ErrorReporter.capture(error, context: ["operation": "TrainingReader.contents"])
            return Contents()
        }
    }
}
