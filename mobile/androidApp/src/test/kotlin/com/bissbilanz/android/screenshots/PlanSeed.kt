package com.bissbilanz.android.screenshots

import com.bissbilanz.api.generated.model.PlannedMealUpsert
import com.bissbilanz.mealplan.ShoppingInput
import com.bissbilanz.mealplan.rebuildShoppingList
import com.bissbilanz.mealplan.toPlan
import com.bissbilanz.repository.MealPlanRepository
import com.bissbilanz.repository.RecipeRepository
import com.bissbilanz.repository.ShoppingRepository
import com.bissbilanz.userdata.UserDataDatabase
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import org.koin.core.context.GlobalContext

/** A planned week on the demo diary, whose today is Monday 30 November 2026. */
object PlanSeed {
    const val TODAY = "2026-11-30"
    const val SUNDAY = "2026-12-06"

    val mealPlan: MealPlanRepository get() = GlobalContext.get().get()
    val shopping: ShoppingRepository get() = GlobalContext.get().get()

    private fun foodId(name: String): String =
        GlobalContext
            .get()
            .get<UserDataDatabase>()
            .userDataDatabaseQueries
            .selectAllFoods()
            .executeAsList()
            .first { it.name == name }
            .id

    private fun recipeId(name: String): String =
        runBlocking {
            GlobalContext
                .get()
                .get<RecipeRepository>()
                .allRecipes()
                .first()
                .first { it.name == name }
                .id
        }

    fun week(german: Boolean = false) =
        runBlocking {
            val bowl = recipeId(if (german) "Poulet-Reis-Bowl" else "Chicken rice bowl")
            val salmon = foodId(if (german) "Lachsfilet" else "Salmon fillet")
            val chicken = foodId(if (german) "Pouletbrust" else "Chicken breast")
            val cook =
                mealPlan.add(
                    PlannedMealUpsert(
                        date = TODAY,
                        mealType = "Dinner",
                        recipeId = bowl,
                        servings = 2.0,
                        cookedServings = 6.0,
                    ),
                )
            mealPlan.add(
                PlannedMealUpsert(date = "2026-12-01", mealType = "Lunch", recipeId = bowl, leftoverOfId = cook.id),
            )
            mealPlan.add(PlannedMealUpsert(date = "2026-12-01", mealType = "Dinner", foodId = salmon, people = 3))
            mealPlan.add(PlannedMealUpsert(date = "2026-12-02", mealType = "Dinner", foodId = chicken))
            mealPlan.add(
                PlannedMealUpsert(
                    date = "2026-12-04",
                    mealType = "Dinner",
                    quickName = if (german) "Auswärts essen" else "Eating out",
                    quickCalories = 900.0,
                ),
            )
        }

    /** The week's list with one own and one ticked item. */
    fun list(german: Boolean = false) =
        runBlocking {
            val meals = mealPlan.mealsOnce(TODAY, SUNDAY).map { it.toPlan() }
            val sources = shopping.sources(meals)
            val input = ShoppingInput(TODAY, SUNDAY, meals, sources.foods, sources.recipes)
            shopping.apply(rebuildShoppingList(input, TODAY, emptyList(), List(30) { "item-$it" }))
            shopping.addOwn(if (german) "Backpapier" else "Baking paper")
            shopping.itemsOnce().firstOrNull { it.fromPlan }?.let { shopping.setChecked(listOf(it.id), true) }
        }
}
