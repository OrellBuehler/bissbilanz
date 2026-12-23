import Foundation

enum ScheduleType: String, Codable {
    case daily
    case everyOtherDay = "every_other_day"
    case weekly
    case specificDays = "specific_days"
}

/// The whole food row behind an ingredient. Everything after `ingredientsText` is a
/// `var` with a default so the local builders keep compiling and JSON cached before
/// the server documented these fields still decodes.
struct SupplementBackingFood: Codable, Identifiable {
    let id: String
    let name: String
    let brand: String?
    /// "food" or "supplement"; an open set (`x-extensible-enum`), so a String.
    let kind: String
    let servingSize: Double
    let servingUnit: String
    let calories: Double
    let protein: Double
    let carbs: Double
    let fat: Double
    let fiber: Double
    let ingredientsText: String?
    var userId: String? = nil
    var saturatedFat: Double? = nil
    var monounsaturatedFat: Double? = nil
    var polyunsaturatedFat: Double? = nil
    var transFat: Double? = nil
    var cholesterol: Double? = nil
    var omega3: Double? = nil
    var omega6: Double? = nil
    var sugar: Double? = nil
    var addedSugars: Double? = nil
    var sugarAlcohols: Double? = nil
    var starch: Double? = nil
    var sodium: Double? = nil
    var potassium: Double? = nil
    var calcium: Double? = nil
    var iron: Double? = nil
    var magnesium: Double? = nil
    var phosphorus: Double? = nil
    var zinc: Double? = nil
    var copper: Double? = nil
    var manganese: Double? = nil
    var selenium: Double? = nil
    var iodine: Double? = nil
    var fluoride: Double? = nil
    var chromium: Double? = nil
    var molybdenum: Double? = nil
    var chloride: Double? = nil
    var vitaminA: Double? = nil
    var vitaminC: Double? = nil
    var vitaminD: Double? = nil
    var vitaminE: Double? = nil
    var vitaminK: Double? = nil
    var vitaminB1: Double? = nil
    var vitaminB2: Double? = nil
    var vitaminB3: Double? = nil
    var vitaminB5: Double? = nil
    var vitaminB6: Double? = nil
    var vitaminB7: Double? = nil
    var vitaminB9: Double? = nil
    var vitaminB12: Double? = nil
    var caffeine: Double? = nil
    var alcohol: Double? = nil
    var water: Double? = nil
    var salt: Double? = nil
    var barcode: String? = nil
    var isFavorite: Bool? = nil
    var nutriScore: String? = nil
    var novaGroup: Int? = nil
    var additives: [String]? = nil
    var imageUrl: String? = nil
    var offCheckedAt: String? = nil
    var createdAt: String? = nil
    var updatedAt: String? = nil
    var serverModifiedAt: String? = nil
}

struct Supplement: Codable, Identifiable {
    let id: String
    let userId: String
    let name: String
    let scheduleType: ScheduleType
    let scheduleDays: [Int]?
    let scheduleStartDate: String?
    /// The schedule as a recurrence rule (`ScheduleRule`), canonical from the server. Optional so
    /// cached JSON and older servers, which only know `scheduleType` and `scheduleDays`, still
    /// decode; `SupplementSchedule.rule(for:)` reads this first and the legacy fields second.
    var scheduleRule: String? = nil
    let isActive: Bool
    let sortOrder: Int
    let timeOfDay: String?
    /// Local wall-clock "HH:MM" reminder times. Optional so cached JSON written before
    /// the reminder_times migration still decodes.
    let reminderTimes: [String]?
    let createdAt: String?
    let updatedAt: String?
    let ingredients: [SupplementIngredient]
}

struct SupplementIngredient: Codable, Identifiable {
    let id: String
    let supplementId: String
    let foodId: String
    let servings: Double
    let sortOrder: Int
    let food: SupplementBackingFood
}

struct SupplementLog: Codable {
    let supplementId: String
    let date: String
    let takenAt: String
    let entryIds: [String]
}

struct SupplementChecklist: Codable, Identifiable {
    let supplement: Supplement
    let taken: Bool
    let takenAt: String?

    var id: String {
        supplement.id
    }
}

struct SupplementsResponse: Codable {
    let supplements: [Supplement]
}

struct SupplementResponse: Codable {
    let supplement: Supplement
}

struct SupplementLogResponse: Codable {
    let log: SupplementLog
}

struct SupplementChecklistResponse: Codable {
    let checklist: [SupplementChecklist]
}

struct SupplementCreate: Codable {
    let name: String
    let scheduleType: ScheduleType
    var scheduleDays: [Int]?
    var scheduleStartDate: String?
    var scheduleRule: String?
    var isActive: Bool?
    var sortOrder: Int?
    var timeOfDay: String?
    var reminderTimes: [String]?
    let ingredients: [SupplementIngredientInput]
}

struct SupplementUpdate: Codable {
    var name: String?
    var scheduleType: ScheduleType?
    var scheduleDays: [Int]?
    var scheduleStartDate: String?
    var scheduleRule: String?
    var isActive: Bool?
    var sortOrder: Int?
    var timeOfDay: String?
    var reminderTimes: [String]?
    var ingredients: [SupplementIngredientInput]?
}

struct SupplementIngredientInput: Codable {
    var foodId: String?
    var food: SupplementBackingFoodInput?
    var servings: Double?
    var sortOrder: Int?
}

/// Inline backing food payload — kept minimal to match the web form; the server
/// normalises any missing macro fields to zero.
struct SupplementBackingFoodInput: Codable {
    let name: String
    let servingSize: Double
    let servingUnit: String
    let calories: Double
    let protein: Double
    let carbs: Double
    let fat: Double
    let fiber: Double
    var ingredientsText: String?
}
