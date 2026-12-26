package com.bissbilanz.analytics

/*
 * The insights screen's whole computation, in one place.
 *
 * Every analytic below used to be wired up inline in Android's
 * `InsightsViewModel`, which meant iOS could only get the same cards by
 * rewriting that wiring in Swift. The individual analytics were already shared;
 * the *glue* that turns aggregated rows into each function's input shape was not,
 * and that glue is where the two platforms would silently drift apart.
 *
 * So this file takes the same plain Agg* rows every platform can produce from its
 * own store (SQLDelight on Android, SwiftData on iOS — see Aggregation.kt) and
 * returns every result the insights UI needs. Both apps call `computeInsights`
 * and render the same numbers by construction.
 *
 * The public surface deliberately avoids Pair, Triple, List<Double> and
 * Map<String, Double>: Kotlin/Native exports those to Swift as KotlinPair /
 * [KotlinDouble] with boxed Any? components, which is painful to consume. Named
 * data classes cross the bridge cleanly. Inside, tuples are used freely.
 */

/**
 * Local hour from which an entry counts toward a night's "evening calories".
 * Mirrors the server's SQL filter for the sleep/food correlation.
 */
const val EVENING_CUTOFF_HOUR: Int = 17

/**
 * Local hour from which an entry counts as a *late* meal when attributing sleep
 * quality to individual foods.
 */
const val LATE_MEAL_CUTOFF_HOUR: Int = 19

/** Sleep night as the insights need it. Quality stays a Double here — see [computeInsights]. */
data class InsightsSleepRow(
    val entryDate: String,
    val durationMinutes: Int,
    val quality: Double,
    /** ISO instant, null when the night carries none. */
    val bedtime: String? = null,
)

data class InsightsInput(
    val entries: List<AggEntry>,
    val foods: List<AggFood>,
    val recipes: List<AggRecipe>,
    val weights: List<WeightRow>,
    val sleep: List<InsightsSleepRow>,
    val timeZoneId: String,
    /**
     * Hour (local) from which an entry counts toward a night's "evening calories".
     * 17:00 matches the server's SQL filter for the sleep/food correlation.
     */
    val eveningCutoffHour: Int = EVENING_CUTOFF_HOUR,
    /**
     * Hour (local) from which an entry counts as a *late* meal when attributing
     * sleep quality to individual foods. Deliberately later than
     * [eveningCutoffHour]: "what did you eat in the evening" and "what did you eat
     * shortly before bed" are different questions, and only the former has to
     * agree with the server.
     */
    val lateMealCutoffHour: Int = LATE_MEAL_CUTOFF_HOUR,
    /**
     * Last day of the selected range and its length in days. With both set, the
     * input carries [insightsLoadDays] days of data and every insight is computed
     * on its own window ([InsightKind.windowDays]); without them every insight
     * runs over the whole input, as before.
     */
    val endDate: String? = null,
    val rangeDays: Int? = null,
    /**
     * "male", "female" or null when unset: picks the adequate intakes the omega
     * card judges each fatty acid against.
     */
    val biologicalSex: String? = null,
    /**
     * The nutrientReferenceSet preference ("us", "ch" or "custom"; anything else
     * reads as "us") and the customNutrientReferences map it uses for "custom":
     * the table the omega and adequacy cards compare with ([nutrientReferenceTable]).
     */
    val nutrientReferenceSet: String? = null,
    val customNutrientReferences: Map<String, Double>? = null,
)

/**
 * One nutrient's average intake against its reference. [ratio] is 1.0 at target
 * ([assessment]'s pct); for sodium the target is the CDRR ceiling, so a ratio above
 * 1.0 means over it. [coveredDays] is how many logged days actually carried a value
 * for the nutrient — an unmeasured day is not a zero-intake day. With [lowerBound] a
 * supplement carried it but too little of the food did: the intake is at least
 * [avgIntake], [ratio] a minimum, and [assessment] only concludes what that proves.
 */
data class NutrientAdequacyItem(
    val rda: RdaEntry,
    val ratio: Double,
    val coveredDays: Int = 0,
    val avgIntake: Double = 0.0,
    val assessment: AdequacyAssessment = assessAdequacy(rda, avgIntake, null),
    val lowerBound: Boolean = false,
)

