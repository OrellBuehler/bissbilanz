package com.bissbilanz.analytics

import com.bissbilanz.model.Entry
import com.bissbilanz.model.Food
import com.bissbilanz.model.Goals
import com.bissbilanz.model.Recipe
import com.bissbilanz.repository.LoggedAmount
import com.bissbilanz.test.TestFixtures
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertSame
import kotlin.test.assertTrue

private fun food(
    id: String,
    macros: List<Double> = listOf(100.0, 10.0, 10.0, 2.0, 1.0),
): Food {
    val (calories, protein, carbs, fat) = macros
    return TestFixtures.food(id = id, name = id).copy(calories = calories, protein = protein, carbs = carbs, fat = fat, fiber = macros[4])
}

private fun recipe(
    id: String,
    macros: List<Double>,
    isFavorite: Boolean = false,
): Recipe {
    val (calories, protein, carbs, fat) = macros
    return Recipe(
        id = id,
        userId = "user-1",
        name = id,
        totalServings = 4.0,
        isFavorite = isFavorite,
        imageUrl = null,
        calories = calories,
        protein = protein,
        carbs = carbs,
        fat = fat,
        fiber = macros[4],
        ingredients = emptyList(),
    )
}

private fun logged(
    key: String,
    servings: Double,
    date: String,
    loggedAt: Long? = null,
): LoggedAmount {
    val (kind, id) = key.split(":")
    return LoggedAmount(
        id = "$key-$date-$loggedAt-$servings",
        foodId = id.takeIf { kind == "food" },
        recipeId = id.takeIf { kind == "recipe" },
        servings = servings,
        date = date,
        loggedAt = loggedAt,
    )
}

/** One entry standing for what the day holds: kcal, protein, carbs, fat, fiber. */
private fun dayEntry(
    key: String?,
    mealType: String,
    macros: List<Double>,
): Entry {
    val (calories, protein, carbs, fat) = macros
    val base =
        if (key !=
            null
        ) {
            val (kind, id) = key.split(":")
            Entry(
                id = key,
                foodId = id.takeIf { kind == "food" },
                recipeId = id.takeIf { kind == "recipe" },
                date = "2026-06-10",
                mealType = mealType,
                servings = 1.0,
            )
        } else {
            Entry(id = "quick", date = "2026-06-10", mealType = mealType, servings = 1.0)
        }
    return base.copy(quickCalories = calories, quickProtein = protein, quickCarbs = carbs, quickFat = fat, quickFiber = macros[4])
}

private val GOALS = Goals(calorieGoal = 2000.0, proteinGoal = 150.0, carbGoal = 250.0, fatGoal = 70.0, fiberGoal = 30.0)

class BudgetCandidatesTest {
    @Test
    fun theUsualAmountAndTheCountComeFromTheDiaryNewestFirst() {
        val history =
            listOf(
                logged("food:skyr", 1.0, "2026-06-01", 1_780_300_000_000),
                logged("food:skyr", 1.5, "2026-06-03", 1_780_400_000_000),
                logged("food:skyr", 1.0, "2026-06-05", 1_780_500_000_000),
                logged("food:skyr", 1.5, "2026-06-05", 1_780_600_000_000),
                logged("recipe:chili", 2.0, "2026-06-04"),
                logged("food:skyr", 3.0, "2026-03-12"),
                logged("food:skyr", 3.0, "2026-03-12", 1),
            )

        val candidates =
            fitCandidates("2026-06-10", listOf(food("skyr")), listOf(recipe("chili", listOf(100.0, 10.0, 10.0, 2.0, 1.0))), history)

        // 1 and 1.5 were each logged twice in the 90 days; 1.5 was the latest.
        val perServing = BudgetMacros(100.0, 10.0, 10.0, 2.0, 1.0)
        assertEquals(
            listOf(
                BudgetCandidate("food:skyr", perServing, usualServings = 1.5, logCount = 4),
                BudgetCandidate("recipe:chili", perServing, usualServings = 2.0, logCount = 1),
            ),
            candidates,
        )
    }

