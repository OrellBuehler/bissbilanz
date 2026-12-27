package com.bissbilanz.mealplan

import kotlinx.serialization.Serializable

/** What the rules read of a planned meal; `servings` and the nutrients are per person and serving. */
@Serializable
data class PlanMeal(
    val id: String,
    val date: String,
    val mealType: String,
    val foodId: String? = null,
    val recipeId: String? = null,
    val servings: Double = 1.0,
    val people: Int = 1,
    val cookedServings: Double? = null,
    val leftoverOfId: String? = null,
    val quickName: String? = null,
    val quickCalories: Double? = null,
    val quickProtein: Double? = null,
    val quickCarbs: Double? = null,
    val quickFat: Double? = null,
    val quickFiber: Double? = null,
    val name: String = "",
    val calories: Double? = null,
    val protein: Double? = null,
    val carbs: Double? = null,
    val fat: Double? = null,
    val fiber: Double? = null,
    val logged: Boolean = false,
)

@Serializable
data class PlanMealDraft(
    val id: String,
    val date: String,
    val mealType: String,
    val foodId: String?,
    val recipeId: String?,
    val servings: Double,
    val people: Int,
    val cookedServings: Double?,
    val leftoverOfId: String?,
    val quickName: String?,
    val quickCalories: Double?,
    val quickProtein: Double?,
    val quickCarbs: Double?,
    val quickFat: Double?,
    val quickFiber: Double?,
)

@Serializable
data class PlanNutrition(
    val calories: Double,
    val protein: Double,
    val carbs: Double,
    val fat: Double,
    val fiber: Double,
)

@Serializable
data class PlanDay(
    val date: String,
    val meals: Int,
    val calories: Double,
    val protein: Double,
    val carbs: Double,
    val fat: Double,
    val fiber: Double,
)

@Serializable
data class PlanWeek(
    val start: String,
    val end: String,
    val isoWeek: Int,
    val days: List<PlanDay>,
    val plannedDays: Int,
    val average: PlanNutrition?,
)

@Serializable
data class Leftover(
    val mealId: String,
    val servings: Double,
)

@Serializable
data class PlannedEntry(
    val plannedMealId: String,
    val date: String,
    val mealType: String,
    val servings: Double,
    val foodId: String? = null,
    val recipeId: String? = null,
    val quickName: String? = null,
    val quickCalories: Double? = null,
    val quickProtein: Double? = null,
    val quickCarbs: Double? = null,
    val quickFat: Double? = null,
    val quickFiber: Double? = null,
)

@Serializable
data class PlanFood(
    val id: String,
    val name: String,
    val brand: String? = null,
    val servingSize: Double,
    val servingUnit: String,
    val labels: List<String> = emptyList(),
)

@Serializable
data class PlanIngredient(
    val foodId: String,
    val quantity: Double,
    val servingUnit: String,
)

@Serializable
data class PlanRecipe(
    val id: String,
    val name: String,
    val totalServings: Double,
    val ingredients: List<PlanIngredient>,
)

@Serializable
data class ShoppingUse(
    val date: String,
    val mealType: String,
    val name: String? = null,
    val amount: Double? = null,
    val count: Double? = null,
)

@Serializable
data class PlanItem(
    val id: String,
    val name: String,
    val key: String,
    val amount: Double? = null,
    val unit: String? = null,
    val count: Double? = null,
    val category: String,
    val fromPlan: Boolean = false,
    val uses: List<ShoppingUse> = emptyList(),
    val checked: Boolean = false,
)

@Serializable
data class PlanPref(
    val key: String,
    val name: String? = null,
    val category: String? = null,
    val pantry: Boolean? = null,
)

@Serializable
data class ShoppingNeed(
    val key: String,
    val name: String,
    val category: String,
    val unit: String?,
    val amount: Double?,
    val count: Double?,
    val uses: List<ShoppingUse>,
    val staple: Boolean,
    val pantry: Boolean,
)

data class FoodTerms(
    val labels: List<String>,
    val words: List<String>,
)

data class BalanceTerms(
    val terms: FoodTerms,
    val not: FoodTerms,
)

data class ShoppingGroup(
    val department: String,
    val labels: List<String>,
    val words: List<String>,
)

@Serializable
data class BalanceRow(
    val group: String,
    /** Portions per day (`produce`, `sweets`), meals per week (`legumes`, `meat`, `fish`) or days (`nuts`). */
    val value: Double,
    val verdict: String,
)

@Serializable
data class PlanBalance(
    /** Days with at least one meal whose foods are known. */
    val days: Int,
    /** Meals that could not be counted: estimates, notes and dishes with unknown foods. */
    val uncounted: Int,
    /** Empty while there is nothing to count. */
    val groups: List<BalanceRow>,
    val met: Int,
)

@Serializable
data class PlanSlot(
    val date: String,
    val mealType: String,
)

@Serializable
data class FillCandidate(
    /** `food:<id>` or `recipe:<id>` */
    val key: String,
    val name: String,
    val calories: Double,
    val protein: Double,
    val rating: Int? = null,
    /** The amount the user usually eats. */
    val servings: Double,
    /** How often it was the dish of a meal in the last 90 days, by meal type. */
    val meals: Map<String, Int>,
)

@Serializable
data class FillRules(
    /** The meal types to fill, in the user's order. */
    val mealTypes: List<String>,
    /** Only dishes with four or five stars. */
    val onlyRated: Boolean,
    /** How often a dish may be eaten in the week, leftovers included. */
    val maxPerWeek: Int,
    val useLeftovers: Boolean,
)

@Serializable
data class FillPick(
    val date: String,
    val mealType: String,
    val foodId: String? = null,
    val recipeId: String? = null,
    val name: String,
    val servings: Double,
    val cookedServings: Double? = null,
    /** The planned meal, or an earlier pick by its `id`, this eats the rest of. */
    val leftoverOfId: String? = null,
    val calories: Double? = null,
    val rating: Int? = null,
    val reasons: List<String>,
    val id: String,
)

@Serializable
data class FillInput(
    /** A day of the week to fill. */
    val date: String,
    /** Days before it are not filled. */
    val today: String,
    /** The planned meals of the week and of the days before it whose leftovers may be left. */
    val meals: List<PlanMeal>,
    val candidates: List<FillCandidate>,
    val foods: List<PlanFood> = emptyList(),
    val recipes: List<PlanRecipe> = emptyList(),
    val rules: FillRules,
    val calorieGoal: Double? = null,
    /** 0 for the first suggestion; any other number shuffles it. */
    val seed: Long = 0,
    /** Dishes swapped away, by slot (`2026-12-29|Dinner`). */
    val skip: Map<String, List<String>> = emptyMap(),
    /** Ids for the picks: one for every slot of `emptySlots`. */
    val ids: List<String>,
)

@Serializable
data class FillPoolItem(
    val key: String,
    val name: String,
    val calories: Double,
    val protein: Double,
    val rating: Int? = null,
)

@Serializable
data class FillHistoryEntry(
    /** The food or recipe; null for an estimate, which still counts for its meal's calories. */
    val key: String? = null,
    val date: String,
    val mealType: String,
    val servings: Double,
    /** Of the whole entry. */
    val calories: Double,
)
