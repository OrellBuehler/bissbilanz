import Foundation

/// When a yearly review opens and when it stops being recalculated. Days are
/// "yyyy-MM-dd". The same rule as `src/lib/recap/availability.ts`, pinned by
/// `tests/fixtures/shared/recap-dates.json`.
enum RecapCalendar {
    static let firstYear = 2026
    static let minLoggedDays = 60

    static func isUnlocked(_ year: Int, today: String) -> Bool {
        year >= firstYear && today >= "\(year)-12-31"
    }

    static func isSettled(_ year: Int, today: String) -> Bool {
        today > "\(year + 1)-01-07"
    }

    static func announcedYear(today: String) -> Int? {
        guard let year = Int(today.prefix(4)) else { return nil }
        if isUnlocked(year, today: today) { return year }
        return today.dropFirst(5).hasPrefix("01") && year > firstYear ? year - 1 : nil
    }
}
