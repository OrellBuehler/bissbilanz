import Foundation

/// "Now" for the screens that print today's date or pick a meal by the hour.
/// The snapshot tests pin it so their reference images do not change with the
/// day they run on; a Release build has no way to pin it.
enum AppClock {
    #if DEBUG
    nonisolated(unsafe) static var pinned: Date?

    static var now: Date {
        pinned ?? Date()
    }
    #else
    static var now: Date {
        Date()
    }
    #endif
}
