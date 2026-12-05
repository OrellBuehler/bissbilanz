package com.bissbilanz.util

import com.bissbilanz.api.generated.model.Food
import com.bissbilanz.model.Entry
import com.bissbilanz.model.MacroTotals

object DefaultGoals {
    const val CALORIES = 2000.0
    const val PROTEIN = 150.0
    const val CARBS = 250.0
    const val FAT = 65.0
    const val FIBER = 30.0
}

fun Entry.resolvedName(): String = food?.name ?: recipe?.name ?: foodName ?: quickName ?: "Unknown"

/**
 * A quick entry with its flat name and macros set from the quick values, as the server
 * resolves them. Those flat values win over the quick ones in [resolvedName] and
 * [resolvedCalories], so a local edit of a quick entry has to rewrite them.
 */
fun Entry.withQuickValuesResolved(): Entry =
    if (foodId != null || recipeId != null) {
        this
    } else {
        copy(
            foodName = quickName,
            calories = quickCalories ?: 0.0,
            protein = quickProtein ?: 0.0,
            carbs = quickCarbs ?: 0.0,
            fat = quickFat ?: 0.0,
            fiber = quickFiber ?: 0.0,
        )
    }

/**
 * The entry as the server returns it once its food reads [food]: entries are joined to
 * the current food on every read, so a food edit changes the name, macros and serving of
 * the entries that log it, with a quick value still winning over the food's. A food
 * snapshot taken when the entry was logged locally is replaced too.
 */
fun Entry.withCurrentFood(food: Food): Entry =
    copy(
        food = this.food?.let { food },
        foodName = quickName ?: food.name,
        calories = quickCalories ?: food.calories,
        protein = quickProtein ?: food.protein,
        carbs = quickCarbs ?: food.carbs,
        fat = quickFat ?: food.fat,
        fiber = quickFiber ?: food.fiber,
        servingSize = food.servingSize,
        servingUnit = food.servingUnit.value,
    )

fun Entry.resolvedCalories(): Double {
    val food = food
    val recipe = recipe
    return when {
        food != null -> food.calories * servings
        recipe != null -> recipe.calories * servings
        calories != null -> calories * servings
        else -> (quickCalories ?: 0.0) * servings
    }
}

fun Entry.resolvedProtein(): Double {
    val food = food
    val recipe = recipe
    return when {
        food != null -> food.protein * servings
        recipe != null -> recipe.protein * servings
        protein != null -> protein * servings
        else -> (quickProtein ?: 0.0) * servings
    }
}

fun Entry.resolvedCarbs(): Double {
    val food = food
    val recipe = recipe
    return when {
        food != null -> food.carbs * servings
        recipe != null -> recipe.carbs * servings
        carbs != null -> carbs * servings
        else -> (quickCarbs ?: 0.0) * servings
    }
}

fun Entry.resolvedFat(): Double {
    val food = food
    val recipe = recipe
    return when {
        food != null -> food.fat * servings
        recipe != null -> recipe.fat * servings
        fat != null -> fat * servings
        else -> (quickFat ?: 0.0) * servings
    }
}

fun Entry.resolvedFiber(): Double {
    val food = food
    val recipe = recipe
    return when {
        food != null -> food.fiber * servings
        recipe != null -> recipe.fiber * servings
        fiber != null -> fiber * servings
        else -> (quickFiber ?: 0.0) * servings
    }
}

fun List<Entry>.totalMacros(): MacroTotals =
    MacroTotals(
        calories = sumOf { it.resolvedCalories() },
        protein = sumOf { it.resolvedProtein() },
        carbs = sumOf { it.resolvedCarbs() },
        fat = sumOf { it.resolvedFat() },
        fiber = sumOf { it.resolvedFiber() },
    )
