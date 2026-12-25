package com.bissbilanz.analytics

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * Locks [computeInsights] to the wiring it replaced.
 *
 * Every expectation here was produced by running each analytic the way Android's
 * `InsightsViewModel` used to call it, over the fixture below. The point is not to
 * re-test the analytics themselves (they have their own files, and the shared
 * ones are golden-vector-locked against the TS server) but to prove the *glue* —
 * which rows feed which function, in which shape — still behaves identically now
 * that it is shared with iOS.
 */
class InsightsComputerTest {
    // --- fixture ------------------------------------------------------------

    private val oats =
        AggFood(
            id = "oats",
            servingSize = 40.0,
            calories = 150.0,
            protein = 5.0,
            carbs = 27.0,
            fat = 3.0,
            fiber = 4.0,
            novaGroup = 1,
            omega3 = 0.1,
            omega6 = 0.6,
            sodium = 3.0,
            vitaminC = 0.5,
            vitaminD = 0.0,
            vitaminE = 0.2,
            saturatedFat = 0.5,
        )

    private val coffee =
        AggFood(
            id = "coffee",
            servingSize = 250.0,
            calories = 5.0,
            protein = 0.3,
            carbs = 0.0,
            fat = 0.0,
            fiber = 0.0,
            novaGroup = 1,
            caffeine = 95.0,
            sodium = 5.0,
        )

    private val pizza =
        AggFood(
            id = "pizza",
            servingSize = 300.0,
            calories = 850.0,
            protein = 35.0,
            carbs = 90.0,
            fat = 35.0,
            fiber = 6.0,
            novaGroup = 4,
            omega3 = 0.3,
            omega6 = 6.0,
            sodium = 1900.0,
            saturatedFat = 14.0,
            transFat = 0.4,
            vitaminC = 4.0,
            vitaminE = 2.0,
        )

    private val foods = listOf(oats, coffee, pizza)

    /** 28 consecutive days: oats + coffee in the morning, pizza at 20:00. */
    private val entries: List<AggEntry> =
        (1..28).flatMap { day ->
            val date = "2026-03-${day.toString().padStart(2, '0')}"
            listOf(
                AggEntry(date, "Breakfast", 1.0, foodId = "oats", eatenAt = "${date}T07:30:00Z", foodName = "Oats"),
                AggEntry(date, "Breakfast", 1.0, foodId = "coffee", eatenAt = "${date}T08:00:00Z", foodName = "Coffee"),
                AggEntry(date, "Dinner", 1.0, foodId = "pizza", eatenAt = "${date}T20:00:00Z", foodName = "Pizza"),
            )
        }

    /** A steady ~0.1 kg/day loss, so TDEE and the forecast have something to fit. */
    private val weights: List<WeightRow> =
        (1..28).map { day ->
            WeightRow("2026-03-${day.toString().padStart(2, '0')}", 82.0 - day * 0.05)
        }

    private val sleep: List<InsightsSleepRow> =
        (1..28).map { day ->
            InsightsSleepRow("2026-03-${day.toString().padStart(2, '0')}", 420 + (day % 5) * 15, 3.0 + (day % 3) * 0.5)
        }

    private fun input(
        timeZoneId: String = "UTC",
        eveningCutoffHour: Int = EVENING_CUTOFF_HOUR,
        lateMealCutoffHour: Int = LATE_MEAL_CUTOFF_HOUR,
    ) = InsightsInput(
        entries = entries,
        foods = foods,
        recipes = emptyList(),
        weights = weights,
        sleep = sleep,
        timeZoneId = timeZoneId,
        eveningCutoffHour = eveningCutoffHour,
        lateMealCutoffHour = lateMealCutoffHour,
    )

    private fun assertClose(
        expected: Double,
        actual: Double,
        tolerance: Double = 1e-9,
    ) = assertTrue(abs(expected - actual) <= tolerance, "expected $expected but was $actual")

    // --- the glue: each analytic gets the rows it used to get -----------------

