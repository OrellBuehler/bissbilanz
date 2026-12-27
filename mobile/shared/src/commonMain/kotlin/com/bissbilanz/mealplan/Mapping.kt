package com.bissbilanz.mealplan

import com.bissbilanz.api.generated.model.PlannedMeal
import com.bissbilanz.api.generated.model.ShoppingItem
import com.bissbilanz.api.generated.model.ShoppingItemUse
import com.bissbilanz.api.generated.model.ShoppingPref
import com.bissbilanz.api.generated.model.ShoppingUseInput
import com.bissbilanz.model.Food
import com.bissbilanz.model.Recipe

fun PlannedMeal.toPlan(): PlanMeal =
    PlanMeal(
        id = id,
        date = date,
        mealType = mealType,
        foodId = foodId,
        recipeId = recipeId,
        servings = servings,
        people = people,
        cookedServings = cookedServings,
        leftoverOfId = leftoverOfId,
        quickName = quickName,
        quickCalories = quickCalories,
        quickProtein = quickProtein,
        quickCarbs = quickCarbs,
        quickFat = quickFat,
        quickFiber = quickFiber,
        name = name,
        calories = calories,
        protein = protein,
        carbs = carbs,
        fat = fat,
        fiber = fiber,
        logged = logged,
    )

private fun ShoppingItemUse.toPlan() = ShoppingUse(date, mealType, name, amount, count)

fun ShoppingUse.toInput(): ShoppingUseInput = ShoppingUseInput(date, mealType, name, amount, count)

fun ShoppingItem.toPlan(): PlanItem =
    PlanItem(
        id = id,
        name = name,
        key = key,
        amount = amount,
        unit = unit,
        count = count,
        category = category,
        fromPlan = fromPlan,
        uses = uses.map { it.toPlan() },
        checked = checked,
    )

fun ShoppingPref.toPlan(): PlanPref = PlanPref(key, name, category, pantry)

fun Food.toPlanFood(): PlanFood =
    PlanFood(
        id = id,
        name = name,
        brand = brand,
        servingSize = servingSize,
        servingUnit = servingUnit.value,
        labels = labels.orEmpty(),
    )

fun Recipe.toPlanRecipe(): PlanRecipe =
    PlanRecipe(
        id = id,
        name = name,
        totalServings = totalServings,
        ingredients = ingredients.map { PlanIngredient(it.foodId, it.quantity, it.servingUnit.value) },
    )
