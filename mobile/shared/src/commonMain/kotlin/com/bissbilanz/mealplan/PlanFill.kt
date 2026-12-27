package com.bissbilanz.mealplan

import com.bissbilanz.analytics.shiftDate
import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min

/** Below this a food is a snack or a side, not a meal. */
private val MIN_MEAL_KCAL = mapOf("Breakfast" to 100, "Lunch" to 250, "Dinner" to 250)

/** Meals a leftover or a dish that is only liked is offered for. */
private fun isMainMeal(mealType: String) = mealType != "Breakfast" && mealType != "Snacks"

private val RATING_SCORE = mapOf(3 to 1, 4 to 2, 5 to 3)
private const val USUAL_CAP = 5
private const val SHUFFLE = 6
private val WANTED = listOf("fish", "legumes", "produce")

/** FNV-1a over UTF-16 code units, as a number in [0, 1): the same shuffle on every platform. */
private fun noise(text: String): Double {
    var hash = 0x811c9dc5.toInt()
    for (char in text) {
        hash = (hash xor char.code) * 0x01000193
    }
    return hash.toUInt().toDouble() / 4294967296.0
}

private fun keyOf(
    foodId: String?,
    recipeId: String?,
): String? =
    when {
        foodId != null -> "food:$foodId"
        recipeId != null -> "recipe:$recipeId"
        else -> null
    }

private fun keyOf(meal: PlanMeal) = keyOf(meal.foodId, meal.recipeId)

private fun asMeal(pick: FillPick) =
    PlanMeal(
        id = pick.id,
        date = pick.date,
        mealType = pick.mealType,
        foodId = pick.foodId,
        recipeId = pick.recipeId,
        servings = pick.servings,
        people = 1,
        cookedServings = pick.cookedServings,
        leftoverOfId = pick.leftoverOfId,
        name = pick.name,
        calories = pick.calories,
    )

/** The empty slots of a week from today on, by day and in the order of the meal types. */
fun emptySlots(
    meals: List<PlanMeal>,
    date: String,
    today: String,
    mealTypes: List<String>,
): List<PlanSlot> {
    val start = weekStart(date)
    val taken = meals.map { "${it.date}|${it.mealType}" }.toSet()
    return (0..6)
        .map { shiftDate(start, it) }
        .filter { it >= today }
        .flatMap { day -> mealTypes.map { PlanSlot(day, it) } }
        .filter { "${it.date}|${it.mealType}" !in taken }
}

private class Ranked(
    val candidate: FillCandidate,
    val brings: List<String>,
    val near: Boolean,
    val score: Double,
)

/**
 * One dish for every empty slot of the week, from what the user eats: leftovers first,
 * then what is liked, usual for the meal, still missing for a balanced week and close to
 * the calories the day has left. Dishes with one or two stars and sweets are never
 * suggested, and a dish not twice a day. What is cooked is what the picks eat of it. A
 * slot nothing fits stays empty.
 */
