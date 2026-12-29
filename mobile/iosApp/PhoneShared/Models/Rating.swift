import Foundation

/// The user's own verdict on a food or recipe (root CLAUDE.md, "Ratings").
enum Rating {
    static let maxStars = 5
    static let maxNoteLength = 500

    /// The stars when they are ones this build can draw; anything else reads as unrated.
    static func stars(_ rating: Int?) -> Int? {
        guard let rating, (1 ... maxStars).contains(rating) else { return nil }
        return rating
    }

    /// The note as it is stored: trimmed, cut to the server's limit, nil when nothing is left.
    static func note(_ text: String?) -> String? {
        guard let text else { return nil }
        let note = clipped(text.trimmingCharacters(in: .whitespacesAndNewlines))
            .trimmingCharacters(in: .whitespacesAndNewlines)
        return note.isEmpty ? nil : note
    }

    /// Rated items by stars, best first, each group in the order given.
    static func groups<Item>(_ items: [Item], rating: (Item) -> Int?) -> [(stars: Int, items: [Item])] {
        (1 ... maxStars).reversed().compactMap { stars -> (stars: Int, items: [Item])? in
            let group = items.filter { rating($0) == stars }
            return group.isEmpty ? nil : (stars: stars, items: group)
        }
    }

    /// `text` cut to the server's limit, which counts UTF-16 units.
    static func clipped(_ text: String) -> String {
        guard text.utf16.count > maxNoteLength else { return text }
        var clipped = String(text.prefix(maxNoteLength))
        while clipped.utf16.count > maxNoteLength {
            clipped.removeLast()
        }
        return clipped
    }
}

/// Partial PATCH of a food or recipe carrying only the verdict. A field left out keeps the
/// server's value, an explicit null clears it, so clearing the stars keeps the note.
struct RatingPatch: Equatable {
    var rating: Int??
    var ratingNote: String??

    static func stars(_ stars: Int?) -> RatingPatch {
        RatingPatch(rating: .some(stars))
    }

    static func note(_ text: String?) -> RatingPatch {
        RatingPatch(ratingNote: .some(Rating.note(text)))
    }

    /// Stars and note together; both nil removes the verdict.
    static func verdict(stars: Int?, note: String?) -> RatingPatch {
        RatingPatch(rating: .some(stars), ratingNote: .some(Rating.note(note)))
    }
}

extension RatingPatch: Codable {
    private enum CodingKeys: String, CodingKey {
        case rating, ratingNote
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        rating = try container.decodeNullable(Int.self, forKey: .rating)
        ratingNote = try container.decodeNullable(String.self, forKey: .ratingNote)
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encodeNullable(rating, forKey: .rating)
        try container.encodeNullable(ratingNote, forKey: .ratingNote)
    }
}
