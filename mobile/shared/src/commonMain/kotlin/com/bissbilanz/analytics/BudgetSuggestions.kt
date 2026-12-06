package com.bissbilanz.analytics

import com.bissbilanz.model.Goals
import kotlinx.datetime.DateTimeUnit
import kotlinx.datetime.LocalDate
import kotlinx.datetime.minus
import kotlin.math.max
import kotlin.math.min

data class BudgetMacros(
    val calories: Double,
    val protein: Double,
    val carbs: Double,
    val fat: Double,
    val fiber: Double,
) {
    operator fun get(macro: BudgetMacro): Double =
        when (macro) {
            BudgetMacro.PROTEIN -> protein
            BudgetMacro.CARBS -> carbs
            BudgetMacro.FAT -> fat
            BudgetMacro.FIBER -> fiber
        }

    fun times(servings: Double) = BudgetMacros(calories * servings, protein * servings, carbs * servings, fat * servings, fiber * servings)
}

enum class BudgetMacro(
    val wire: String,
) {
    PROTEIN("protein"),
    CARBS("carbs"),
    FAT("fat"),
    FIBER("fiber"),
}

/** [key] is "food:<id>" or "recipe:<id>". */
data class BudgetCandidate(
    val key: String,
    val perServing: BudgetMacros,
    val usualServings: Double,
    val logCount: Int,
)

/** A food or recipe Log food lists; [lastServings] is the amount last logged, where known. */
data class BudgetPoolItem(
    val key: String,
    val perServing: BudgetMacros,
    val lastServings: Double?,
)

/** One diary entry; [loggedAt] is when it was logged, in epoch milliseconds. */
data class BudgetHistoryEntry(
    val id: String,
    val key: String,
    val servings: Double,
    val date: String,
    val loggedAt: Long?,
)

data class BudgetLoggedEntry(
    val key: String,
    val mealType: String,
)

data class BudgetSuggestion(
    val key: String,
    val servings: Double,
    val macros: BudgetMacros,
    val helps: BudgetMacro?,
)

const val MIN_REMAINING_KCAL = 100.0
const val BUDGET_SUGGESTION_LIMIT = 3

/** How many days of the diary, today included, say what the user logs and how much of it. */
const val BUDGET_HISTORY_DAYS = 90

private val PORTIONS = listOf(1.0, 0.75, 0.5)
private const val PROTEIN_BEHIND_WEIGHT = 2.0

private fun mealKey(mealType: String): String {
    val lower = mealType.lowercase()
    return if (lower == "snack") "snacks" else lower
}

private fun goalFor(
    goals: Goals,
    macro: BudgetMacro,
): Double =
    when (macro) {
        BudgetMacro.PROTEIN -> goals.proteinGoal
        BudgetMacro.CARBS -> goals.carbGoal
        BudgetMacro.FAT -> goals.fatGoal
        BudgetMacro.FIBER -> goals.fiberGoal
    }

/**
 * The amount logged most often; a tie goes to the one logged last. [newestFirst] lists every
 * logged amount, the latest first. Null when nothing was logged. Mirrors the web's
 * usualServings (src/lib/utils/budget-suggestions.ts).
 */
fun usualServings(newestFirst: List<Double>): Double? {
    val counts = mutableMapOf<Double, Int>()
    for (servings in newestFirst) {
        if (servings > 0) counts[servings] = (counts[servings] ?: 0) + 1
    }
    var usual: Double? = null
    var usualCount = 0
    for (servings in newestFirst) {
        val count = counts[servings] ?: 0
        if (count > usualCount) {
            usual = servings
            usualCount = count
        }
    }
    return usual
}

/** The first day of the history window that ends on [today]. */
fun budgetHistoryStart(today: String): String = LocalDate.parse(today).minus(BUDGET_HISTORY_DAYS - 1, DateTimeUnit.DAY).toString()

private val newestFirst =
    compareByDescending<BudgetHistoryEntry> { it.date }
        .thenByDescending { it.loggedAt ?: Long.MIN_VALUE }
        .thenByDescending { it.id }

/**
 * The suggestion candidates: each item once, the first time it is listed, with the amount the user
 * logs most often in the history window and how many times they logged it there. Without history
 * in the window the item's last amount stands in, else one serving. Mirrors the web's
 * budgetCandidates (src/lib/utils/budget-suggestions.ts); pinned by
 * tests/fixtures/shared/budget-suggestions.json.
 */