fun suggestFill(input: FillInput): List<FillPick> {
    val rules = input.rules
    val seed = input.seed
    val lookup = PlanLookup(input.foods, input.recipes)
    val start = weekStart(input.date)
    val end = shiftDate(start, 6)
    val byKey = input.candidates.associateBy { it.key }
    val slots = emptySlots(input.meals, input.date, input.today, rules.mealTypes)
    val picks = mutableListOf<FillPick>()
    val planned = input.meals.toMutableList()

    fun add(pick: FillPick) {
        picks += pick
        planned += asMeal(pick)
    }
    val amountsOf =
        input.candidates.associate { candidate ->
            val id = candidate.key.substringAfter(':')
            val isRecipe = candidate.key.startsWith("recipe:")
            candidate.key to
                groupAmounts(id.takeUnless { isRecipe }, id.takeIf { isRecipe }, candidate.servings, lookup)
        }

    fun isSweet(key: String) = key.startsWith("food:") && (amountsOf[key]?.get("sweets") ?: 0.0) > 0

    for ((index, slot) in slots.withIndex()) {
        val skipped = input.skip["${slot.date}|${slot.mealType}"].orEmpty()
        val balance = planBalance(planned, input.date, input.foods, input.recipes).groups

        fun valueOf(group: String) = balance.find { it.group == group }?.value ?: 0.0

        fun isMissing(group: String) = (balance.find { it.group == group }?.verdict ?: "below") == "below"
        val week = planned.filter { it.date >= start && it.date <= end }

        fun eaten(key: String) = week.count { keyOf(it) == key }
        val ofDay = planned.filter { it.date == slot.date }

        fun fits(key: String) = ofDay.none { keyOf(it) == key } && eaten(key) < rules.maxPerWeek && key !in skipped

        if (rules.useLeftovers && isMainMeal(slot.mealType)) {
            val cook =
                openLeftovers(planned, slot.date)
                    .map { rest -> rest to planned.first { it.id == rest.mealId } }
                    .firstOrNull { (rest, cook) ->
                        val key = keyOf(cook)
                        key != null &&
                            cook.date < slot.date &&
                            isMainMeal(cook.mealType) &&
                            rest.servings >= cook.servings &&
                            (byKey[key]?.rating ?: 3) >= 3 &&
                            fits(key)
                    }?.second
            if (cook != null) {
                val amounts = groupAmounts(cook.foodId, cook.recipeId, cook.servings, lookup)
                val brings = WANTED.filter { isMissing(it) && (amounts?.get(it) ?: 0.0) > 0 }
                add(
                    FillPick(
                        date = slot.date,
                        mealType = slot.mealType,
                        foodId = cook.foodId,
                        recipeId = cook.recipeId,
                        name = cook.name,
                        servings = cook.servings,
                        cookedServings = null,
                        leftoverOfId = cook.id,
                        calories = cook.calories,
                        rating = byKey[keyOf(cook) ?: ""]?.rating,
                        reasons = listOf("leftover") + brings.take(1),
                        id = input.ids[picks.size],
                    ),
                )
                continue
            }
        }

        val near =
            planned
                .filter { it.date == shiftDate(slot.date, -1) || it.date == shiftDate(slot.date, 1) }
                .map(::keyOf)
                .toSet()
        val openToday = slots.drop(index).count { it.date == slot.date }
        val target =
            input.calorieGoal?.let { goal ->
                (goal - ofDay.fold(0.0) { total, meal -> total + (meal.calories ?: 0.0) * meal.servings }) / openToday
            }

        val best =
            input.candidates
                .filter { candidate ->
                    val rating = candidate.rating
                    candidate.servings > 0 &&
                        candidate.calories * candidate.servings >= (MIN_MEAL_KCAL[slot.mealType] ?: 1) &&
                        (if (rules.onlyRated) (rating ?: 0) >= 4 else rating == null || rating >= 3) &&
                        ((candidate.meals[slot.mealType] ?: 0) > 0 || ((rating ?: 0) >= 4 && isMainMeal(slot.mealType))) &&
                        !(isMainMeal(slot.mealType) && isSweet(candidate.key)) &&
                        fits(candidate.key)
                }.map { candidate ->
                    val count = candidate.meals[slot.mealType] ?: 0
                    val kcal = candidate.calories * candidate.servings
                    val amounts = amountsOf[candidate.key]
                    val brings =
                        WANTED.filter { isMissing(it) && (amounts?.get(it) ?: 0.0) >= (if (it == "produce") 0.5 else 1.0) }
                    val tooMuch =
                        ((amounts?.get("meat") ?: 0.0) > 0 && valueOf("meat") >= MEAT_PER_WEEK) ||
                            ((amounts?.get("fish") ?: 0.0) > 0 && valueOf("fish") >= FISH_PER_WEEK)
                    val off =
                        when {
                            target == null -> 0.0
                            target > 0 -> min(abs(kcal - target) / target, 1.0)
                            else -> 1.0
                        }
                    val score =
                        (RATING_SCORE[candidate.rating] ?: 0) +
                            (min(count, USUAL_CAP).toDouble() / USUAL_CAP) * 2 +
                            brings.sumOf { if (it == "produce") 1.0 else 2.0 } -
                            (if (tooMuch) 4 else 0) -
                            off * 2 +
                            (if (seed == 0L) 0.0 else noise("$seed|${slot.date}|${slot.mealType}|${candidate.key}") * SHUFFLE)
                    Ranked(candidate, brings, candidate.key in near, roundTo(score, 6))
                }.sortedWith(compareBy<Ranked> { it.near }.thenByDescending { it.score }.thenBy { it.candidate.key })
                .firstOrNull() ?: continue

        val candidate = best.candidate
        val id = candidate.key.substringAfter(':')
        val isRecipe = candidate.key.startsWith("recipe:")
        val logs = candidate.meals.values.sum()
        val reason =
            when {
                (candidate.rating ?: 0) >= 4 -> "rated"
                candidate.rating == null && logs == 1 -> "untried"
                else -> "usual"
            }
        val batch =
            min(
                floor(if (isRecipe) lookup.recipes[id]?.totalServings ?: 1.0 else 1.0),
                max(1, rules.maxPerWeek - eaten(candidate.key)) * candidate.servings,
            )
        add(
            FillPick(
                date = slot.date,
                mealType = slot.mealType,
                foodId = id.takeUnless { isRecipe },
                recipeId = id.takeIf { isRecipe },
                name = candidate.name,
                servings = candidate.servings,
                cookedServings = batch.takeIf { rules.useLeftovers && it > candidate.servings },
                leftoverOfId = null,
                calories = candidate.calories,
                rating = candidate.rating,
                reasons = best.brings.take(1) + reason,
                id = input.ids[picks.size],
            ),
        )
    }
    return picks.map { pick ->
        val leftovers = picks.filter { it.leftoverOfId == pick.id }
        if (leftovers.isEmpty()) return@map pick.copy(cookedServings = null)
        pick.copy(cookedServings = leftovers.fold(pick.servings) { total, other -> total + other.servings })
    }
}

