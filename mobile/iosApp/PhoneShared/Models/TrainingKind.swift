import Foundation

/// The documents of the training module; each kind has its own route and its rows in one table.
enum TrainingKind: String, Codable, CaseIterable, Sendable {
    case session
    case plan
    case goal
    case exercise
    case measurement

    var path: String {
        rawValue + "s"
    }

    /// The table name a queued change of this kind is keyed on.
    var queueTable: String {
        "training_\(path)"
    }
}
