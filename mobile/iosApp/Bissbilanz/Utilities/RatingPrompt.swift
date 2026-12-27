import Foundation

/// One of yesterday's entries: `itemId` is its food or recipe (nil for a quick
/// entry), `kcal` the whole entry's.
struct RatingPromptEntry: Equatable {
    let id: String
    let itemId: String?
    let kcal: Double
}

struct RatingPromptInput {
    let today: String
    /// The day a question was last answered or put away on this device.
    let answeredOn: String?
    /// Items asked about before: each is asked about once.
    let asked: Set<String>
    /// Whether the user has rated anything yet; someone who never rates is not asked.
    let hasRatings: Bool
    /// Foods and recipes without a rating; supplements are left out.
    let unrated: Set<String>
    let yesterday: [RatingPromptEntry]
}

/// Which of yesterday's meals Today asks "How was it?" about: the biggest
/// unrated food or recipe, at most one a day (root CLAUDE.md, "Ratings").
/// Mirrors `ratingPrompt` in src/lib/utils/rating-prompt.ts; pinned by
/// tests/fixtures/shared/rating-prompt.json.
enum RatingPrompt {
    static let minimumKcal = 250.0

    /// The id of the entry to ask about, or nil.
    static func pick(_ input: RatingPromptInput) -> String? {
        guard input.hasRatings, input.answeredOn != input.today else { return nil }
        let askable = input.yesterday.filter { entry in
            guard let itemId = entry.itemId, entry.kcal >= minimumKcal else { return false }
            return input.unrated.contains(itemId) && !input.asked.contains(itemId)
        }
        return askable.min { lhs, rhs in
            lhs.kcal == rhs.kcal ? lhs.id < rhs.id : lhs.kcal > rhs.kcal
        }?.id
    }
}

/// What this device has asked already.
struct RatingPromptStore {
    private static let answeredOnKey = "rating_prompt_answered_on"
    private static let askedKey = "rating_prompt_asked"

    var defaults: UserDefaults = .standard

    var answeredOn: String? {
        defaults.string(forKey: Self.answeredOnKey)
    }

    var asked: Set<String> {
        Set(defaults.stringArray(forKey: Self.askedKey) ?? [])
    }

    /// Answered or put away: the item is never asked about again, and nothing else today.
    func settle(_ itemId: String, today: String) {
        defaults.set(today, forKey: Self.answeredOnKey)
        defaults.set(asked.union([itemId]).sorted(), forKey: Self.askedKey)
    }
}