/** Every result the insights screen renders, grouped the way the UI groups them. */
data class InsightsBundle(
    // Nutrition
    val nova: NOVAResult,
    val omega: OmegaResult,
    val dii: DIIResult,
    val tef: TEFResult,
    val proteinPerDay: ProteinPerDayResult,
    val frontLoading: FrontLoadingResult,
    val calorieCycling: CalorieCyclingResult,
    val weekdayWeekend: WeekdayWeekendResult,
    val mealRegularity: MealRegularityResult,
    val foodDiversity: FoodDiversityResult,
    // Weight
    val tdee: TDEEResult,
    val plateau: PlateauResult,
    val weightForecast: WeightForecast,
    val sodiumWeight: SodiumWeightResult,
    val caloricLag: CaloricLagResult,
    val macroImpact: List<NutrientCorrelation>,
    val mealTiming: MealTimingSummary,
    val nutrientAdequacy: List<NutrientAdequacyItem>,
    // Sleep
    val foodSleep: FoodSleepResult,
    val nutrientSleep: List<NutrientCorrelation>,
    val preSleepTiming: MealTimingSummary,
    val caffeineSleep: CaffeineSleepResult,
    /** Days in the range with food logged: the sample the nutrient adequacy card counts. */
    val nutrientAdequacyDays: Int = 0,
    val nutrientReferenceSet: String = DEFAULT_NUTRIENT_REFERENCE_SET,
    val nutrientReferences: List<RdaEntry> = RDA_VALUES,
    val biologicalSex: String? = null,
)

/**
 * Nutrients surfaced by the adequacy card. Intentionally limited to the seven most
 * relevant for dietary adequacy assessment — extend this set if new tracked
 * nutrient fields are added to [ExtendedNutrientEntry].
 */
private val ADEQUACY_KEYS = setOf("vitaminC", "vitaminD", "vitaminE", "sodium", "omega3", "omega6", "fiber")

/**
 * [InsightsInput] with the standard cutoffs applied.
 *
 * Exists for Swift: Kotlin/Native does not carry a data class's default arguments
 * into the generated memberwise initialiser, so iOS would otherwise have to name
 * the two cutoff hours itself and could drift from Android.
 */
fun defaultInsightsInput(
    entries: List<AggEntry>,
    foods: List<AggFood>,
    recipes: List<AggRecipe>,
    weights: List<WeightRow>,
    sleep: List<InsightsSleepRow>,
    timeZoneId: String,
    endDate: String,
    rangeDays: Int,
    biologicalSex: String?,
): InsightsInput =
    InsightsInput(
        entries = entries,
        foods = foods,
        recipes = recipes,
        weights = weights,
        sleep = sleep,
        timeZoneId = timeZoneId,
        endDate = endDate,
        rangeDays = rangeDays,
        biologicalSex = biologicalSex,
    )

/** [defaultInsightsInput] with the user's nutrient reference set, for Swift. */
fun defaultInsightsInputWithReferences(
    entries: List<AggEntry>,
    foods: List<AggFood>,
    recipes: List<AggRecipe>,
    weights: List<WeightRow>,
    sleep: List<InsightsSleepRow>,
    timeZoneId: String,
    endDate: String,
    rangeDays: Int,
    biologicalSex: String?,
    nutrientReferenceSet: String?,
    customNutrientReferences: Map<String, Double>?,
): InsightsInput =
    defaultInsightsInput(entries, foods, recipes, weights, sleep, timeZoneId, endDate, rangeDays, biologicalSex).copy(
        nutrientReferenceSet = nutrientReferenceSet,
        customNutrientReferences = customNutrientReferences,
    )

