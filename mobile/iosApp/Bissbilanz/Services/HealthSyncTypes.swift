import Foundation
import HealthKit

// MARK: - Sync Direction

/// Direction of a Health sync data type, relative to the app.
enum HealthSyncDirection {
    /// Health → app (import).
    case read
    /// App → Health (export).
    case write

    var icon: String {
        switch self {
        case .read: "arrow.down.circle"
        case .write: "arrow.up.circle"
        }
    }
}

// MARK: - Activity Scope

/// What an import counts as a day's activity calories.
enum HealthActivityScope: String, CaseIterable {
    /// The active energy burned in recorded workouts.
    case workouts
    /// The whole day's active energy, everyday movement included.
    case allActivity = "all_activity"
}

// MARK: - Nutrient Units

/// Unit the app stores a nutrient value in, mapped to the HealthKit unit the
/// sample is written with.
enum HealthNutrientUnit {
    case kilocalorie
    case gram
    case milligram
    case microgram
    /// The app stores water in grams; Health expects a volume — 1 g ≈ 1 ml.
    case milliliter

    var hkUnit: HKUnit {
        switch self {
        case .kilocalorie: .kilocalorie()
        case .gram: .gram()
        case .milligram: .gramUnit(with: .milli)
        case .microgram: .gramUnit(with: .micro)
        case .milliliter: .literUnit(with: .milli)
        }
    }
}

// MARK: - Nutrient Catalog

/// One nutrient the app can write to Apple Health as part of the daily
/// totals sync.
struct HealthNutrient: Identifiable {
    let key: String
    let identifier: HKQuantityTypeIdentifier
    let unit: HealthNutrientUnit

    var id: String {
        key
    }

    var name: String {
        nutrientDisplayName(key)
    }

    /// Per-type opt-in flag — nutrients are individually enabled, off by
    /// default, and only enabled types ever request Health permission.
    var defaultsKey: String {
        "healthkit_write_nutrition_\(key)"
    }

    var isEnabled: Bool {
        UserDefaults.standard.bool(forKey: defaultsKey)
    }

    var quantityType: HKQuantityType? {
        HKQuantityType.quantityType(forIdentifier: identifier)
    }
}

extension HealthNutrient {
    static var anyEnabled: Bool {
        all.contains(where: \.isEnabled)
    }

    static let all: [HealthNutrient] = categories.flatMap(\.nutrients)

    /// Every nutrient HealthKit can store that the app tracks, grouped like
    /// the visible-nutrients page. Trans fat, omega-3/6, added sugars, sugar
    /// alcohols, starch, fluoride, alcohol and salt have no HealthKit dietary
    /// type and are deliberately absent.
    static var categories: [(name: String, nutrients: [HealthNutrient])] {
        [
            (L10n.mainMacros, [
                make("calories", .dietaryEnergyConsumed, .kilocalorie),
                make("protein", .dietaryProtein, .gram),
                make("carbs", .dietaryCarbohydrates, .gram),
                make("fat", .dietaryFatTotal, .gram),
                make("fiber", .dietaryFiber, .gram),
                make("sugar", .dietarySugar, .gram),
            ]),
            (L10n.fatBreakdown, [
                make("saturatedFat", .dietaryFatSaturated, .gram),
                make("monounsaturatedFat", .dietaryFatMonounsaturated, .gram),
                make("polyunsaturatedFat", .dietaryFatPolyunsaturated, .gram),
                make("cholesterol", .dietaryCholesterol, .milligram),
            ]),
            (L10n.minerals, [
                make("sodium", .dietarySodium, .milligram),
                make("potassium", .dietaryPotassium, .milligram),
                make("calcium", .dietaryCalcium, .milligram),
                make("iron", .dietaryIron, .milligram),
                make("magnesium", .dietaryMagnesium, .milligram),
                make("phosphorus", .dietaryPhosphorus, .milligram),
                make("zinc", .dietaryZinc, .milligram),
                make("copper", .dietaryCopper, .milligram),
                make("manganese", .dietaryManganese, .milligram),
                make("selenium", .dietarySelenium, .microgram),
                make("iodine", .dietaryIodine, .microgram),
                make("chromium", .dietaryChromium, .microgram),
                make("molybdenum", .dietaryMolybdenum, .microgram),
                make("chloride", .dietaryChloride, .milligram),
            ]),
            (L10n.vitamins, [
                make("vitaminA", .dietaryVitaminA, .microgram),
                make("vitaminB1", .dietaryThiamin, .milligram),
                make("vitaminB2", .dietaryRiboflavin, .milligram),
                make("vitaminB3", .dietaryNiacin, .milligram),
                make("vitaminB5", .dietaryPantothenicAcid, .milligram),
                make("vitaminB6", .dietaryVitaminB6, .milligram),
                make("vitaminB7", .dietaryBiotin, .microgram),
                make("vitaminB9", .dietaryFolate, .microgram),
                make("vitaminB12", .dietaryVitaminB12, .microgram),
                make("vitaminC", .dietaryVitaminC, .milligram),
                make("vitaminD", .dietaryVitaminD, .microgram),
                make("vitaminE", .dietaryVitaminE, .milligram),
                make("vitaminK", .dietaryVitaminK, .microgram),
            ]),
            (L10n.other, [
                make("caffeine", .dietaryCaffeine, .milligram),
                make("water", .dietaryWater, .milliliter),
            ]),
        ]
    }

    private static func make(
        _ key: String,
        _ identifier: HKQuantityTypeIdentifier,
        _ unit: HealthNutrientUnit
    ) -> HealthNutrient {
        HealthNutrient(key: key, identifier: identifier, unit: unit)
    }
}
