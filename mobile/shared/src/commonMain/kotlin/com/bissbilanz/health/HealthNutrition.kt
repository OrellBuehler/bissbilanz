package com.bissbilanz.health

import com.bissbilanz.analytics.AggRecipe
import com.bissbilanz.api.generated.model.Food
import com.bissbilanz.api.generated.model.SupplementBackingFood
import com.bissbilanz.auth.sha256
import com.bissbilanz.foodpackage.nutrientValues
import com.bissbilanz.util.convertQuantityForMacros
import kotlinx.datetime.LocalDate
import kotlinx.datetime.TimeZone
import kotlinx.datetime.atTime
import kotlinx.datetime.toInstant
import kotlinx.datetime.toLocalDateTime
import kotlin.time.Duration.Companion.hours
import kotlin.time.Instant

/**
 * A logged entry on its way to Apple Health or Health Connect. [own] is what it states itself
 * for one serving, by nutrient key: the five core macros and a quick log's other nutrients.
 */
data class HealthEntry(
    val mealType: String,
    val eatenAt: String?,
    val createdAt: String?,
    val servings: Double,
    val foodId: String?,
    val recipeId: String?,
    val own: Map<String, Double>,
)

/** What one serving of a food holds, by nutrient key. */
data class HealthFood(
    val servingSize: Double,
    val servingUnit: String,
    val nutrients: Map<String, Double>,
)

fun Food.toHealthFood() = HealthFood(servingSize, servingUnit.value, nutrientValues())

/** The food behind a supplement's ingredient, which is in no food list. */
fun SupplementBackingFood.toHealthFood() = HealthFood(servingSize, servingUnit, nutrientValues())

/** One meal as the health app gets it: what it held, by nutrient key, and when it was eaten. */
data class HealthMeal(
    val mealType: String,
    val startMillis: Long,
    val endMillis: Long,
    val amounts: Map<String, Double>,
)

/**
 * The meals of [date] in the order they were eaten, written to the health app by both phones.
 * Entries of one meal type belong together until an hour passes without one, so the snacks of
 * a day stay apart. Entries without a time of that day, such as on a day filled in later, go
 * to the first meal of their type, or to its usual hour where none has a time.
 */
fun healthMeals(
    date: String,
    entries: List<HealthEntry>,
    foods: Map<String, HealthFood>,
    recipes: Map<String, AggRecipe>,
    keys: Set<String>,
): List<HealthMeal> = healthMeals(date, entries, foods, recipes, keys, TimeZone.currentSystemDefault())

internal fun healthMeals(
    date: String,
    entries: List<HealthEntry>,
    foods: Map<String, HealthFood>,
    recipes: Map<String, AggRecipe>,
    keys: Set<String>,
    zone: TimeZone,
): List<HealthMeal> {
    val day = LocalDate.Formats.ISO.parseOrNull(date) ?: return emptyList()
    return entries
        .groupBy { it.mealType }
        .flatMap { (mealType, ofType) ->
            val times = ofType.associateWith { it.loggedAt(day, zone) }
            val sittings = sittings(ofType.mapNotNull { entry -> times[entry]?.let { it to entry } }.sortedBy { it.first })
            val untimed = ofType.filter { times[it] == null }
            val usual = day.atTime(usualHour(mealType), 0).toInstant(zone)
            sittings.ifEmpty { listOf(emptyList()) }.mapIndexed { index, sitting ->
                HealthMeal(
                    mealType = mealType,
                    startMillis = (sitting.firstOrNull()?.first ?: usual).toEpochMilliseconds(),
                    endMillis = (sitting.lastOrNull()?.first ?: usual).toEpochMilliseconds(),
                    amounts = healthTotals(sitting.map { it.second } + if (index == 0) untimed else emptyList(), foods, recipes, keys),
                )
            }
        }.filter { it.amounts.isNotEmpty() }
        .sortedBy { it.startMillis }
}

/**
 * What the phones keep to know whether a day's [content] is already in the health app: a day
 * with every nutrient of every meal would be kilobytes of settings, for each of 30 days.
 */
fun healthMarker(content: String): String = sha256(content.encodeToByteArray()).toHexString()

private val SITTING_GAP = 1.hours

private fun sittings(timed: List<Pair<Instant, HealthEntry>>): List<List<Pair<Instant, HealthEntry>>> {
    val result = mutableListOf<MutableList<Pair<Instant, HealthEntry>>>()
    for (entry in timed) {
        val last = result.lastOrNull()
        if (last != null && entry.first - last.last().first <= SITTING_GAP) last += entry else result += mutableListOf(entry)
    }
    return result
}

/** When it was eaten, else logged, unless that was on another day than the entry's. */
private fun HealthEntry.loggedAt(
    day: LocalDate,
    zone: TimeZone,
): Instant? =
    listOfNotNull(eatenAt, createdAt)
        .firstNotNullOfOrNull { Instant.parseOrNull(it) }
        ?.takeIf { it.toLocalDateTime(zone).date == day }

private fun usualHour(mealType: String): Int =
    when (mealType.lowercase()) {
        "breakfast" -> 8
        "snacks" -> 16
        "dinner" -> 19
        else -> 12
    }

/**
 * What [entries] add up to for each of [keys]. An entry's own value counts first, then its
 * food's, then the sum over its recipe's ingredients. A nutrient nobody states is left out
 * rather than written as zero.
 */
internal fun healthTotals(
    entries: List<HealthEntry>,
    foods: Map<String, HealthFood>,
    recipes: Map<String, AggRecipe>,
    keys: Set<String>,
): Map<String, Double> =
    keys
        .associateWith { key -> entries.sumOf { it.servings * it.perServing(key, foods, recipes) } }
        .filterValues { it > 0 }

private fun HealthEntry.perServing(
    key: String,
    foods: Map<String, HealthFood>,
    recipes: Map<String, AggRecipe>,
): Double =
    own[key]
        ?: foodId?.let(foods::get)?.nutrients?.get(key)
        ?: recipeId?.let(recipes::get)?.perServing(key, foods)
        ?: 0.0

private fun AggRecipe.perServing(
    key: String,
    foods: Map<String, HealthFood>,
): Double? {
    if (totalServings <= 0) return null
    val amounts =
        ingredients.mapNotNull { ingredient ->
            val food = foods[ingredient.foodId]?.takeIf { it.servingSize > 0 } ?: return@mapNotNull null
            val perServing = food.nutrients[key] ?: return@mapNotNull null
            perServing * convertQuantityForMacros(ingredient.quantity, ingredient.servingUnit, food.servingUnit) / food.servingSize
        }
    return if (amounts.isEmpty()) null else amounts.sum() / totalServings
}