    @Test
    fun matchesTheViewModelWiringItReplaced() {
        val b = computeInsights(input())
        val ext = extendedNutrientEntries(entries, foods, emptyList())
        val daily = aggregateDailyNutrientTotals(entries, foods, emptyList())
        val timing = mealTimingRows(entries, foods, emptyList())
        val diversity = foodDiversityRows(entries, foods)
        val series = weightFoodSeries(entries, foods, emptyList(), weights)
        val weightSeries = series.map { Pair(it.date, it.weightKg) }
        val calorieSeries = series.map { Pair(it.date, it.calories) }

        assertEquals(computeNOVAScore(ext.map { Pair(it.calories, it.novaGroup) }), b.nova)
        assertEquals(
            computeOmegaRatio(
                daily.map { OmegaDay(it.date, it.omega3 ?: 0.0, it.omega6 ?: 0.0, minOf(it.omega3Coverage, it.omega6Coverage)) },
            ),
            b.omega,
        )
        assertEquals(
            computeOmegaRatio(
                daily.map { OmegaDay(it.date, it.omega3 ?: 0.0, it.omega6 ?: 0.0, minOf(it.omega3Coverage, it.omega6Coverage)) },
                "female",
            ),
            computeInsights(input().copy(biologicalSex = "female")).omega,
        )
        assertEquals(computeTEF(daily.map { TEFInput(it.protein, it.carbs, it.fat, it.calories, it.alcohol) }), b.tef)
        assertEquals(
            computeProteinPerDay(ext.map { Triple(it.date, it.mealType, it.protein) }, weights.last().weightKg),
            b.proteinPerDay,
        )
        assertEquals("Breakfast", b.proteinPerDay.lowestMeal?.mealType)
        assertEquals(
            computeCalorieFrontLoading(ext.map { Triple(it.date, it.eatenAt, it.calories) }, "UTC"),
            b.frontLoading,
        )
        assertEquals(computeCalorieCycling(daily.map { Pair(it.date, it.calories) }), b.calorieCycling)
        assertEquals(
            computeWeekdayWeekendSplit(
                daily.map { DayEntry(it.date, it.calories, it.protein, it.carbs, it.fat, it.fiber) },
            ),
            b.weekdayWeekend,
        )
        assertEquals(
            computeMealRegularity(timing.map { RegularityInputEntry(it.date, it.mealType, it.eatenAt) }, "UTC"),
            b.mealRegularity,
        )
        assertEquals(
            computeFoodDiversity(diversity.map { FoodEntry(it.date, it.foodId, it.recipeId, it.foodName) }),
            b.foodDiversity,
        )

        val tdee = computeAdaptiveTDEE(weightSeries, calorieSeries)
        assertEquals(tdee, b.tdee)
        assertEquals(projectWeight(weightSeries, tdee.weeklyRate, tdee.confidence), b.weightForecast)
        assertEquals(detectPlateau(weightSeries, calorieSeries, tdee.estimatedTDEE), b.plateau)
        assertEquals(computeCaloricLag(calorieSeries, weightSeries), b.caloricLag)
        assertEquals(
            computeSodiumWeightCorrelation(
                daily.mapNotNull { day -> day.sodium?.let { SodiumDay(day.date, it, day.sodiumCoverage) } },
                weightSeries,
            ),
            b.sodiumWeight,
        )
        assertEquals(
            extractMealTimingPatterns(timing.map { MealEntry(it.date, it.eatenAt, it.calories) }, "UTC"),
            b.mealTiming,
        )
        // The pre-sleep card renders the same summary as the weight tab's timing card.
        assertEquals(b.mealTiming, b.preSleepTiming)
    }

    @Test
    fun theForecastCarriesTheRateEstimatesConfidence() {
        val b = computeInsights(input())
        assertEquals(b.tdee.confidence, b.weightForecast.confidence)
    }

    @Test
    fun sleepQualityIsTruncatedForTheCorrelationButNotForCaffeine() {
        // The fixture's qualities are 3.0 / 3.5 / 4.0 — the .5 values are the ones
        // that would disappear if the caffeine path also went through SleepRow.
        val b = computeInsights(input())

        val truncated = sleep.map { SleepRow(it.entryDate, it.durationMinutes, it.quality.toInt()) }
        val evening = entries.filter { it.eatenAt!!.substring(11, 13).toInt() >= EVENING_CUTOFF_HOUR }
        val sleepFood = sleepFoodCorrelation(evening, foods, emptyList(), truncated)
        assertTrue(sleepFood.any { it.sleepQuality == 3 }, "correlation input should see truncated qualities")

        assertEquals(
            computeCaffeineSleepCutoff(
                extendedNutrientEntries(entries, foods, emptyList())
                    .filter { (it.caffeine ?: 0.0) > 0.0 }
                    .map { CaffeineEntry(it.date, it.eatenAt, it.caffeine!!) },
                sleep.map { SleepDataPoint(it.entryDate, it.quality, it.durationMinutes.toDouble()) },
                "UTC",
            ),
            b.caffeineSleep,
        )
    }