/** Runs every insights analytic over [input]. Pure: same input, same bundle. */
fun computeInsights(input: InsightsInput): InsightsBundle {
    val entries = input.entries
    val foods = input.foods
    val recipes = input.recipes
    val tz = input.timeZoneId
    val references = nutrientReferenceTable(input.nutrientReferenceSet, input.customNutrientReferences)

    // The same six aggregations the server does in SQL, once, and shared by every
    // analytic below — the old per-card loads each rebuilt these from scratch.
    // They cover the whole input; each insight then takes its own window of days.
    val extAll = extendedNutrientEntries(entries, foods, recipes)
    val dailyAll = aggregateDailyNutrientTotals(entries, foods, recipes)
    val timingAll = mealTimingRows(entries, foods, recipes)
    val divAll = foodDiversityRows(entries, foods)
    val weightFoodAll = weightFoodSeries(entries, foods, recipes, input.weights)

    val eveningEntries = entries.filter { it.isAfterLocalHour(input.eveningCutoffHour, tz) }
    // sleepFoodCorrelation takes an Int quality (it mirrors the server's integer
    // column), so the round-trip through SleepRow truncates — keep that, the
    // correlation has always been computed on the truncated value.
    val sleepRows = input.sleep.map { SleepRow(it.entryDate, it.durationMinutes, it.quality.toInt()) }
    val sleepFoodAll = sleepFoodCorrelation(eveningEntries, foods, recipes, sleepRows)

    val windows = InsightWindowStarts(input.endDate, input.rangeDays)
    // Plain summaries of the range read these.
    val extData = extAll.since(windows.range) { it.date }
    val dailyData = dailyAll.since(windows.range) { it.date }
    val timingData = timingAll.since(windows.range) { it.date }

    // TDEE feeds the plateau and forecast cards too, so estimate it once, on the
    // TDEE window whatever the range, with a rough estimate below the normal
    // thresholds. The plateau test itself reads its own shorter window.
    val tdeeData = weightFoodAll.since(windows.of(InsightKind.ADAPTIVE_TDEE)) { it.date }
    val weightSeries = tdeeData.map { Pair(it.date, it.weightKg) }
    val calorieSeries = tdeeData.map { Pair(it.date, it.calories) }
    val tdee = computeAdaptiveTDEE(weightSeries, calorieSeries, allowRough = true)
    // The weight tab's timing card and the sleep tab's pre-sleep card show the
    // same summary.
    val mealTiming = mealTimingOf(timingData, tz)
    val latestWeightKg = input.weights.maxByOrNull { it.entryDate }?.weightKg

    fun weightFood(kind: InsightKind) = weightFoodAll.since(windows.of(kind)) { it.date }

    fun daily(kind: InsightKind) = dailyAll.since(windows.of(kind)) { it.date }

    fun sleepFood(kind: InsightKind) = sleepFoodAll.since(windows.of(kind)) { it.date }

    return InsightsBundle(
        nova = computeNOVAScore(extData.map { Pair(it.calories, it.novaGroup) }),
        omega =
            computeOmegaRatio(
                dailyData.map {
                    OmegaDay(it.date, it.omega3 ?: 0.0, it.omega6 ?: 0.0, minOf(it.omega3Coverage, it.omega6Coverage), it.calories)
                },
                input.biologicalSex,
                references = references,
            ),
        dii =
            computeDIIScore(
                dailyData.map {
                    DIIInput(
                        fiber = it.fiber,
                        omega3 = it.omega3,
                        vitaminC = it.vitaminC,
                        vitaminD = it.vitaminD,
                        vitaminE = it.vitaminE,
                        saturatedFat = it.saturatedFat,
                        transFat = it.transFat,
                        alcohol = it.alcohol,
                        caffeine = it.caffeine,
                        coverage =
                            mapOf(
                                "omega3" to it.omega3Coverage,
                                "vitaminC" to it.vitaminCCoverage,
                                "vitaminD" to it.vitaminDCoverage,
                                "vitaminE" to it.vitaminECoverage,
                                "saturatedFat" to it.saturatedFatCoverage,
                                "transFat" to it.transFatCoverage,
                                "alcohol" to it.alcoholCoverage,
                                "caffeine" to it.caffeineCoverage,
                            ),
                    )
                },
            ),
        tef = computeTEF(dailyData.map { TEFInput(it.protein, it.carbs, it.fat, it.calories, it.alcohol) }),
        proteinPerDay = computeProteinPerDay(extData.map { Triple(it.date, it.mealType, it.protein) }, latestWeightKg),
        frontLoading = computeCalorieFrontLoading(extData.map { Triple(it.date, it.eatenAt, it.calories) }, tz),
        calorieCycling = computeCalorieCycling(dailyData.map { Pair(it.date, it.calories) }),
        weekdayWeekend =
            computeWeekdayWeekendSplit(
                daily(InsightKind.WEEKDAY_WEEKEND).map { DayEntry(it.date, it.calories, it.protein, it.carbs, it.fat, it.fiber) },
            ),
        mealRegularity =
            computeMealRegularity(timingData.map { RegularityInputEntry(it.date, it.mealType, it.eatenAt) }, tz),
        foodDiversity =
            computeFoodDiversity(
                divAll.since(windows.of(InsightKind.FOOD_DIVERSITY)) { it.date }.map {
                    FoodEntry(it.date, it.foodId, it.recipeId, it.foodName)
                },
            ),
        tdee = tdee,
        plateau =
            weightFood(InsightKind.PLATEAU_DETECTION).let { series ->
                detectPlateau(series.map { Pair(it.date, it.weightKg) }, series.map { Pair(it.date, it.calories) }, tdee.estimatedTDEE)
            },
        weightForecast = projectWeight(weightSeries, tdee.weeklyRate, tdee.confidence, tdee.roughEstimate),
        sodiumWeight =
            computeSodiumWeightCorrelation(
                daily(InsightKind.SODIUM_WEIGHT).mapNotNull { day -> day.sodium?.let { SodiumDay(day.date, it, day.sodiumCoverage) } },
                weightFood(InsightKind.SODIUM_WEIGHT).map { Pair(it.date, it.weightKg) },
                ceilingMg = sodiumCeilingMg(input.nutrientReferenceSet, input.customNutrientReferences),
            ),
        caloricLag =
            weightFood(InsightKind.CALORIC_LAG).let { series ->
                computeCaloricLag(series.map { Pair(it.date, it.calories) }, series.map { Pair(it.date, it.weightKg) })
            },
        // Nutrient/weight screens correlate against the day-over-day weight *change*:
        // intake and body weight both trend, and two trending level series correlate
        // spuriously.
        macroImpact =
            computeNutrientOutcomeCorrelations(
                daily(InsightKind.MACRO_IMPACT).map { Pair(it.date, macroMapOf(it.protein, it.carbs, it.fat, it.fiber)) },
                weightDeltasOf(weightFood(InsightKind.MACRO_IMPACT)),
            ),
        mealTiming = mealTiming,
        nutrientAdequacy = computeNutrientAdequacy(dailyData, references, input.biologicalSex),
        foodSleep =
            detectFoodSleepPatterns(
                lateMealFoods(extAll.since(windows.of(InsightKind.FOOD_SLEEP)) { it.date }, tz, input.lateMealCutoffHour),
                sleepFood(InsightKind.FOOD_SLEEP).map { SleepQualityPoint(it.date, it.sleepQuality.toDouble()) },
            ),
        nutrientSleep =
            computeNutrientOutcomeCorrelations(
                daily(InsightKind.NUTRIENT_SLEEP).map { Pair(it.date, macroMapOf(it.protein, it.carbs, it.fat, it.fiber)) },
                sleepFood(InsightKind.NUTRIENT_SLEEP).map { Pair(it.date, it.sleepQuality.toDouble()) },
                // A night carries the date of the morning it ends: day D pairs with D + 1.
                lagDays = 1,
            ),
        preSleepTiming = mealTiming,
        // Sleep runs one night past the range on purpose (see LocalAnalytics.insights):
        // a day's last coffee pairs with the following night.
        caffeineSleep =
            computeCaffeineSleepCutoff(
                extAll.since(windows.of(InsightKind.CAFFEINE_SLEEP)) { it.date }.filter { (it.caffeine ?: 0.0) > 0.0 }.map {
                    CaffeineEntry(it.date, it.eatenAt, it.caffeine!!)
                },
                input.sleep.since(windows.of(InsightKind.CAFFEINE_SLEEP)) { it.entryDate }.map {
                    SleepDataPoint(it.entryDate, it.quality, it.durationMinutes.toDouble(), it.bedtime)
                },
                tz,
            ),
        nutrientAdequacyDays = dailyData.size,
        nutrientReferenceSet = nutrientReferenceSet(input.nutrientReferenceSet),
        nutrientReferences = references,
        biologicalSex = input.biologicalSex?.takeIf { it == "male" || it == "female" },
    )
}

