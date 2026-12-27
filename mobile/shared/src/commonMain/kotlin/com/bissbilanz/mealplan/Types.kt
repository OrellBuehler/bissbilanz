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

data class ShoppingGroup(
    val department: String,
    val labels: List<String>,
    val words: List<String>,
)
