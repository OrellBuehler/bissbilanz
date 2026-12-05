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

/**
 * The entry's name and macros as the server reads them: a quick value wins over the
 * food's, the food's over the recipe's (`COALESCE(quick, food, recipe)`), the flat
 * values the server sent last.
 */
fun Entry.resolvedName(): String = quickName ?: food?.name ?: recipe?.name ?: foodName ?: "Unknown"

/**
 * A quick entry with its flat name and macros set from the quick values, as the server
 * resolves them. [resolvedName] and [resolvedCalories] fall back on those flat values
 * once a quick value is cleared, so a local edit of a quick entry has to rewrite them.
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

/** Whether editing this food into [edited] changes what its entries show: name, macros or serving. */
fun Food.changesEntries(edited: Food): Boolean =
    name != edited.name ||
        listOf(calories, protein, carbs, fat, fiber) != listOf(edited.calories, edited.protein, edited.carbs, edited.fat, edited.fiber) ||
        servingSize != edited.servingSize ||
        servingUnit != edited.servingUnit

fun Entry.resolvedCalories(): Double = (quickCalories ?: food?.calories ?: recipe?.calories ?: calories ?: 0.0) * servings

fun Entry.resolvedProtein(): Double = (quickProtein ?: food?.protein ?: recipe?.protein ?: protein ?: 0.0) * servings

fun Entry.resolvedCarbs(): Double = (quickCarbs ?: food?.carbs ?: recipe?.carbs ?: carbs ?: 0.0) * servings

fun Entry.resolvedFat(): Double = (quickFat ?: food?.fat ?: recipe?.fat ?: fat ?: 0.0) * servings

fun Entry.resolvedFiber(): Double = (quickFiber ?: food?.fiber ?: recipe?.fiber ?: fiber ?: 0.0) * servings

fun List<Entry>.totalMacros(): MacroTotals =
    MacroTotals(
        calories = sumOf { it.resolvedCalories() },
        protein = sumOf { it.resolvedProtein() },
        carbs = sumOf { it.resolvedCarbs() },
        fat = sumOf { it.resolvedFat() },
        fiber = sumOf { it.resolvedFiber() },
    )