/**
 * First day of each insight's window: the range's own start for the plain
 * summaries, [InsightKind.windowDays] back from [endDate] for the rest. Null when
 * the input carries no range, which keeps every insight on the whole input.
 */
private class InsightWindowStarts(
    private val endDate: String?,
    private val rangeDays: Int?,
) {
    val range: String? = startFor(rangeDays)

    fun of(kind: InsightKind): String? = startFor(rangeDays?.let { kind.windowDays(it) })

    private fun startFor(days: Int?): String? {
        val end = endDate ?: return null
        return days?.let { shiftDate(end, 1 - it) }
    }
}

private inline fun <T> List<T>.since(
    start: String?,
    date: (T) -> String,
): List<T> = if (start == null) this else filter { date(it) >= start }

/**
 * Average intake per tracked nutrient, as a fraction of its reference.
 *
 * Only days whose food actually carried a value for the nutrient (at or above
 * the coverage floor) enter the mean — an unmeasured day is unknown, not zero —
 * and what supplements brought is a lower bound ([intakeEstimate]).
 * Each mean is judged by [assessAdequacy] for [biologicalSex] (both sexes while it
 * is null); fiber follows the 14 g / 1000 kcal AI scaled to the mean logged intake.
 * Sodium's reference is a ceiling (US 2300 mg CDRR).
 */