    /**
     * Pizza on even days only, and the nights after it (dated the next morning)
     * sleep badly, so the food/sleep screen has a real, testable effect to find
     * (the FDR-controlled screen needs nights with *and* without the food).
     */
    private fun pizzaNightsInput(
        timeZoneId: String = "UTC",
        lateMealCutoffHour: Int = LATE_MEAL_CUTOFF_HOUR,
    ): InsightsInput {
        val days = 1..28
        val pizzaEntries =
            days.flatMap { day ->
                val date = "2026-03-${day.toString().padStart(2, '0')}"
                listOfNotNull(
                    AggEntry(date, "Breakfast", 1.0, foodId = "oats", eatenAt = "${date}T07:30:00Z", foodName = "Oats"),
                    if (day % 2 == 0) {
                        AggEntry(date, "Dinner", 1.0, foodId = "pizza", eatenAt = "${date}T20:00:00Z", foodName = "Pizza")
                    } else {
                        null
                    },
                )
            }
        val pizzaSleep =
            days.map { day ->
                val poor = day % 2 == 0
                // Whole-point spread: the food/sleep path truncates quality to an Int,
                // and the Welch test needs variance on both sides.
                InsightsSleepRow(
                    "2026-03-${(day + 1).toString().padStart(2, '0')}",
                    420,
                    (if (poor) 2.0 else 7.0) + (day % 3),
                )
            }
        return InsightsInput(
            entries = pizzaEntries,
            foods = foods,
            recipes = emptyList(),
            weights = weights,
            sleep = pizzaSleep,
            timeZoneId = timeZoneId,
            lateMealCutoffHour = lateMealCutoffHour,
        )
    }

    @Test
    fun theSleepCardsCompareADayWithTheNightAfterIt() {
        val b = computeInsights(pizzaNightsInput())
        val pizza = b.foodSleep.foodImpacts.single { it.foodId == "pizza" }
        assertTrue(pizza.delta < 0, "pizza precedes the poor nights but its delta was ${pizza.delta}")
        val fat = b.nutrientSleep.single { it.nutrientKey == "fat" }
        assertTrue(fat.correlation.r < 0, "the fatty days precede the poor nights but r was ${fat.correlation.r}")
    }

    @Test
    fun theTwoEveningCutoffsAreIndependent() {
        // Dinner is at 20:00 UTC, so it is late by both defaults.
        assertTrue(computeInsights(pizzaNightsInput()).foodSleep.foodImpacts.isNotEmpty())

        // Raising only the late-meal cutoff past 20:00 empties the food/sleep card
        // without touching the evening-calories correlation the server also computes.
        val lateRaised = computeInsights(pizzaNightsInput(lateMealCutoffHour = 22))
        assertTrue(lateRaised.foodSleep.foodImpacts.isEmpty())
        assertEquals(computeInsights(pizzaNightsInput()).nutrientSleep, lateRaised.nutrientSleep)
    }

    @Test
    fun nutrientAdequacyAveragesOverCoveredDaysAgainstTheConservativeReference() {
        val daily = aggregateDailyNutrientTotals(entries, foods, emptyList())
        val items = computeNutrientAdequacy(daily)

        assertEquals(
            setOf("vitaminC", "vitaminD", "vitaminE", "sodium", "omega3", "omega6", "fiber"),
            items.map { it.rda.nutrientKey }.toSet(),
            "niacin joins the card only with the niacin equivalents rule (referenceIntake in tests/fixtures/shared/nutrient-references.json)",
        )

        val fiber = items.first { it.rda.nutrientKey == "fiber" }
        // 4 g (oats) + 6 g (pizza) per day against the 14 g / 1000 kcal AI at 1005 kcal/day.
        assertClose(10.0 / (14.0 * 1005.0 / 1000.0), fiber.ratio)
        assertEquals(28, fiber.coveredDays)

        val sodium = items.first { it.rda.nutrientKey == "sodium" }
        // 3 mg (oats) + 5 mg (coffee) + 1900 mg (pizza), against the 2300 mg CDRR ceiling.
        assertClose(1908.0 / 2300.0, sodium.ratio)
        assertEquals(28, sodium.coveredDays)
    }

