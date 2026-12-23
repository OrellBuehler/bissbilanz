import Foundation

struct MacroTotals: Codable {
    let calories: Double
    let protein: Double
    let carbs: Double
    let fat: Double
    let fiber: Double

    static let zero = MacroTotals(calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0)
}

struct DailyStatsEntry: Codable {
    let date: String
    let calories: Double
    let protein: Double
    let carbs: Double
    let fat: Double
    let fiber: Double
    /// The day's activity calories, for its activity-adjusted goals; nil
    /// when none were recorded.
    var activityCalories: Int?
}

struct DailyStatsResponse: Codable {
    let data: [DailyStatsEntry]
    let goals: Goals?
}

struct WeeklyMonthlyStatsResponse: Codable {
    let stats: MacroTotals
}

struct MealBreakdownEntry: Codable {
    let mealType: String
    let calories: Double
    let protein: Double
    let carbs: Double
    let fat: Double
    let fiber: Double
}

struct MealBreakdownResponse: Codable {
    let data: [MealBreakdownEntry]
}

struct StreaksResponse: Codable {
    let currentStreak: Int
    let longestStreak: Int
}

struct TopFoodEntry: Codable, Identifiable {
    let foodId: String?
    let recipeId: String?
    let foodName: String
    let count: Int
    let calories: Double
    let protein: Double
    let carbs: Double
    let fat: Double
    let fiber: Double

    var id: String {
        foodId ?? recipeId ?? foodName
    }
}

struct TopFoodsResponse: Codable {
    let data: [TopFoodEntry]
}

struct CalendarDay: Codable {
    let date: String
    let calories: Double
    let hasGoal: Bool
    let metGoal: Bool
    /// The calorie goal the day was judged against (raised by its activity
    /// when that adjustment is on), nil without a goal.
    var goal: Double?
}

/// Wire format of GET /api/stats/calendar: a map keyed by yyyy-MM-dd holding
/// calories, hasEntries and the day's activity calories when recorded (absent
/// from servers before it) — goal state is computed client-side.
struct CalendarDayData: Codable {
    let calories: Double
    let hasEntries: Bool
    var activityCalories: Int?
}

struct CalendarResponse: Codable {
    let days: [String: CalendarDayData]
}

extension CalendarDay {
    /// Each day is judged against its own goal: `calorieGoal` raised by the
    /// day's activity when `preferences` switch that adjustment on.
    static func days(
        from wire: [String: CalendarDayData],
        calorieGoal: Double?,
        preferences: Preferences = .defaults
    ) -> [CalendarDay] {
        wire.map { date, day in
            let goal = adjustCalorieGoalForActivity(
                calorieGoal,
                activityCalories: day.activityCalories,
                enabled: preferences.activityGoalAdjustment,
                creditPercent: preferences.activityCreditPercent
            )
            return CalendarDay(
                date: date,
                calories: day.calories,
                hasGoal: goal != nil,
                metGoal: goal.map { day.calories > 0 && day.calories <= $0 } ?? false,
                goal: goal
            )
        }
        .sorted { $0.date < $1.date }
    }
}

struct MaintenanceResponse: Codable {
    let maintenanceCalories: Double
    /// The likely range of `maintenanceCalories`, nil without at least three
    /// weigh-ins over a week. Absent from servers and copies before it.
    var rangeLow: Double?
    var rangeHigh: Double?
    let avgDailyCalories: Double
    let dailyDeficitSurplus: Double
    let weightChange: Double
    let startWeight: Double
    let endWeight: Double
    let totalDays: Int
    let weightEntryCount: Int
    let foodEntryDays: Int
    let coveragePercent: Double
    let fatChange: Double?
    let muscleChange: Double?
}

struct SupplementHistoryResponse: Codable {
    let history: [SupplementHistoryItem]
}

struct SupplementHistoryItem: Codable, Identifiable {
    let supplementId: String
    let supplementName: String
    let date: String
    let takenAt: String

    /// Synthetic id so SwiftUI can diff: one entry per (supplement, day).
    var id: String {
        "\(supplementId)-\(date)"
    }
}

/// Alias retained for existing call sites that read `.history` as a list of "entries".
typealias SupplementHistoryEntry = SupplementHistoryItem

struct MealTypeCreate: Codable {
    let name: String
    let sortOrder: Int
}

struct MealTypesResponse: Codable {
    let mealTypes: [MealType]
}

struct MealTypeResponse: Codable {
    let mealType: MealType
}
