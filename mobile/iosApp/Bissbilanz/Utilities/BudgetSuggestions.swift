import Foundation

/// Calories and the four macros the remaining-budget rule weighs: a candidate's
/// per serving, what the day holds, or a suggestion's amount.
struct BudgetMacros: Equatable, Sendable {
    var calories: Double
    var protein: Double
    var carbs: Double
    var fat: Double
    var fiber: Double

    subscript(macro: BudgetMacro) -> Double {
        switch macro {
        case .protein: protein
        case .carbs: carbs
        case .fat: fat
        case .fiber: fiber
        }
    }

    func times(_ servings: Double) -> BudgetMacros {
        BudgetMacros(
            calories: calories * servings,
            protein: protein * servings,
            carbs: carbs * servings,
            fat: fat * servings,
            fiber: fiber * servings
        )
    }
}

enum BudgetMacro: String, CaseIterable, Sendable {
    case protein
    case carbs
    case fat
    case fiber
}

/// `key` is "food:<id>" or "recipe:<id>".
struct BudgetCandidate: Equatable, Sendable {
    let key: String
    let perServing: BudgetMacros
    let usualServings: Double
    let logCount: Int
}

/// A food or recipe Log food lists; `lastServings` is the amount last logged,
/// where known.
struct BudgetPoolItem: Equatable, Sendable {
    let key: String
    let perServing: BudgetMacros
    let lastServings: Double?
}

/// One diary entry; `loggedAt` is when it was logged, in epoch milliseconds.
struct BudgetHistoryEntry: Equatable, Sendable {
    let id: String
    let key: String
    let servings: Double
    let date: String
    let loggedAt: Double?
}

struct BudgetLoggedEntry: Equatable, Sendable {
    let key: String
    let mealType: String
}

struct BudgetSuggestion: Equatable, Sendable {
    let key: String
    let servings: Double
    let macros: BudgetMacros
    let helps: BudgetMacro?
}

/// "Fits what's left": foods and recipes from the user's own history that fit
/// what is left of today's budget. The same rule as the web's
/// `suggestForRemainingBudget` (`src/lib/utils/budget-suggestions.ts`) and the
/// shared Kotlin `BudgetSuggestions.kt`, pinned on all three by
/// `tests/fixtures/shared/budget-suggestions.json`.
enum BudgetSuggestions {
    static let minRemainingKcal = 100.0
    static let defaultLimit = 3
    /// How many days of the diary, today included, say what the user logs and
    /// how much of it.
    static let historyDays = 90

    private static let portions = [1.0, 0.75, 0.5]
    private static let proteinBehindWeight = 2.0

    private struct Gap {
        let macro: BudgetMacro
        let goal: Double
        let open: Double
        let weight: Double
    }

    private struct Ranked {
        let suggestion: BudgetSuggestion
        let score: Double
        let logCount: Int
        let isRepeat: Bool
    }

    private static func mealKey(_ mealType: String) -> String {
        let lower = mealType.lowercased()
        return lower == "snack" ? "snacks" : lower
    }

    private static func goalFor(_ goals: Goals, _ macro: BudgetMacro) -> Double {
        switch macro {
        case .protein: goals.proteinGoal
        case .carbs: goals.carbGoal
        case .fat: goals.fatGoal
        case .fiber: goals.fiberGoal
        }
    }

    /// The amount logged most often; a tie goes to the one logged last.
    /// `newestFirst` lists every logged amount, the latest first. Nil when
    /// nothing was logged.
    static func usualServings(_ newestFirst: [Double]) -> Double? {
        var counts: [Double: Int] = [:]
        for servings in newestFirst where servings > 0 {
            counts[servings, default: 0] += 1
        }
        var usual: Double?
        var usualCount = 0
        for servings in newestFirst {
            let count = counts[servings] ?? 0
            if count > usualCount {
                usual = servings
                usualCount = count
            }
        }
        return usual
    }

    /// The first day of the history window that ends on `today`; nil when
    /// `today` is not a "yyyy-MM-dd" day.
    static func historyStart(_ today: String) -> String? {
        DateFormatting.date(from: today).map { DateFormatting.isoString(from: $0.adding(days: 1 - historyDays)) }
    }

    /// Newest first: the later day, then the later log (an unknown time
    /// counts as the earliest of its day), then the greater id.
    private static func isNewer(_ lhs: BudgetHistoryEntry, than rhs: BudgetHistoryEntry) -> Bool {
        if lhs.date != rhs.date { return rhs.date.utf16.lexicographicallyPrecedes(lhs.date.utf16) }
        let lhsAt = lhs.loggedAt ?? -.infinity
        let rhsAt = rhs.loggedAt ?? -.infinity
        if lhsAt != rhsAt { return lhsAt > rhsAt }
        return rhs.id.utf16.lexicographicallyPrecedes(lhs.id.utf16)
    }

