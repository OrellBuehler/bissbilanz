import Foundation

/// The files of `training-data/dist`, which every platform reads in place.
struct TrainingText: Codable, Equatable, Sendable {
    let en: String
    let de: String

    func text(_ language: String) -> String {
        language == "de" ? de : en
    }
}

struct TrainingMuscle: Decodable, Identifiable, Sendable {
    let id: String
    let name: TrainingText
    let detail: TrainingText?
    let region: String
    /// Set on a part of a muscle, which is never added to the whole.
    let parent: String?
}

struct TrainingCatalogExercise: Decodable, Identifiable, Sendable {
    let id: String
    let name: TrainingText
    let aka: [String]?
    let equipment: String
    let pattern: String
    let mode: String
    let perSide: Bool
    let muscles: [String: Double]
    let alsoInvolved: [String]?
    /// Where the muscles come from: "study", "anatomy" or "convention".
    let basis: String?
}

struct TrainingActivity: Decodable, Identifiable, Sendable {
    let id: String
    let name: TrainingText
    let aka: [String]?
    /// Whether the form asks for a distance.
    let distance: Bool
}

struct TrainingRules: Decodable, Sendable {
    struct Rest: Decodable, Sendable {
        let compound: Int
        let isolation: Int
        let core: Int
    }

    struct Defaults: Decodable, Sendable {
        let sets: Int
        let reps: [Int]
        let seconds: Int
        let cardioMinutes: Int
    }

    struct Cardio: Decodable, Sendable {
        let easyUpToRating: Double
        let hardFromRating: Double
        /// The effort each of the three buttons stores.
        let ratings: [String: Double]
    }

    let patterns: [String: String]
    let restSec: Rest
    let defaults: Defaults
    let weightStepKg: [String: Double]
    let cardio: Cardio

    func weightStep(_ equipment: String) -> Double {
        weightStepKg[equipment] ?? weightStepKg["other"] ?? 2.5
    }

    func rest(for pattern: String?) -> Int {
        switch pattern.flatMap({ patterns[$0] }) {
        case "isolation": restSec.isolation
        case "core": restSec.core
        default: restSec.compound
        }
    }

    /// The button an effort of 1 to 10 belongs to.
    func intensity(ofRating rating: Double) -> TrainingIntensity {
        if rating >= cardio.hardFromRating { return .hard }
        return rating <= cardio.easyUpToRating ? .easy : .moderate
    }
}

enum TrainingIntensity: String, CaseIterable, Identifiable, Sendable {
    case easy
    case moderate
    case hard

    var id: String {
        rawValue
    }
}

struct TrainingCatalog: Sendable {
    private struct File: Decodable {
        let muscles: [TrainingMuscle]
        let exercises: [TrainingCatalogExercise]
    }

    let muscles: [TrainingMuscle]
    let exercises: [TrainingCatalogExercise]
    let activities: [TrainingActivity]
    let rules: TrainingRules
    let muscleById: [String: TrainingMuscle]
    let exerciseById: [String: TrainingCatalogExercise]
    let activityById: [String: TrainingActivity]

    init(catalog: Data, activities: Data, rules: Data) throws {
        let decoder = JSONDecoder()
        let file = try decoder.decode(File.self, from: catalog)
        muscles = file.muscles
        exercises = file.exercises
        self.activities = try decoder.decode([TrainingActivity].self, from: activities)
        self.rules = try decoder.decode(TrainingRules.self, from: rules)
        muscleById = Dictionary(uniqueKeysWithValues: muscles.map { ($0.id, $0) })
        exerciseById = Dictionary(uniqueKeysWithValues: exercises.map { ($0.id, $0) })
        activityById = Dictionary(uniqueKeysWithValues: self.activities.map { ($0.id, $0) })
    }
}
