package com.bissbilanz.android.health

import com.bissbilanz.api.generated.model.Food
import com.bissbilanz.api.generated.model.RecipeIngredient
import com.bissbilanz.api.generated.model.Supplement
import com.bissbilanz.api.generated.model.SupplementBackingFood
import com.bissbilanz.model.Entry
import com.bissbilanz.model.Recipe
import com.bissbilanz.model.SupplementIngredient
import com.bissbilanz.repository.FoodRepository
import com.bissbilanz.repository.RecipeRepository
import com.bissbilanz.repository.SupplementRepository
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import kotlinx.coroutines.test.runTest
import kotlin.test.Test
import kotlin.test.assertEquals

/** Where the vitamins and minerals of a day's entries come from. */
class HealthNutritionReaderTest {
    private val foods =
        mockk<FoodRepository> {
            coEvery { cachedFoods(any()) } answers { listOf(spinach).filter { it.id in firstArg<Collection<String>>() } }
        }
    private val recipes = mockk<RecipeRepository>()
    private val supplements = mockk<SupplementRepository> { coEvery { cachedSupplements() } returns listOf(ironTablet) }
    private val reader = HealthNutritionReader(foods, recipes, supplements)

    private suspend fun iron(vararg entries: Entry) = reader.meals(DAY, entries.toList(), setOf("iron")).single().amounts["iron"]

    private fun entry(
        foodId: String? = null,
        recipeId: String? = null,
    ) = Entry(id = "e1", mealType = "Lunch", servings = 2.0, foodId = foodId, recipeId = recipeId)

    @Test
    fun `an entry from the server finds its food and the one behind a supplement`() =
        runTest {
            assertEquals(6.0, iron(entry(foodId = spinach.id)))
            assertEquals(28.0, iron(entry(foodId = "iron-tablet")))
        }

    @Test
    fun `a recipe never opened here is asked for once its ingredients are needed`() =
        runTest {
            every { recipes.getRecipeCached("soup") } returnsMany listOf(soup.copy(ingredients = emptyList()), soup)
            coEvery { recipes.getRecipe("soup") } returns soup

            repeat(2) { assertEquals(3.0, iron(entry(recipeId = "soup"))) }

            coVerify(exactly = 1) { recipes.getRecipe("soup") }
        }

    @Test
    fun `a recipe that cannot be had leaves the rest of the day`() =
        runTest {
            every { recipes.getRecipeCached("soup") } returns null
            coEvery { recipes.getRecipe("soup") } throws IllegalStateException("offline")

            assertEquals(6.0, iron(entry(recipeId = "soup"), entry(foodId = spinach.id)))
        }

    @Test
    fun `the macros come from the entry and no food is read while no nutrient is switched on`() =
        runTest {
            val meal = reader.meals(DAY, listOf(entry(foodId = spinach.id).copy(calories = 23.0, fiber = 2.5)), emptySet()).single()
            assertEquals(mapOf("calories" to 46.0, "fiber" to 5.0), meal.amounts)
            coVerify(exactly = 0) { foods.cachedFoods(any()) }
        }

    private companion object {
        const val DAY = "2026-06-11"
        val spinach =
            Food(
                id = "spinach",
                userId = "user-1",
                name = "Spinach",
                brand = null,
                servingSize = 100.0,
                servingUnit = Food.ServingUnit.g,
                calories = 23.0,
                protein = 2.9,
                carbs = 1.0,
                fat = 0.4,
                fiber = 2.2,
                barcode = null,
                nutriScore = null,
                novaGroup = null,
                additives = null,
                ingredientsText = null,
                imageUrl = null,
                iron = 3.0,
            )
        val soup =
            Recipe(
                id = "soup",
                userId = "user-1",
                name = "Soup",
                totalServings = 2.0,
                isFavorite = false,
                imageUrl = null,
                calories = 23.0,
                protein = 2.9,
                carbs = 1.0,
                fat = 0.4,
                fiber = 2.2,
                ingredients =
                    listOf(
                        RecipeIngredient(
                            foodId = "spinach",
                            quantity = 100.0,
                            servingUnit = RecipeIngredient.ServingUnit.g,
                            sortOrder = 0,
                        ),
                    ),
            )
        val ironTablet =
            Supplement(
                id = "s1",
                userId = "user-1",
                name = "Iron",
                scheduleType = Supplement.ScheduleType.daily,
                scheduleDays = null,
                scheduleStartDate = null,
                isActive = true,
                sortOrder = 0,
                timeOfDay = null,
                ingredients =
                    listOf(
                        SupplementIngredient(
                            id = "si1",
                            supplementId = "s1",
                            foodId = "iron-tablet",
                            servings = 1.0,
                            sortOrder = 0,
                            food =
                                SupplementBackingFood(
                                    id = "iron-tablet",
                                    name = "Iron",
                                    brand = null,
                                    kind = "supplement",
                                    servingSize = 1.0,
                                    servingUnit = "g",
                                    calories = 0.0,
                                    protein = 0.0,
                                    carbs = 0.0,
                                    fat = 0.0,
                                    fiber = 0.0,
                                    iron = 14.0,
                                ),
                        ),
                    ),
            )
    }
}