    @Test
    fun nutrientAdequacyTreatsAnUnmeasuredDayAsUnknownNotZero() {
        // Vitamin D is only on oats (150 of 1005 kcal), so every day falls under the
        // coverage floor and the nutrient reports no covered days rather than a
        // near-zero intake.
        val items = computeNutrientAdequacy(aggregateDailyNutrientTotals(entries, foods, emptyList()))
        val vitaminD = items.first { it.rda.nutrientKey == "vitaminD" }
        assertEquals(0, vitaminD.coveredDays)
        assertEquals(0.0, vitaminD.ratio)
    }

    @Test
    fun nutrientAdequacyCountsASupplementAsALowerBoundWhereTheFoodSaysLittle() {
        val capsule =
            AggFood(
                id = "capsule",
                servingSize = 1.0,
                calories = 0.0,
                protein = 0.0,
                carbs = 0.0,
                fat = 0.0,
                fiber = 0.0,
                vitaminD = 25.0,
                vitaminE = 1.0,
            )
        val taken =
            (1..28 step 2).map { day ->
                AggEntry("2026-03-${day.toString().padStart(2, '0')}", "Breakfast", 1.0, foodId = "capsule", supplement = true)
            }
        val before = computeNutrientAdequacy(aggregateDailyNutrientTotals(entries, foods, emptyList()))
        val items = computeNutrientAdequacy(aggregateDailyNutrientTotals(entries + taken, foods + capsule, emptyList()))

        val vitaminD = items.of("vitaminD")
        assertTrue(vitaminD.lowerBound)
        assertEquals(28, vitaminD.coveredDays)
        assertTrue(vitaminD.avgIntake >= 12.5, "half the days at 25 µg plus what the oats bring")
        assertEquals("no_conclusion", vitaminD.assessment.verdict)

        val vitaminE = items.of("vitaminE")
        assertTrue(!vitaminE.lowerBound, "most of the food carries vitamin E, so the days are measured")
        assertClose(2.7, vitaminE.avgIntake)
        assertEquals("likely_inadequate", vitaminE.assessment.verdict)

        assertTrue(before.none { it.lowerBound })
        assertEquals(before.of("sodium"), items.of("sodium"))
        assertEquals(before.of("fiber"), items.of("fiber"))
    }

    @Test
    fun nutrientAdequacyComparesWithTheActiveReferenceSet() {
        val daily = aggregateDailyNutrientTotals(entries, foods, emptyList())
        val swiss = computeNutrientAdequacy(daily, nutrientReferenceTable("ch"))
        val sodium = swiss.first { it.rda.nutrientKey == "sodium" }
        assertEquals("ch", sodium.rda.source)
        assertClose(1908.0 / 2000.0, sodium.ratio)
        assertClose(10.0 / 30.0, swiss.first { it.rda.nutrientKey == "fiber" }.ratio)
    }

    private fun nutrientDays(
        vitaminC: Double,
        sodium: Double,
    ) = List(10) {
        DailyNutrientTotals(
            date = "2024-03-${10 + it}",
            calories = 2000.0,
            protein = 100.0,
            carbs = 250.0,
            fat = 70.0,
            fiber = 30.0,
            omega3 = null,
            omega6 = null,
            sodium = sodium,
            caffeine = null,
            saturatedFat = null,
            transFat = null,
            vitaminC = vitaminC,
            vitaminD = null,
            vitaminE = null,
            alcohol = null,
            addedSugars = null,
            omega3Coverage = 0.0,
            omega6Coverage = 0.0,
            sodiumCoverage = 1.0,
            caffeineCoverage = 0.0,
            saturatedFatCoverage = 0.0,
            transFatCoverage = 0.0,
            vitaminCCoverage = 1.0,
            vitaminDCoverage = 0.0,
            vitaminECoverage = 0.0,
            alcoholCoverage = 0.0,
            addedSugarsCoverage = 0.0,
        )
    }

    private fun List<NutrientAdequacyItem>.of(key: String) = first { it.rda.nutrientKey == key }

