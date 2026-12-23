import Foundation

/// The diary a review is calculated from, as `recapInputSchema` on the web
/// reads it (`tests/fixtures/shared/recap-input.json`). Unknown values are
/// written as null, never left out.
struct RecapInput: Encodable, Sendable {
    struct Earlier: Encodable, Sendable {
        let days: Int
        let foods: [String]
    }

    struct Item: Encodable, Sendable {
        let date: String
        let meal: String
        let food: String?
        let name: String?
        let calories: Double
        let protein: Double
        let carbs: Double
        let fat: Double
        let fiber: Double
        let eatenAt: String?
        let supplement: Bool

        private enum CodingKeys: String, CodingKey {
            case date, meal, food, name, calories, protein, carbs, fat, fiber, eatenAt, supplement
        }

        func encode(to encoder: Encoder) throws {
            var container = encoder.container(keyedBy: CodingKeys.self)
            try container.encode(date, forKey: .date)
            try container.encode(meal, forKey: .meal)
            try container.encode(food, forKey: .food)
            try container.encode(name, forKey: .name)
            try container.encode(calories, forKey: .calories)
            try container.encode(protein, forKey: .protein)
            try container.encode(carbs, forKey: .carbs)
            try container.encode(fat, forKey: .fat)
            try container.encode(fiber, forKey: .fiber)
            try container.encode(eatenAt, forKey: .eatenAt)
            try container.encode(supplement, forKey: .supplement)
        }
    }

    struct Weight: Encodable, Sendable {
        let date: String
        let kg: Double
    }

    struct Night: Encodable, Sendable {
        let date: String
        let minutes: Int
        let bedtime: String?
        let wakeTime: String?

        private enum CodingKeys: String, CodingKey {
            case date, minutes, bedtime, wakeTime
        }

        func encode(to encoder: Encoder) throws {
            var container = encoder.container(keyedBy: CodingKeys.self)
            try container.encode(date, forKey: .date)
            try container.encode(minutes, forKey: .minutes)
            try container.encode(bedtime, forKey: .bedtime)
            try container.encode(wakeTime, forKey: .wakeTime)
        }
    }

    struct Supplement: Encodable, Sendable {
        let date: String
        let name: String
    }

    struct Water: Encodable, Sendable {
        let date: String
        let ml: Int
    }

    struct Fast: Encodable, Sendable {
        let startedAt: String
        let endedAt: String
    }

    let year: Int
    let timeZone: String
    let waterGoalMl: Int
    let earlier: Earlier
    let entries: [Item]
    let weights: [Weight]
    let sleep: [Night]
    let supplements: [Supplement]
    let water: [Water]
    let fasts: [Fast]
}
