package com.bissbilanz.recap

import com.bissbilanz.api.generated.model.SleepEntry
import com.bissbilanz.model.Entry
import com.bissbilanz.userdata.UserDataDatabase
import com.bissbilanz.util.decodeOrNull
import com.bissbilanz.util.decodePreferencesOrNull
import com.bissbilanz.util.resolvedCalories
import com.bissbilanz.util.resolvedCarbs
import com.bissbilanz.util.resolvedFat
import com.bissbilanz.util.resolvedFiber
import com.bissbilanz.util.resolvedProtein
import kotlinx.serialization.json.Json

/** Finished fasts live outside the database on Android. */
fun interface RecapFasts {
    fun finished(): List<RecapFast>
}

/** Reads a year of the diary on the device, the counterpart of the server's `gatherRecapInput`. */
class RecapDiary(
    private val db: UserDataDatabase,
    private val json: Json,
    private val fasts: RecapFasts,
) {
    fun loggedDaysPerYear(): Map<Int, Int> =
        db.userDataDatabaseQueries
            .countLoggedDaysPerYear("${RecapCalendar.FIRST_YEAR}-01-01")
            .executeAsList()
            .associate { it.year.toInt() to it.days.toInt() }

    fun gather(
        year: Int,
        timeZone: String,
    ): RecapInput {
        val queries = db.userDataDatabaseQueries
        val from = "$year-01-01"
        val to = "$year-12-31"
        val entries =
            queries.selectEntriesByDateRange(from, to).executeAsList().mapNotNull { json.decodeOrNull<Entry>(it.jsonData) }
        val names = queries.selectAllSupplements().executeAsList().associate { it.id to it.name }
        val taken =
            queries.selectSupplementLogsByDateRange(from, to).executeAsList().map { it.date to it.supplementId } +
                entries.mapNotNull { entry -> entry.supplementId?.let { entry.date to it } }

        return RecapInput(
            year = year,
            timeZone = timeZone,
            waterGoalMl =
                queries
                    .selectPreferences()
                    .executeAsOneOrNull()
                    ?.let { json.decodePreferencesOrNull(it.jsonData) }
                    ?.waterGoalMl
                    ?: DEFAULT_WATER_GOAL_ML,
            earlier =
                RecapEarlier(
                    days = queries.countLoggedDaysBefore(from).executeAsOne().toInt(),
                    foods = queries.selectItemsLoggedBefore(from).executeAsList().mapNotNull { itemKey(it.foodId, it.recipeId, null) },
                ),
            entries = entries.sortedWith(compareBy({ it.date }, { it.createdAt ?: it.eatenAt ?: "" }, { it.id })).map(::asRecapEntry),
            weights =
                queries
                    .selectWeightEntriesByDateRange(from, to)
                    .executeAsList()
                    .sortedWith(compareBy({ it.entryDate }, { it.loggedAt ?: "" }))
                    .lastPerDay { it.entryDate }
                    .map { RecapWeight(it.entryDate, it.weightKg) },
            sleep =
                queries
                    .selectSleepEntriesByDateRange(from, to)
                    .executeAsList()
                    .mapNotNull { json.decodeOrNull<SleepEntry>(it.jsonData) }
                    .lastPerDay { it.entryDate }
                    .filter { it.durationMinutes > 0 }
                    .map { RecapSleep(it.entryDate, it.durationMinutes, it.bedtime, it.wakeTime) },
            supplements = taken.distinct().sortedBy { it.first }.mapNotNull { (date, id) -> names[id]?.let { RecapSupplement(date, it) } },
            water =
                queries
                    .selectDayPropertiesByDateRange(from, to)
                    .executeAsList()
                    .sortedBy { it.date }
                    .mapNotNull { row -> row.waterMl?.takeIf { it > 0 }?.let { RecapWater(row.date, it.toInt()) } },
            fasts = fasts.finished().filter { it.endedAt.take(4).toInt() in year - 1..year + 1 }.sortedBy { it.endedAt },
        )
    }

    private fun asRecapEntry(entry: Entry): RecapEntry {
        val name = entry.food?.name ?: entry.recipe?.name ?: entry.quickName ?: entry.foodName
        return RecapEntry(
            date = entry.date,
            meal = entry.mealType,
            food = itemKey(entry.foodId, entry.recipeId, name),
            name = name,
            calories = entry.resolvedCalories(),
            protein = entry.resolvedProtein(),
            carbs = entry.resolvedCarbs(),
            fat = entry.resolvedFat(),
            fiber = entry.resolvedFiber(),
            eatenAt = entry.eatenAt,
            supplement = entry.supplementId != null,
        )
    }

    private fun itemKey(
        foodId: String?,
        recipeId: String?,
        name: String?,
    ): String? =
        when {
            foodId != null -> "food:$foodId"
            recipeId != null -> "recipe:$recipeId"
            !name.isNullOrEmpty() -> "quick:${name.trim().lowercase()}"
            else -> null
        }

    private fun <T> List<T>.lastPerDay(day: (T) -> String): List<T> = associateBy(day).values.toList()

    private companion object {
        const val DEFAULT_WATER_GOAL_ML = 2000
    }
}