fun computeNutrientAdequacy(
    days: List<DailyNutrientTotals>,
    references: List<RdaEntry> = RDA_VALUES,
    biologicalSex: String? = null,
): List<NutrientAdequacyItem> {
    val avgCalories = days.map { it.calories }.takeIf { it.isNotEmpty() }?.average()

    fun covered(
        value: (DailyNutrientTotals) -> Double?,
        coverage: (DailyNutrientTotals) -> Double,
    ): List<IntakeDay> = days.map { IntakeDay(value(it), coverage(it) >= MIN_NUTRIENT_COVERAGE) }

    val intakeByKey =
        mapOf(
            "vitaminC" to covered({ it.vitaminC }, { it.vitaminCCoverage }),
            "vitaminD" to covered({ it.vitaminD }, { it.vitaminDCoverage }),
            "vitaminE" to covered({ it.vitaminE }, { it.vitaminECoverage }),
            "sodium" to covered({ it.sodium }, { it.sodiumCoverage }),
            "omega3" to covered({ it.omega3 }, { it.omega3Coverage }),
            "omega6" to covered({ it.omega6 }, { it.omega6Coverage }),
            "fiber" to days.map { IntakeDay(it.fiber, measured = true) },
        )
    return references
        .filter { it.nutrientKey in ADEQUACY_KEYS }
        .map { rda ->
            val key = rda.nutrientKey
            val estimate = intakeEstimate(intakeByKey[key].orEmpty(), days.any { key in it.supplementNutrients })
            val avg = estimate?.avg ?: 0.0
            val lowerBound = estimate?.lowerBound == true
            val assessment =
                assessAdequacy(rda, avg, biologicalSex, avgCalories)
                    .let { if (lowerBound) it.copy(verdict = lowerBoundVerdict(it.verdict, it.type)) else it }
            NutrientAdequacyItem(rda, assessment.pct / 100.0, estimate?.days ?: 0, avg, assessment, lowerBound)
        }
}

// --- internals --------------------------------------------------------------

/** Day-over-day weight change on every date with a weight the day before. */
private fun weightDeltasOf(series: List<WeightFoodPoint>): List<Pair<String, Double>> {
    val byDate = series.mapNotNull { p -> p.weightKg?.let { Pair(p.date, it) } }.toMap()
    return byDate.mapNotNull { (date, kg) ->
        byDate[shiftDate(date, -1)]?.let { prev -> Pair(date, kg - prev) }
    }
}

private fun macroMapOf(
    protein: Double,
    carbs: Double,
    fat: Double,
    fiber: Double,
): Map<String, Double?> = mapOf("protein" to protein, "carbs" to carbs, "fat" to fat, "fiber" to fiber)

private fun AggEntry.isAfterLocalHour(
    hour: Int,
    timeZoneId: String,
): Boolean {
    val minutes = eatenAt?.let { localMinutesOfDay(it, timeZoneId) } ?: return false
    return minutes / 60 >= hour
}

/** Entries eaten close to bedtime, keyed by whichever of food/recipe identifies them. */
private fun lateMealFoods(
    extData: List<ExtendedNutrientEntry>,
    timeZoneId: String,
    cutoffHour: Int,
): List<EveningFoodEntry> =
    extData
        .filter { entry ->
            val eatenAt = entry.eatenAt ?: return@filter false
            val minutes = localMinutesOfDay(eatenAt, timeZoneId) ?: return@filter false
            minutes / 60 >= cutoffHour
        }.mapNotNull { entry ->
            val id = entry.foodId ?: entry.recipeId ?: return@mapNotNull null
            EveningFoodEntry(
                date = entry.date,
                foodId = id,
                foodName = entry.foodName,
                nutrients =
                    mapOf(
                        "calories" to entry.calories,
                        "protein" to entry.protein,
                        "carbs" to entry.carbs,
                        "fat" to entry.fat,
                        "fiber" to entry.fiber,
                    ),
            )
        }

private fun mealTimingOf(
    timingData: List<MealTimingRow>,
    timeZoneId: String,
): MealTimingSummary = extractMealTimingPatterns(timingData.map { MealEntry(it.date, it.eatenAt, it.calories) }, timeZoneId)
