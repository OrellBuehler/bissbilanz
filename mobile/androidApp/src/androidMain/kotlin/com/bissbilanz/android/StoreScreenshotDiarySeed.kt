package com.bissbilanz.android

import android.content.Context
import com.bissbilanz.android.fasting.FastingManager
import com.bissbilanz.android.fasting.FastingSession
import com.bissbilanz.android.fasting.FastingSessionStore
import com.bissbilanz.api.generated.model.FoodCreate
import com.bissbilanz.api.generated.model.ServingUnit
import com.bissbilanz.model.SupplementCreate
import com.bissbilanz.model.SupplementIngredientInput
import com.bissbilanz.repository.SupplementRepository
import kotlinx.datetime.DateTimeUnit
import kotlinx.datetime.TimeZone
import kotlinx.datetime.minus
import kotlinx.datetime.todayIn
import org.koin.core.Koin
import kotlin.time.Clock
import kotlin.time.Duration.Companion.hours
import kotlin.time.Duration.Companion.minutes
import com.bissbilanz.api.generated.model.SupplementCreate as GenSupplementCreate

/**
 * Debug-only demo data for the design review captures of the supplements and fasting
 * screens ([StoreScreenshots]), which the store seed ([StoreScreenshotSeed]) leaves empty:
 * a handful of supplements with two weeks of logs, a few finished fasts and one running.
 * Written once per wiped install, on the first launch of one of [SCREENS].
 */
internal object StoreScreenshotDiarySeed {
    private const val PREFS = "store_screenshots"
    private const val KEY_SEEDED = "diary_seeded"

    val SCREENS = setOf("supplements", "supplement-add", "supplement-history", "history-from", "fasting", "fasting-start")

    suspend fun seedOnce(
        context: Context,
        koin: Koin,
        german: Boolean,
    ) {
        if (!BuildConfig.DEBUG) return
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        if (prefs.getBoolean(KEY_SEEDED, false)) return
        seedSupplements(koin.get(), german)
        seedFasts(koin.get(), koin.get())
        prefs.edit().putBoolean(KEY_SEEDED, true).commit()
    }

    private class DemoSupplement(
        val name: String,
        val time: GenSupplementCreate.TimeOfDay?,
        val ingredients: List<Pair<String, String>>,
        // Which of the last 14 days it was taken on, today first.
        val taken: (Int) -> Boolean,
    )

    private suspend fun seedSupplements(
        repo: SupplementRepository,
        german: Boolean,
    ) {
        val demos =
            listOf(
                DemoSupplement("Vitamin D3", GenSupplementCreate.TimeOfDay.morning, listOf("Vitamin D3" to "1000 IU")) { true },
                DemoSupplement(
                    "Magnesium",
                    GenSupplementCreate.TimeOfDay.evening,
                    listOf("Magnesium" to "300 mg"),
                ) { it != 0 && it % 4 != 3 },
                DemoSupplement(
                    "Omega-3",
                    GenSupplementCreate.TimeOfDay.noon,
                    listOf("EPA" to "500 mg", "DHA" to "250 mg"),
                ) { it % 3 != 2 },
                DemoSupplement(if (german) "Kreatin" else "Creatine", null, listOf((if (german) "Kreatin" else "Creatine") to "5 g")) {
                    it == 0 || it % 2 == 0
                },
            )
        val today = Clock.System.todayIn(TimeZone.currentSystemDefault())
        demos.forEach { demo ->
            val supplement =
                repo.createSupplement(
                    SupplementCreate(
                        name = demo.name,
                        scheduleType = GenSupplementCreate.ScheduleType.daily,
                        ingredients =
                            demo.ingredients.mapIndexed { index, (name, dose) ->
                                SupplementIngredientInput(
                                    food =
                                        FoodCreate(
                                            name = name,
                                            servingSize = 1.0,
                                            servingUnit = ServingUnit.g,
                                            calories = 0.0,
                                            protein = 0.0,
                                            carbs = 0.0,
                                            fat = 0.0,
                                            fiber = 0.0,
                                            ingredientsText = dose,
                                        ),
                                    servings = 1.0,
                                    sortOrder = index,
                                )
                            },
                        timeOfDay = demo.time,
                        reminderTimes = if (demo.time == GenSupplementCreate.TimeOfDay.morning) listOf("08:00") else emptyList(),
                        isActive = true,
                    ),
                )
            for (offset in 0 until 14) {
                if (demo.taken(offset)) repo.logSupplement(supplement.id, today.minus(offset, DateTimeUnit.DAY).toString())
            }
        }
    }

    private fun seedFasts(
        store: FastingSessionStore,
        manager: FastingManager,
    ) {
        val now = Clock.System.now()
        listOf(16 to 16.hours + 24.minutes, 16 to 15.hours + 10.minutes, 18 to 18.hours + 5.minutes, 16 to 16.hours + 41.minutes)
            .forEachIndexed { index, (target, length) ->
                val start = now - 24.hours * (index + 1) - 2.hours
                store.appendToHistory(
                    FastingSession(
                        id = "review-fast-$index",
                        startedAtEpochMs = start.toEpochMilliseconds(),
                        targetHours = target,
                        endedAtEpochMs = (start + length).toEpochMilliseconds(),
                    ),
                )
            }
        manager.reconcileLocal()
        manager.start(16, now - 13.hours - 42.minutes)
    }
}