    @Test
    fun nutrientAdequacyJudgesAgainstTheUsersSex() {
        val days = nutrientDays(vitaminC = 100.0, sodium = 1500.0)
        val swiss = nutrientReferenceTable("ch")

        val woman = computeNutrientAdequacy(days, swiss, "female").of("vitaminC")
        assertEquals(95.0, woman.assessment.target)
        assertEquals("likely_adequate", woman.assessment.verdict)
        assertClose(100.0 / 95.0, woman.ratio)
        assertClose(100.0, woman.avgIntake)

        val man = computeNutrientAdequacy(days, swiss, "male").of("vitaminC")
        assertEquals(110.0, man.assessment.target)
        assertEquals("uncertain", man.assessment.verdict)

        val unset = computeNutrientAdequacy(days, swiss).of("vitaminC")
        assertEquals("depends_on_sex", unset.assessment.verdict)
        assertClose(100.0 / 110.0, unset.ratio)
        assertClose(100.0 / 110.0 * 100.0, unset.assessment.pctLow)
        assertClose(100.0 / 95.0 * 100.0, unset.assessment.pctHigh)
    }

    @Test
    fun nutrientAdequacyReadsSodiumAsACeiling() {
        val over = computeNutrientAdequacy(nutrientDays(vitaminC = 100.0, sodium = 4000.0), nutrientReferenceTable("ch"), "female")
        assertEquals("above_limit", over.of("sodium").assessment.verdict)
        assertClose(2.0, over.of("sodium").ratio)

        val under = computeNutrientAdequacy(nutrientDays(vitaminC = 100.0, sodium = 1500.0), nutrientReferenceTable("ch"), "female")
        assertEquals("likely_adequate", under.of("sodium").assessment.verdict)
    }

    @Test
    fun aWomansCustomValueEqualToHerUsValueKeepsHerUsReference() {
        val payload = customReferencesPayload(mapOf("vitaminC" to 75.0), "female")
        val items =
            computeNutrientAdequacy(nutrientDays(vitaminC = 80.0, sodium = 1500.0), nutrientReferenceTable("custom", payload), "female")

        assertEquals(75.0, items.of("vitaminC").assessment.target)
        assertEquals("likely_adequate", items.of("vitaminC").assessment.verdict)
    }

    @Test
    fun theBundleNamesTheSexItWasComputedFor() {
        assertEquals("female", computeInsights(input().copy(biologicalSex = "female")).biologicalSex)
        assertEquals(null, computeInsights(input().copy(biologicalSex = "Female")).biologicalSex)
        assertEquals(null, computeInsights(input()).biologicalSex)
    }

    @Test
    fun computeInsightsUsesTheInputsReferenceSet() {
        val custom = computeInsights(input().copy(nutrientReferenceSet = "custom", customNutrientReferences = mapOf("sodium" to 1500.0)))
        val sodium = custom.nutrientAdequacy.first { it.rda.nutrientKey == "sodium" }
        assertEquals("custom", sodium.rda.source)
        assertEquals(1500.0, sodium.rda.rdaMale)
        assertEquals(1500.0, custom.sodiumWeight.ceilingMg)
        assertEquals(2000.0, computeInsights(input().copy(nutrientReferenceSet = "ch")).sodiumWeight.ceilingMg)

        val us = computeInsights(input().copy(nutrientReferenceSet = "unknown"))
        assertEquals(
            "us",
            us.nutrientAdequacy
                .first { it.rda.nutrientKey == "sodium" }
                .rda.source,
        )
        assertEquals(computeInsights(input()).omega, us.omega)
        assertEquals(SODIUM_CDRR_MG, us.sodiumWeight.ceilingMg)
    }

    @Test
    fun theBundleNamesTheSetAndTableItWasComputedWith() {
        val swiss = computeInsights(input().copy(nutrientReferenceSet = "ch"))
        assertEquals("ch", swiss.nutrientReferenceSet)
        assertEquals(nutrientReferenceTable("ch"), swiss.nutrientReferences)

        val custom = computeInsights(input().copy(nutrientReferenceSet = "custom", customNutrientReferences = mapOf("omega3" to 2.0)))
        assertEquals("custom", custom.nutrientReferenceSet)
        assertEquals("custom", custom.nutrientReferences.first { it.nutrientKey == "omega3" }.source)
        assertEquals("us", custom.nutrientReferences.first { it.nutrientKey == "omega6" }.source)

        val unknown = computeInsights(input().copy(nutrientReferenceSet = "Custom", customNutrientReferences = mapOf("omega3" to 2.0)))
        assertEquals("us", unknown.nutrientReferenceSet)
        assertEquals(RDA_VALUES, unknown.nutrientReferences)
    }

