import Foundation

extension String {
    /// Uppercases the first character only, leaving the rest as written
    /// ("pre-workout" → "Pre-workout", "BBQ" stays "BBQ"): the fallback for a
    /// meal type or analytics token without a translation (mirrors Kotlin's
    /// `replaceFirstChar { it.uppercase() }`).
    var capitalizedFirst: String { prefix(1).uppercased() + dropFirst() }
}
