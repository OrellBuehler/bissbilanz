import Foundation

/// "Now" for the screens that print today's date or pick a meal by the hour.
/// The snapshot tests pin it so their reference images do not change with the
/// day they run on; it is never set in the app.
enum AppClock {
    nonisolated(unsafe) static var pinned: Date?

    static var now: Date {
        pinned ?? Date()
    }
}