    @Test
    fun defaultInsightsInputWithReferencesCarriesTheSet() {
        val withReferences =
            defaultInsightsInputWithReferences(
                entries,
                foods,
                emptyList(),
                weights,
                sleep,
                "UTC",
                "2024-03-01",
                30,
                "female",
                "custom",
                mapOf("iron" to 18.0),
            )
        val plain = defaultInsightsInput(entries, foods, emptyList(), weights, sleep, "UTC", "2024-03-01", 30, "female")
        assertEquals(plain.copy(nutrientReferenceSet = "custom", customNutrientReferences = mapOf("iron" to 18.0)), withReferences)
    }

    @Test
    fun nutrientAdequacyDoesNotDivideByZeroOnAnEmptyRange() {
        val items = computeNutrientAdequacy(emptyList())
        assertEquals(7, items.size)
        assertTrue(items.all { it.ratio == 0.0 })
    }

    @Test
    fun macroImpactCorrelatesDailyMacrosAgainstWeightChange() {
        val b = computeInsights(input())
        val daily = aggregateDailyNutrientTotals(entries, foods, emptyList())
        val series = weightFoodSeries(entries, foods, emptyList(), weights)
        val byDate = series.mapNotNull { p -> p.weightKg?.let { Pair(p.date, it) } }.toMap()
        val deltas =
            byDate.mapNotNull { (date, kg) ->
                byDate[shiftDate(date, -1)]?.let { prev -> Pair(date, kg - prev) }
            }

        assertEquals(
            computeNutrientOutcomeCorrelations(
                daily.map {
                    Pair(
                        it.date,
                        mapOf<String, Double?>(
                            "protein" to it.protein,
                            "carbs" to it.carbs,
                            "fat" to it.fat,
                            "fiber" to it.fiber,
                        ),
                    )
                },
                deltas,
            ),
            b.macroImpact,
        )
    }

    @Test
    fun anEmptyRangeStillReturnsEveryCardMarkedInsufficient() {
        val b =
            computeInsights(
                InsightsInput(
                    entries = emptyList(),
                    foods = emptyList(),
                    recipes = emptyList(),
                    weights = emptyList(),
                    sleep = emptyList(),
                    timeZoneId = "UTC",
                ),
            )

        assertEquals(ConfidenceLevel.INSUFFICIENT, b.nova.confidence)
        assertEquals(ConfidenceLevel.INSUFFICIENT, b.tdee.confidence)
        assertEquals(ConfidenceLevel.INSUFFICIENT, b.foodDiversity.confidence)
        assertEquals(ConfidenceLevel.INSUFFICIENT, b.weekdayWeekend.confidence)
        assertTrue(b.macroImpact.isEmpty())
        assertTrue(b.nutrientSleep.isEmpty())
        assertTrue(b.foodSleep.foodImpacts.isEmpty())
        assertNotNull(b.mealTiming)
    }

    @Test
    fun theTimeZoneReachesTheTimeSensitiveAnalytics() {
        // 20:00 UTC is 21:00 in Zurich but 15:00 in New York, so the dinner entry
        // falls outside the late-meal window there.
        val zurich = computeInsights(pizzaNightsInput(timeZoneId = "Europe/Zurich"))
        val newYork = computeInsights(pizzaNightsInput(timeZoneId = "America/New_York"))

        assertTrue(zurich.foodSleep.foodImpacts.isNotEmpty())
        assertTrue(newYork.foodSleep.foodImpacts.isEmpty())
    }

    // --- windows: each insight reads its own days out of the loaded data -------