    /// The suggestion candidates: each item once, the first time it is
    /// listed, with the amount the user logs most often in the history window
    /// and how many times they logged it there. Without history in the window
    /// the item's last amount stands in, else one serving. Mirrors the web's
    /// `budgetCandidates`; pinned by `tests/fixtures/shared/budget-suggestions.json`.
    static func candidates(today: String, items: [BudgetPoolItem], history: [BudgetHistoryEntry]) -> [BudgetCandidate] {
        let start = historyStart(today) ?? today
        var logged: [String: [BudgetHistoryEntry]] = [:]
        for entry in history where entry.date >= start && entry.date <= today {
            logged[entry.key, default: []].append(entry)
        }
        var seen = Set<String>()
        var candidates: [BudgetCandidate] = []
        for item in items where seen.insert(item.key).inserted {
            let entries = (logged[item.key] ?? []).sorted { isNewer($0, than: $1) }
            let last = item.lastServings.flatMap { $0 > 0 ? $0 : nil }
            candidates.append(BudgetCandidate(
                key: item.key,
                perServing: item.perServing,
                usualServings: usualServings(entries.map(\.servings)) ?? last ?? 1,
                logCount: entries.count
            ))
        }
        return candidates
    }

    /// Only for today, with a calorie goal and at least `minRemainingKcal` left
    /// of it (activity credited by `adjustGoalsForActivity`). Each candidate at
    /// its usual amount, or three quarters or half of it, the largest that
    /// stays within the calories left; ranked by how much of the open protein,
    /// carb, fat and fiber gaps it closes (each weighted by the share of its
    /// goal still open, protein twice while it lags behind the calories), then
    /// by how often it was logged, then by key. What this meal already has
    /// today only when nothing else fits.
    static func suggest(
        date: String,
        today: String,
        goals: Goals?,
        activityCalories: Int?,
        activityEnabled: Bool,
        creditPercent: Int,
        eaten: BudgetMacros,
        mealType: String,
        loggedToday: [BudgetLoggedEntry],
        candidates: [BudgetCandidate],
        limit: Int = defaultLimit
    ) -> [BudgetSuggestion] {
        guard date == today, limit > 0, let goals, goals.calorieGoal > 0 else { return [] }

        let adjusted = adjustGoalsForActivity(
            goals: goals,
            activityCalories: activityCalories,
            enabled: activityEnabled,
            creditPercent: creditPercent
        ).goals
        let remaining = adjusted.calorieGoal - eaten.calories
        guard remaining >= minRemainingKcal else { return [] }

        let calorieShare = remaining / adjusted.calorieGoal
        let gaps = BudgetMacro.allCases.map { macro -> Gap in
            let goal = goalFor(adjusted, macro)
            let open = goal > 0 ? max(0, goal - eaten[macro]) : 0
            let share = goal > 0 ? open / goal : 0
            let weight = macro == .protein && share > calorieShare ? share * proteinBehindWeight : share
            return Gap(macro: macro, goal: goal, open: open, weight: weight)
        }

        let meal = mealKey(mealType)
        let inMeal = Set(loggedToday.filter { mealKey($0.mealType) == meal }.map(\.key))

        var seen = Set<String>()
        var ranked: [Ranked] = []
        for candidate in candidates {
            guard seen.insert(candidate.key).inserted else { continue }
            let per = candidate.perServing
            guard per.calories > 0 else { continue }
            let usual = candidate.usualServings > 0 ? candidate.usualServings : 1
            guard let portion = portions.first(where: { per.calories * ($0 * usual) <= remaining }) else { continue }
            let servings = portion * usual

            let amounts = per.times(servings)
            var score = 0.0
            var helps: BudgetMacro?
            var best = 0.0
            for gap in gaps where gap.goal > 0 {
                let contribution = gap.weight * (min(amounts[gap.macro], gap.open) / gap.goal)
                score += contribution
                if contribution > best {
                    best = contribution
                    helps = gap.macro
                }
            }

            ranked.append(Ranked(
                suggestion: BudgetSuggestion(key: candidate.key, servings: servings, macros: amounts, helps: helps),
                score: score,
                logCount: candidate.logCount,
                isRepeat: inMeal.contains(candidate.key)
            ))
        }

        let sorted = ranked.sorted { lhs, rhs in
            if lhs.score != rhs.score { return lhs.score > rhs.score }
            if lhs.logCount != rhs.logCount { return lhs.logCount > rhs.logCount }
            return lhs.suggestion.key.utf16.lexicographicallyPrecedes(rhs.suggestion.key.utf16)
        }
        let fresh = sorted.filter { !$0.isRepeat }
        return (fresh.isEmpty ? sorted : fresh).prefix(limit).map(\.suggestion)
    }
}
