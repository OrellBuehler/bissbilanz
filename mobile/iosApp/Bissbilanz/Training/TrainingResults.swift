import Foundation
import shared

/// The cardio minutes and the calories of a finished workout. The rules exist once for both
/// apps, in Kotlin (`training/Cardio.kt`); the document goes there and back as JSON.
enum TrainingResults {
    /// The workout with its results. It is stored without them rather than lost when they
    /// cannot be worked out.
    static func applied(to session: TrainingSession) -> TrainingSession {
        do {
            return try computed(for: session)
        } catch {
            ErrorReporter.capture(error, context: ["operation": "TrainingResults.applied"])
            return session
        }
    }

    static func computed(for session: TrainingSession) throws -> TrainingSession {
        let json = String(decoding: try JSONEncoder().encode(session), as: UTF8.self)
        let result = try TrainingBridgeKt.trainingResults(
            session: json, activities: text("activities"), rules: text("rules")
        )
        return try JSONDecoder().decode(TrainingSession.self, from: Data(result.utf8))
    }

    private static func text(_ name: String) throws -> String {
        String(decoding: try TrainingAssets.data(name), as: UTF8.self)
    }
}
