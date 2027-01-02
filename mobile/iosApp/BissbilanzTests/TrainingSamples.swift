@testable import Bissbilanz
import Foundation

enum TrainingSamples {
    static func set(_ id: String, status: String = TrainingValue.Status.done) -> TrainingSet {
        let done = status == TrainingValue.Status.done
        return TrainingSet(
            id: id, kind: TrainingValue.Kind.work, actual: TrainingSetActual(kg: 80, reps: 8), status: status,
            doneAt: done ? "2026-03-02T17:05:00.000Z" : nil
        )
    }

    static func item(_ id: String = "i1", sets: [TrainingSet] = [set("a1")]) -> TrainingItem {
        TrainingItem(
            id: id, exerciseId: "barbell-back-squat", name: "Back squat", mode: TrainingValue.Mode.reps,
            perSide: false, restSec: 120, sets: sets
        )
    }

    static func session(
        id: String, date: String = "2026-03-02", rev: Int = 1, items: [TrainingItem] = [item()]
    ) -> TrainingSession {
        TrainingSession(
            id: id, date: date, startedAt: "\(date)T17:00:00.000Z", endedAt: "\(date)T18:00:00.000Z",
            doc: TrainingSessionDoc(rev: rev, activity: TrainingValue.strength, items: items)
        )
    }

    static let exercise = TrainingExercise(
        id: "own-1", name: "Ring row", archived: false,
        doc: TrainingExerciseDoc(
            equipment: "other", mode: TrainingValue.Mode.reps, perSide: false, contributions: ["lats": 1],
            alsoInvolved: [], weightStepKg: nil
        )
    )

    static func page(_ sessions: [TrainingSession], next: String? = nil) throws -> String {
        let rows = try String(decoding: JSONEncoder().encode(sessions), as: UTF8.self)
        return "{\"sessions\": \(rows), \"nextBefore\": \(next.map { "\"\($0)\"" } ?? "null")}"
    }
}
