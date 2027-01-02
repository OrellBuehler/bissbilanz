import Foundation

/// The documents of the training module as the server stores them (`/api/training`). A document
/// is written as a whole under the id the client chose. Values the server may add to later
/// (`mode`, `kind`, `status`, `source`, …) stay strings, so an unknown one never drops a workout.
struct TrainingSession: Codable, Equatable, Identifiable, Sendable {
    let id: String
    var date: String
    var startedAt: String
    /// nil while the workout runs.
    var endedAt: String?
    var netKcal: Int?
    var doc: TrainingSessionDoc
    var createdAt: String?
    var updatedAt: String?
}

struct TrainingSessionDoc: Codable, Equatable, Sendable {
    var schemaVersion: Int = TrainingValue.schemaVersion
    var rev: Int = 0
    var name: String?
    var planId: String?
    var planDayId: String?
    var bodyWeightKg: Double?
    var readiness: Int?
    var origin: String = "logged"
    var activity: String
    var cardio: TrainingCardioMinutes?
    var recordedBy: String?
    var distanceM: Double?
    var workoutEffort: Double?
    var heart: TrainingHeart?
    var notes: String?
    var items: [TrainingItem] = []
    var energy: TrainingEnergy?
    var linkedWorkout: TrainingLinkedWorkout?
    var exported: [TrainingExport] = []
}

struct TrainingItem: Codable, Equatable, Identifiable, Sendable {
    let id: String
    var exerciseId: String
    var name: String
    /// Exercises of the same group are a superset.
    var group: String?
    var mode: String
    var perSide: Bool
    var restSec: Int
    /// The step of the weight buttons; without one the exercise's own.
    var weightStepKg: Double?
    var note: String?
    var pain: TrainingPain?
    var sets: [TrainingSet]
}

struct TrainingSet: Codable, Equatable, Identifiable, Sendable {
    let id: String
    var kind: String
    var target: TrainingSetTarget?
    var actual: TrainingSetActual?
    /// Repetitions left, 0 to 5 in half steps.
    var effort: Double?
    var status: String
    var startedAt: String?
    var doneAt: String?
    var heart: TrainingSetHeart?
}

struct TrainingSetTarget: Codable, Equatable, Sendable {
    var kg: Double?
    var reps: [Int]?
    var seconds: Int?
    var meters: Double?
    var intensity: String?
}

struct TrainingSetActual: Codable, Equatable, Sendable {
    var kg: Double?
    var reps: Int?
    var seconds: Int?
    var secondsRight: Int?
    var meters: Double?
}

struct TrainingSetHeart: Codable, Equatable, Sendable {
    var before: Double?
    var peak: Double?
    var after60: Double?
    var samples: Int
}

struct TrainingPain: Codable, Equatable, Sendable {
    var score: Int
    var note: String?
}

struct TrainingCardioMinutes: Codable, Equatable, Sendable {
    var easyMin: Double
    var moderateMin: Double
    var hardMin: Double
    var source: String
}

struct TrainingHeart: Codable, Equatable, Sendable {
    var avg: Double
    var peak: Double
    var zoneSeconds: [Double]?
    var curve: [Double]?
    var curveStepSec: Int
    var source: String
}

struct TrainingEnergy: Codable, Equatable, Sendable {
    var met: Double
    var source: String
}

struct TrainingLinkedWorkout: Codable, Equatable, Sendable {
    var source: String
    var externalId: String
    var startedAt: String
    var endedAt: String
    var kcal: Double
}

struct TrainingExport: Codable, Equatable, Sendable {
    var source: String
    var externalId: String
}

/// An exercise the user made.
struct TrainingExercise: Codable, Equatable, Identifiable, Sendable {
    let id: String
    var name: String
    var archived: Bool
    var doc: TrainingExerciseDoc
    var createdAt: String?
    var updatedAt: String?
}

struct TrainingExerciseDoc: Codable, Equatable, Sendable {
    var schemaVersion: Int = TrainingValue.schemaVersion
    var equipment: String
    var mode: String
    var perSide: Bool
    /// Muscle id to its share, 1 or 0.5.
    var contributions: [String: Double]
    var alsoInvolved: [String]
    var weightStepKg: Double?
}

/// The values the documents use, as the server spells them.
enum TrainingValue {
    static let schemaVersion = 1
    /// The activity of a workout of sets; every other one is a cardio activity.
    static let strength = "strength"

    enum Mode {
        static let reps = "reps"
        static let seconds = "seconds"
        static let cardio = "cardio"
    }

    enum Kind {
        static let warmup = "warmup"
        static let work = "work"
    }

    enum Status {
        static let open = "open"
        static let done = "done"
        static let skipped = "skipped"
    }

    enum Energy {
        static let manual = "manual"
        static let estimate = "estimate"
    }

    /// Lowercase, as every client and the server write ids.
    static func newId() -> String {
        UUID().uuidString.lowercased()
    }
}

/// When the app asks how many repetitions were left.
enum EffortPrompt: String, CaseIterable, Codable, Sendable {
    case last
    case every
    case never

    init(stored: String?) {
        self = stored.flatMap(Self.init(rawValue:)) ?? .last
    }
}

/// How effort is shown: repetitions left, or the same value as RPE.
enum EffortScale: String, CaseIterable, Codable, Sendable {
    case left
    case rpe

    init(stored: String?) {
        self = stored.flatMap(Self.init(rawValue:)) ?? .left
    }
}

/// The optional hints of the training module.
enum TrainingNote: String, CaseIterable, Codable, Sendable {
    /// Days with little food before a hard workout.
    case lowFood = "low_food"
    case readiness
    case rangeTests = "range_tests"

    static let defaults: [TrainingNote] = [.lowFood]
}

/// Instants as the server and the other clients write them: UTC with milliseconds, so stored
/// times sort as text.
enum WorkoutInstant {
    /// The format style cuts a time off at the millisecond below, and most milliseconds have no
    /// exact `Double`: without the quarter, writing and reading a time again would move it back.
    static func string(_ millis: Int64) -> String {
        Date(timeIntervalSince1970: (Double(millis) + 0.25) / 1000)
            .formatted(Date.ISO8601FormatStyle(includingFractionalSeconds: true))
    }

    static func string(_ date: Date) -> String {
        string(millis(date))
    }

    static func millis(_ iso: String) -> Int64 {
        let date = (try? Date(iso, strategy: Date.ISO8601FormatStyle(includingFractionalSeconds: true)))
            ?? (try? Date(iso, strategy: Date.ISO8601FormatStyle()))
        return date.map(millis) ?? 0
    }

    static func millis(_ date: Date) -> Int64 {
        Int64((date.timeIntervalSince1970 * 1000).rounded())
    }

    static func date(_ millis: Int64) -> Date {
        Date(timeIntervalSince1970: Double(millis) / 1000)
    }

    static func date(_ iso: String) -> Date {
        date(millis(iso))
    }
}