fun budgetCandidates(
    today: String,
    items: List<BudgetPoolItem>,
    history: List<BudgetHistoryEntry>,
): List<BudgetCandidate> {
    val start = budgetHistoryStart(today)
    val logged = history.filter { it.date >= start && it.date <= today }.groupBy { it.key }
    return items.distinctBy { it.key }.map { item ->
        val entries = logged[item.key].orEmpty().sortedWith(newestFirst)
        val last = item.lastServings?.takeIf { it > 0 }
        BudgetCandidate(item.key, item.perServing, usualServings(entries.map { it.servings }) ?: last ?: 1.0, entries.size)
    }
}

private class Gap(
    val macro: BudgetMacro,
    val goal: Double,
    val open: Double,
    val weight: Double,
)

private class Ranked(
    val suggestion: BudgetSuggestion,
    val score: Double,
    val logCount: Int,
    val repeat: Boolean,
)

/**
 * Foods and recipes from the user's own history that fit what is left of today's budget, best
 * first. Mirrors the web's suggestForRemainingBudget (src/lib/utils/budget-suggestions.ts) step
 * for step: only for today, with a calorie goal and at least [MIN_REMAINING_KCAL] left of it
 * (activity credited by [adjustGoalsForActivity]); each candidate at its usual amount, or three
 * quarters or half of it, the largest that stays within the calories left; ranked by how much of
 * the open protein, carb, fat and fiber gaps it closes (each weighted by the share of its goal
 * still open, protein twice while it lags behind the calories), then by how often it was logged,
 * then by key; what this meal already has today only when nothing else fits. Pinned by
 * tests/fixtures/shared/budget-suggestions.json.
 */
fun suggestForRemainingBudget(
    date: String,
    today: String,
    goals: Goals?,
    activityCalories: Int?,
    activityEnabled: Boolean,
    creditPercent: Int,
    eaten: BudgetMacros,
    mealType: String,
    loggedToday: List<BudgetLoggedEntry>,
    candidates: List<BudgetCandidate>,
    limit: Int = BUDGET_SUGGESTION_LIMIT,
): List<BudgetSuggestion> {
    if (date != today || limit <= 0) return emptyList()
    if (goals == null || !(goals.calorieGoal > 0)) return emptyList()

    val adjusted = adjustGoalsForActivity(goals, activityCalories, activityEnabled, creditPercent)!!.goals
    val remaining = adjusted.calorieGoal - eaten.calories
    if (!(remaining >= MIN_REMAINING_KCAL)) return emptyList()

    val calorieShare = remaining / adjusted.calorieGoal
    val gaps =
        BudgetMacro.entries.map { macro ->
            val goal = goalFor(adjusted, macro)
            val open = if (goal > 0) max(0.0, goal - eaten[macro]) else 0.0
            val share = if (goal > 0) open / goal else 0.0
            val weight = if (macro == BudgetMacro.PROTEIN && share > calorieShare) share * PROTEIN_BEHIND_WEIGHT else share
            Gap(macro, goal, open, weight)
        }

    val meal = mealKey(mealType)
    val inMeal = loggedToday.filter { mealKey(it.mealType) == meal }.mapTo(mutableSetOf()) { it.key }

    val seen = mutableSetOf<String>()
    val ranked = mutableListOf<Ranked>()
    for (candidate in candidates) {
        if (!seen.add(candidate.key)) continue

        val per = candidate.perServing
        if (!(per.calories > 0)) continue
        val usual = if (candidate.usualServings > 0) candidate.usualServings else 1.0
        val portion = PORTIONS.firstOrNull { per.calories * (it * usual) <= remaining } ?: continue
        val servings = portion * usual

        val amounts = per.times(servings)
        var score = 0.0
        var helps: BudgetMacro? = null
        var best = 0.0
        for (gap in gaps) {
            if (!(gap.goal > 0)) continue
            val contribution = gap.weight * (min(amounts[gap.macro], gap.open) / gap.goal)
            score += contribution
            if (contribution > best) {
                best = contribution
                helps = gap.macro
            }
        }

        ranked +=
            Ranked(
                suggestion = BudgetSuggestion(candidate.key, servings, amounts, helps),
                score = score,
                logCount = candidate.logCount,
                repeat = candidate.key in inMeal,
            )
    }

    val sorted =
        ranked.sortedWith(
            compareByDescending<Ranked> { it.score }
                .thenByDescending { it.logCount }
                .thenBy { it.suggestion.key },
        )
    val fresh = sorted.filter { !it.repeat }
    return (fresh.ifEmpty { sorted }).take(limit).map { it.suggestion }
}
