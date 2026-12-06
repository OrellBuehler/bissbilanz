package com.bissbilanz.analytics

import com.bissbilanz.model.Entry
import com.bissbilanz.model.Food
import com.bissbilanz.model.Goals
import com.bissbilanz.model.Preferences
import com.bissbilanz.model.Recipe
import com.bissbilanz.util.totalMacros

/** How far back the diary is read for what the user logs and how much of it. */
const val FIT_HISTORY_DAYS = 90

/** A food or a recipe "Fits what's left" offers in Log food, with the amount the rule proposes. */
data class FitSuggestion(
    val food: Food?,
    val recipe: Recipe?,
    val suggestion: BudgetSuggestion,
)

private fun Entry.budgetKey(): String? = foodId?.let { "food:$it" } ?: recipeId?.let { "recipe:$it" }

private val newestFirst = compareByDescending<Entry> { it.date }.thenByDescending { it.createdAt.orEmpty() }

/**
 * The foods and recipes Log food already lists (recents, favourites and whatever the diary holds)
 * as suggestion candidates: each with the amount the user usually logs of it and how often they
 * did, read from [history]; one serving when the diary has none. Mirrors the web's
 * budgetCandidates (src/lib/components/entries/log-food/suggestions.ts).
 */
fun budgetCandidates(
    foods: List<Food>,
    recipes: List<Recipe>,
    history: List<Entry>,
): List<BudgetCandidate> {
    val logged = history.groupBy { it.budgetKey() }

    fun candidate(
        key: String,
        perServing: BudgetMacros,
    ): BudgetCandidate {
        val entries = logged[key].orEmpty().sortedWith(newestFirst)
        return BudgetCandidate(key, perServing, usualServings(entries.map { it.servings }) ?: 1.0, entries.size)
    }
    val fromFoods = foods.map { candidate("food:${it.id}", BudgetMacros(it.calories, it.protein, it.carbs, it.fat, it.fiber)) }
    val fromRecipes = recipes.map { candidate("recipe:${it.id}", BudgetMacros(it.calories, it.protein, it.carbs, it.fat, it.fiber)) }
    return (fromFoods + fromRecipes).distinctBy { it.key }
}

/** What "Fits what's left" shows for the day and meal Log food logs to. */
fun fitSuggestions(
    date: String,
    today: String,
    goals: Goals?,
    activityCalories: Int?,
    preferences: Preferences?,
    dayEntries: List<Entry>,
    mealType: String,
    foods: List<Food>,
    recipes: List<Recipe>,
    history: List<Entry>,
): List<FitSuggestion> {
    val eaten = dayEntries.totalMacros()
    val suggestions =
        suggestForRemainingBudget(
            date = date,
            today = today,
            goals = goals,
            activityCalories = activityCalories,
            activityEnabled = preferences?.activityGoalAdjustment ?: false,
            creditPercent = preferences?.activityCreditPercent ?: 100,
            eaten = BudgetMacros(eaten.calories, eaten.protein, eaten.carbs, eaten.fat, eaten.fiber),
            mealType = mealType,
            loggedToday = dayEntries.mapNotNull { entry -> entry.budgetKey()?.let { BudgetLoggedEntry(it, entry.mealType) } },
            candidates = budgetCandidates(foods, recipes, history),
        )
    val foodsById = foods.distinctBy { it.id }.associateBy { "food:${it.id}" }
    val recipesById = recipes.distinctBy { it.id }.associateBy { "recipe:${it.id}" }
    return suggestions.mapNotNull { suggestion ->
        foodsById[suggestion.key]?.let { FitSuggestion(it, null, suggestion) }
            ?: recipesById[suggestion.key]?.let { FitSuggestion(null, it, suggestion) }
    }
}