    @Test
    fun aSevenDayRangeKeepsSummariesOnTheRangeAndWidensTheRest() {
        // 28 days loaded, the last 7 of them selected.
        val b = computeInsights(input().copy(endDate = "2026-03-28", rangeDays = 7))

        // Plain summaries of the range.
        assertEquals(7, b.tef.sampleSize)
        assertEquals(7, b.calorieCycling.sampleSize)
        assertEquals(7, b.nutrientAdequacyDays)
        assertEquals(7, b.mealTiming.dailyWindows.size)
        // The TDEE model and its forecast: their own 28 days; the plateau test: 14.
        assertEquals(28, b.tdee.sampleSize)
        assertEquals(28, b.tdee.calorieDays)
        assertEquals(28, b.weightForecast.sampleSize)
        assertEquals(ConfidenceLevel.HIGH, b.tdee.confidence)
        assertEquals(300.0, b.tdee.rangeHigh!! - b.tdee.rangeLow!!)
        assertEquals(14, b.plateau.sampleSize)
        // Weekday vs weekend: four weeks.
        assertEquals(28, b.weekdayWeekend.sampleSize)
        // Sodium vs next-day weight: 14 days give 13 pairs.
        assertEquals(13, b.sodiumWeight.sampleSize)
        assertTrue(b.sodiumWeight.confidence != ConfidenceLevel.INSUFFICIENT)
        // Food diversity reaches back 49 days, so it sees all 28 here.
        assertEquals(28 * 3, b.foodDiversity.sampleSize)
    }

    @Test
    fun aLongRangeFeedsTheWiderInsightsTheWholeRange() {
        val b = computeInsights(input().copy(endDate = "2026-03-28", rangeDays = 90))

        assertEquals(28, b.tef.sampleSize)
        assertEquals(27, b.sodiumWeight.sampleSize)
        // TDEE stays on its own 28 days, the plateau test on its 14.
        assertEquals(28, b.tdee.sampleSize)
        assertEquals(14, b.plateau.sampleSize)
    }

    @Test
    fun theCaffeineTimesFollowTheLoggedBedtimes() {
        val assumed = computeInsights(input()).caffeineSleep
        assertTrue(assumed.bedtimeAssumed)
        assertEquals(95, assumed.usualDoseMg)
        assertEquals(19 * 60, assumed.usualCutoffMinutes)

        val nights = sleep.map { it.copy(bedtime = "${it.entryDate}T00:30:00Z") }
        val logged = computeInsights(input().copy(sleep = nights)).caffeineSleep
        assertEquals(30, logged.bedtimeMinutes)
        assertEquals(false, logged.bedtimeAssumed)
        assertEquals(20 * 60 + 30, logged.usualCutoffMinutes)
        assertEquals(assumed.hourlyImpact, logged.hourlyImpact)
        assertEquals(assumed.estimatedCutoffHour, logged.estimatedCutoffHour)
    }

    @Test
    fun thePlateauVerdictReadsItsOwnTwoWeeksOnly() {
        // Losing 0.12 kg a day until the 14th, flat since: over 28 days that is no plateau.
        val flatSince =
            (1..28).map { day ->
                WeightRow("2026-03-${day.toString().padStart(2, '0')}", 82.0 - 0.12 * minOf(day, 14) + (day % 3) * 0.1)
            }
        for (rangeDays in listOf(7, 30, 90)) {
            val b = computeInsights(input().copy(weights = flatSince, endDate = "2026-03-28", rangeDays = rangeDays))

            assertTrue(b.plateau.isPlateaued)
            assertEquals(14, b.plateau.plateauDays)
            assertEquals(14, b.plateau.sampleSize)
            assertEquals("none", b.plateau.cause)
            assertEquals(ConfidenceLevel.MEDIUM, b.plateau.confidence)
        }
        for (rangeDays in listOf(7, 30, 90)) {
            val losing = flatSince.map { row -> row.copy(weightKg = 82.0 - 0.12 * maxOf(0, row.entryDate.takeLast(2).toInt() - 14)) }
            val b = computeInsights(input().copy(weights = losing, endDate = "2026-03-28", rangeDays = rangeDays))

            assertTrue(!b.plateau.isPlateaued)
            assertEquals(14, b.plateau.sampleSize)
        }
    }

    @Test
    fun aShortRangeStillGetsARoughTdeeAndForecast() {
        val few = listOf(WeightRow("2026-03-20", 80.0), WeightRow("2026-03-24", 79.7), WeightRow("2026-03-28", 79.4))
        val b = computeInsights(input().copy(weights = few, endDate = "2026-03-28", rangeDays = 7))

        assertTrue(b.tdee.roughEstimate)
        assertEquals(ConfidenceLevel.LOW, b.tdee.confidence)
        assertNotNull(b.tdee.estimatedTDEE)
        assertNull(b.tdee.rangeLow)
        assertNull(b.tdee.rangeHigh)
        assertTrue(b.weightForecast.roughEstimate)
        assertEquals(ConfidenceLevel.LOW, b.weightForecast.confidence)
    }
}