    @Test
    fun withoutHistoryOneServingAndRepeatsCountOnce() {
        val candidates =
            fitCandidates(
                "2026-06-10",
                listOf(food("apple"), food("apple", listOf(999.0, 0.0, 0.0, 0.0, 0.0))),
                emptyList(),
                listOf(
                    logged("food:other", 2.0, "2026-06-01"),
                    LoggedAmount(id = "quick", foodId = null, recipeId = null, servings = 3.0, date = "2026-06-01", loggedAt = null),
                ),
            )

        assertEquals(listOf(BudgetCandidate("food:apple", BudgetMacros(100.0, 10.0, 10.0, 2.0, 1.0), 1.0, 0)), candidates)
    }
}

class FitSuggestionsTest {
    private val skyr = food("skyr", listOf(98.0, 16.0, 6.0, 0.2, 0.0))
    private val pasta = food("pasta", listOf(360.0, 12.0, 72.0, 1.5, 3.0))
    private val chili = recipe("chili", listOf(450.0, 35.0, 40.0, 14.0, 9.0))

    private fun suggest(
        dayEntries: List<Entry>,
        date: String = "2026-06-10",
        goals: Goals? = GOALS,
        activityCalories: Int? = null,
        activityOn: Boolean = false,
    ) = fitSuggestions(
        date = date,
        today = "2026-06-10",
        goals = goals,
        activityCalories = activityCalories,
        preferences = TestFixtures.preferences().copy(activityGoalAdjustment = activityOn, activityCreditPercent = 50),
        dayEntries = dayEntries,
        mealType = "Lunch",
        foods = listOf(skyr, pasta),
        recipes = listOf(chili),
        history = listOf(logged("food:skyr", 1.5, "2026-06-09")),
    )

    @Test
    fun ranksTheCandidatesAndHandsBackWhatTheyAre() {
        val suggestions =
            suggest(
                listOf(
                    dayEntry("food:pasta", "Breakfast", listOf(1000.0, 30.0, 150.0, 30.0, 10.0)),
                    dayEntry(null, "Lunch", listOf(500.0, 30.0, 50.0, 20.0, 5.0)),
                ),
            )

        // 500 kcal left and protein furthest behind: the chili closes most of it.
        assertEquals(
            listOf(
                Triple("recipe:chili", 1.0, BudgetMacro.PROTEIN),
                Triple("food:skyr", 1.5, BudgetMacro.PROTEIN),
                Triple("food:pasta", 1.0, BudgetMacro.PROTEIN),
            ),
            suggestions.map { Triple(it.suggestion.key, it.suggestion.servings, it.suggestion.helps) },
        )
        assertSame(chili, suggestions[0].recipe)
        assertSame(skyr, suggestions[1].food)
    }

    @Test
    fun whatThisMealAlreadyHasTodayIsNotSuggestedAgain() {
        val suggestions = suggest(listOf(dayEntry("recipe:chili", "lunch", listOf(1500.0, 60.0, 200.0, 50.0, 15.0))))

        assertEquals(listOf("food:skyr", "food:pasta"), suggestions.map { it.suggestion.key })
    }

    @Test
    fun activitySwitchedOnInThePreferencesRaisesTheBudget() {
        val day = listOf(dayEntry(null, "Breakfast", listOf(1950.0, 100.0, 200.0, 60.0, 20.0)))

        assertEquals(emptyList(), suggest(day, activityCalories = 400))
        // 2000 + 400 × 50 % leaves 250 kcal: the chili fits at half its usual serving.
        assertEquals(
            listOf("recipe:chili" to 0.5, "food:skyr" to 1.5, "food:pasta" to 0.5),
            suggest(day, activityCalories = 400, activityOn = true).map { it.suggestion.key to it.suggestion.servings },
        )
    }

    @Test
    fun anotherDayOrNoGoalsSuggestsNothing() {
        assertTrue(suggest(emptyList(), date = "2026-06-09").isEmpty())
        assertTrue(suggest(emptyList(), goals = null).isEmpty())
    }
}
