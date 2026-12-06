package com.bissbilanz.analytics

import com.bissbilanz.model.Entry
import com.bissbilanz.model.Food
import com.bissbilanz.model.Goals
import com.bissbilanz.model.Preferences
import com.bissbilanz.model.Recipe
import com.bissbilanz.repository.LoggedAmount
import com.bissbilanz.util.totalMacros

/** A food or a recipe "Fits what's left" offers in Log food, with the amount the rule proposes. */
data class FitSuggestion(
    val food: Food?,
    val recipe: Recipe?,
    val suggestion: BudgetSuggestion,
)

private fun budgetKey(
    foodId: String?,
    recipeId: String?,
): String? = foodId?.let { "food:$it" } ?: recipeId?.let { "recipe:$it" }

/**
 * The foods and recipes Log food already lists (recents, favourites and whatever the diary holds)
 * as suggestion candidates, by the shared [budgetCandidates] rule. The mirror keeps no last amount
 * for a recent food, so without history one serving stands in. Mirrors the web's fitCandidates
 * (src/lib/components/entries/log-food/suggestions.ts).
 */
fun fitCandidates(
    today: String,
    foods: List<Food>,
    recipes: List<Recipe>,
    history: List<LoggedAmount>,
): List<BudgetCandidate> {
    val items =
        foods.map { BudgetPoolItem("food:${it.id}", BudgetMacros(it.calories, it.protein, it.carbs, it.fat, it.fiber), null) } +
            recipes.map { BudgetPoolItem("recipe:${it.id}", BudgetMacros(it.calories, it.protein, it.carbs, it.fat, it.fiber), null) }
    val logged =
        history.mapNotNull { amount ->
            val key = budgetKey(amount.foodId, amount.recipeId) ?: return@mapNotNull null
            BudgetHistoryEntry(amount.id, key, amount.servings, amount.date, amount.loggedAt)
        }
    return budgetCandidates(today, items, logged)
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
    history: List<LoggedAmount>,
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
            loggedToday =
                dayEntries.mapNotNull { entry ->
                    budgetKey(entry.foodId, entry.recipeId)?.let { BudgetLoggedEntry(it, entry.mealType) }
                },
            candidates = fitCandidates(today, foods, recipes, history),
        )
    val foodsById = foods.distinctBy { it.id }.associateBy { "food:${it.id}" }
    val recipesById = recipes.distinctBy { it.id }.associateBy { "recipe:${it.id}" }
    return suggestions.mapNotNull { suggestion ->
        foodsById[suggestion.key]?.let { FitSuggestion(it, null, suggestion) }
            ?: recipesById[suggestion.key]?.let { FitSuggestion(null, it, suggestion) }
    }
}