/** The planned meals the picks become. */
fun fillDrafts(picks: List<FillPick>): List<PlanMealDraft> =
    picks.map(::asMeal).map { meal ->
        PlanMealDraft(
            id = meal.id,
            date = meal.date,
            mealType = meal.mealType,
            foodId = meal.foodId,
            recipeId = meal.recipeId,
            servings = meal.servings,
            people = meal.people,
            cookedServings = meal.cookedServings,
            leftoverOfId = meal.leftoverOfId,
            quickName = meal.quickName,
            quickCalories = meal.quickCalories,
            quickProtein = meal.quickProtein,
            quickCarbs = meal.quickCarbs,
            quickFat = meal.quickFat,
            quickFiber = meal.quickFiber,
        )
    }

/** How many days of the diary say what the user eats at which meal, and how much of it. */
const val FILL_HISTORY_DAYS = 90

/** An entry with at least this share of a meal's calories is the dish, not a side. */
private const val DISH_SHARE = 0.6

/**
 * What the user can be offered: dishes they had lately, at the amount they had most often,
 * and rated ones they never logged. What was only ever a side is no dish.
 */
fun fillCandidates(
    today: String,
    items: List<FillPoolItem>,
    history: List<FillHistoryEntry>,
): List<FillCandidate> {
    val from = shiftDate(today, 1 - FILL_HISTORY_DAYS)
    val recent = history.filter { it.date >= from && it.date <= today && it.servings > 0 }

    fun slot(entry: FillHistoryEntry) = "${entry.date}|${entry.mealType}"
    val mealCalories = HashMap<String, Double>()
    for (entry in recent) {
        mealCalories[slot(entry)] = (mealCalories[slot(entry)] ?: 0.0) + entry.calories
    }
    val logged = recent.groupBy { it.key }
    return items.mapNotNull { item ->
        val entries = logged[item.key].orEmpty()
        val dishes = entries.filter { it.calories > 0 && it.calories >= mealCalories.getValue(slot(it)) * DISH_SHARE }
        if (dishes.isEmpty() && (entries.isNotEmpty() || item.rating == null)) return@mapNotNull null
        val usual =
            dishes
                .groupingBy { it.servings }
                .eachCount()
                .entries
                .sortedWith(compareByDescending<Map.Entry<Double, Int>> { it.value }.thenByDescending { it.key })
                .firstOrNull()
        FillCandidate(
            key = item.key,
            name = item.name,
            calories = item.calories,
            protein = item.protein,
            rating = item.rating,
            servings = usual?.key ?: 1.0,
            meals = dishes.groupingBy { it.mealType }.eachCount(),
        )
    }
}
