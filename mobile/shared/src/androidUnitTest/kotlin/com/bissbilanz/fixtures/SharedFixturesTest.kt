package com.bissbilanz.fixtures

import com.bissbilanz.analytics.BUDGET_SUGGESTION_LIMIT
import com.bissbilanz.analytics.BudgetCandidate
import com.bissbilanz.analytics.BudgetHistoryEntry
import com.bissbilanz.analytics.BudgetLoggedEntry
import com.bissbilanz.analytics.BudgetMacros
import com.bissbilanz.analytics.BudgetPoolItem
import com.bissbilanz.analytics.GoalMacro
import com.bissbilanz.analytics.GoalRule
import com.bissbilanz.analytics.IntakeDay
import com.bissbilanz.analytics.TodayHeroCaption
import com.bissbilanz.analytics.adjustCalorieGoalForActivity
import com.bissbilanz.analytics.adjustGoalsForActivity
import com.bissbilanz.analytics.assessAdequacy
import com.bissbilanz.analytics.budgetCandidates
import com.bissbilanz.analytics.classifyGoalOutcome
import com.bissbilanz.analytics.customReferencesPayload
import com.bissbilanz.analytics.intakeEstimate
import com.bissbilanz.analytics.lowerBoundVerdict
import com.bissbilanz.analytics.nutrientReferenceSet
import com.bissbilanz.analytics.nutrientReferenceTable
import com.bissbilanz.analytics.referenceValues
import com.bissbilanz.analytics.sodiumCeilingMg
import com.bissbilanz.analytics.suggestForRemainingBudget
import com.bissbilanz.analytics.summarizeGoalAdherence
import com.bissbilanz.analytics.todayHero
import com.bissbilanz.analytics.usualServings
import com.bissbilanz.api.generated.model.ChatCapability
import com.bissbilanz.api.generated.model.DailyStat
import com.bissbilanz.api.generated.model.Food
import com.bissbilanz.api.generated.model.Goals
import com.bissbilanz.api.generated.model.MacroSummary
import com.bissbilanz.api.generated.model.RecipeDetail
import com.bissbilanz.api.generated.model.RecipeIngredient
import com.bissbilanz.api.generated.model.Supplement
import com.bissbilanz.label.NutritionLabelParser
import com.bissbilanz.recap.RecapCalendar
import com.bissbilanz.server.ServerUrl
import com.bissbilanz.server.ServerUrlResult
import com.bissbilanz.server.serverVersionSupported
import com.bissbilanz.util.RatingPromptEntry
import com.bissbilanz.util.RatingPromptInput
import com.bissbilanz.util.RecipeScaleMode
import com.bissbilanz.util.ScheduleRule
import com.bissbilanz.util.SupplementSchedule
import com.bissbilanz.util.aiUnlock
import com.bissbilanz.util.caloriesPerHundredGrams
import com.bissbilanz.util.computeRecipePerServingMacros
import com.bissbilanz.util.convertQuantityForMacros
import com.bissbilanz.util.cookedWeightServingSize
import com.bissbilanz.util.gramsToServings
import com.bissbilanz.util.mealForCurrentTime
import com.bissbilanz.util.normalizeMealType
import com.bissbilanz.util.ratingPrompt
import com.bissbilanz.util.recipeScaleFactor
import com.bissbilanz.util.recipeServingAmount
import com.bissbilanz.util.scaleIngredients
import com.bissbilanz.util.serverTotalsToPerServing
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.boolean
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.decodeFromJsonElement
import kotlinx.serialization.json.double
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.int
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.put
import kotlin.test.Test

/**
 * Asserts tests/fixtures/shared/{goal-rules,recipe-math,label-parsing,budget-suggestions,today-hero,nutrient-references,supplement-schedule,supplement-intake,recap-dates,server-url}.json and the
 * generated-*.json grids (scripts/shared-fixtures) against the shared Kotlin
 * implementation. The web and iOS suites assert the same files.
 */
class SharedFixturesTest {
    @Test
    fun goalRules() = runFixture("goal-rules.json", ::runGoalRules)

    @Test
    fun recipeMath() = runFixture("recipe-math.json", ::runRecipeMath)

    @Test
    fun labelParsing() = runFixture("label-parsing.json", ::runLabelParsing)

    @Test
    fun budgetSuggestions() = runFixture("budget-suggestions.json", ::runBudgetSuggestions)

    @Test
    fun todayHeroFixture() = runFixture("today-hero.json", ::runTodayHero)

    @Test
    fun nutrientReferencesFixture() = runFixture("nutrient-references.json", ::runNutrientReferences)

    @Test
    fun supplementScheduleFixture() = runFixture("supplement-schedule.json", ::runSupplementSchedule)

    @Test
    fun ratingPromptFixture() = runFixture("rating-prompt.json", ::runRatingPrompt)

    @Test
    fun aiUnlockFixture() = runFixture("ai-unlock.json", ::runAiUnlock)

    @Test
    fun supplementIntakeFixture() = runFixture("supplement-intake.json", ::runSupplementIntake)

    @Test
    fun recapDatesFixture() = runFixture("recap-dates.json", ::runRecapDates)

    @Test
    fun serverUrlFixture() = runFixture("server-url.json", ::runServerUrl)

    @Test
    fun generatedGoalRules() = runFixture("generated-goal-rules.json", ::runGoalRules)

    @Test
    fun generatedRecipeMath() = runFixture("generated-recipe-math.json", ::runRecipeMath)

    @Test
    fun generatedUnitConversion() = runFixture("generated-unit-conversion.json", ::runRecipeMath)

    @Test
    fun generatedMealTypes() = runFixture("generated-meal-types.json", ::runMealTypes)

    private fun runMealTypes(case: FixtureCase): JsonElement {
        val i = case.input
        return when (case.fn) {
            "normalizeMealType" -> JsonPrimitive(normalizeMealType(i.string("value")))
            "mealForHour" -> JsonPrimitive(mealForCurrentTime(i.getValue("hour").jsonPrimitive.int))
            else -> error("no Kotlin harness for fn ${case.fn}")
        }
    }

    private fun runGoalRules(case: FixtureCase): JsonElement {
        val i = case.input
        return when (case.fn) {
            "classifyGoalOutcome" -> {
                val rule = GoalRule.entries.first { it.wire == i.string("rule") }
                classifyGoalOutcome(rule, i.double("value"), i.double("goal"))?.wire.json()
            }

            "adjustGoalsForActivity" -> {
                val goals = fixtureJson.decodeFromJsonElement<Goals>(i.getValue("goals"))
                val result =
                    adjustGoalsForActivity(
                        goals,
                        i.getValue("activityCalories").jsonPrimitive.intOrNull,
                        i.getValue("enabled").jsonPrimitive.booleanOrNull!!,
                        i.getValue("creditPercent").jsonPrimitive.intOrNull!!,
                    )!!
                buildJsonObject {
                    put("activityBonus", result.activityBonus)
                    put(
                        "goals",
                        buildJsonObject {
                            put("calorieGoal", result.goals.calorieGoal)
                            put("proteinGoal", result.goals.proteinGoal)
                            put("carbGoal", result.goals.carbGoal)
                            put("fatGoal", result.goals.fatGoal)
                            put("fiberGoal", result.goals.fiberGoal)
                            put("sodiumGoal", result.goals.sodiumGoal)
                            put("sugarGoal", result.goals.sugarGoal)
                        },
                    )
                }
            }

            "adjustCalorieGoalForActivity" ->
                adjustCalorieGoalForActivity(
                    i.getValue("calorieGoal").jsonPrimitive.doubleOrNull,
                    i.getValue("activityCalories").jsonPrimitive.intOrNull,
                    i.getValue("enabled").jsonPrimitive.booleanOrNull!!,
                    i.getValue("creditPercent").jsonPrimitive.intOrNull!!,
                ).json()

            "summarizeGoalAdherence" -> {
                val days = i.getValue("days").jsonArray.map { fixtureJson.decodeFromJsonElement<DailyStat>(it) }
                val goals = fixtureJson.decodeFromJsonElement<Goals>(i.getValue("goals"))
                val activity = i.getValue("activity").jsonObject
                val summary =
                    summarizeGoalAdherence(
                        days,
                        goals,
                        activity.getValue("enabled").jsonPrimitive.booleanOrNull!!,
                        activity.getValue("creditPercent").jsonPrimitive.intOrNull!!,
                    )
                buildJsonArray {
                    for (row in summary) {
                        add(
                            buildJsonObject {
                                put("key", row.macro.key())
                                put("below", row.below)
                                put("met", row.met)
                                put("above", row.above)
                                put("eligible", row.eligible)
                            },
                        )
                    }
                }
            }

            else -> error("no Kotlin harness for fn ${case.fn}")
        }
    }

    private fun GoalMacro.key(): String = name.lowercase()

    private fun runNutrientReferences(case: FixtureCase): JsonElement {
        val i = case.input
        return when (case.fn) {
            "nutrientReference" -> {
                val custom = (i["custom"] as? JsonObject)?.mapValues { it.value.jsonPrimitive.double }
                val entry = nutrientReferenceTable(i.stringOrNull("set"), custom).first { it.nutrientKey == i.string("nutrientKey") }
                val a = assessAdequacy(entry, i.double("intake"), i.stringOrNull("sex"), i.doubleOrNull("avgCalories"))
                buildJsonObject {
                    put("source", entry.source)
                    put("type", a.type)
                    put("target", a.target)
                    put("targetLow", a.targetLow)
                    put("targetHigh", a.targetHigh)
                    put("verdict", a.verdict)
                }
            }

            "nutrientReferenceSet" -> JsonPrimitive(nutrientReferenceSet(i.stringOrNull("value")))

            "referenceValues" ->
                buildJsonObject {
                    referenceValues(i.string("set"), i.stringOrNull("sex")).forEach { (key, value) -> put(key, value) }
                }

            "customReferencesPayload" -> {
                val values = i.getValue("values").jsonObject.mapValues { (it.value as? JsonPrimitive)?.doubleOrNull }
                customReferencesPayload(values, i.stringOrNull("sex"))
                    ?.let { payload -> buildJsonObject { payload.forEach { (key, value) -> put(key, value) } } }
                    ?: JsonNull
            }

            "sodiumCeilingMg" -> {
                val custom = (i["custom"] as? JsonObject)?.mapValues { it.value.jsonPrimitive.double }
                JsonPrimitive(sodiumCeilingMg(i.stringOrNull("set"), custom))
            }

            else -> error("no Kotlin harness for fn ${case.fn}")
        }
    }

    private fun runSupplementIntake(case: FixtureCase): JsonElement {
        val i = case.input
        return when (case.fn) {
            "intakeEstimate" -> {
                val days =
                    i.getValue("days").jsonArray.map { it.jsonObject }.map { day ->
                        IntakeDay(day.doubleOrNull("value"), day.getValue("measured").jsonPrimitive.boolean)
                    }
                intakeEstimate(days, i.getValue("supplemented").jsonPrimitive.boolean)
                    ?.let { estimate ->
                        buildJsonObject {
                            put("avg", estimate.avg)
                            put("days", estimate.days)
                            put("lowerBound", estimate.lowerBound)
                        }
                    } ?: JsonNull
            }

            "lowerBoundVerdict" -> JsonPrimitive(lowerBoundVerdict(i.string("verdict"), i.string("type")))

            else -> error("no Kotlin harness for fn ${case.fn}")
        }
    }

    private fun runRatingPrompt(case: FixtureCase): JsonElement {
        val i = case.input
        return when (case.fn) {
            "ratingPrompt" ->
                ratingPrompt(
                    RatingPromptInput(
                        today = i.string("today"),
                        answeredOn = i.stringOrNull("answeredOn"),
                        asked = i.strings("asked").toSet(),
                        hasRatings = i.getValue("hasRatings").jsonPrimitive.boolean,
                        unrated = i.strings("unrated").toSet(),
                        yesterday =
                            i.getValue("yesterday").jsonArray.map { it.jsonObject }.map {
                                RatingPromptEntry(it.string("id"), it.stringOrNull("itemId"), it.double("kcal"))
                            },
                    ),
                ).json()

            else -> error("no Kotlin harness for fn ${case.fn}")
        }
    }

    private fun runAiUnlock(case: FixtureCase): JsonElement {
        val i = case.input
        return when (case.fn) {
            "aiUnlock" -> {
                val capability =
                    (i["capability"] as? JsonObject)?.let {
                        ChatCapability(
                            available = it.getValue("available").jsonPrimitive.boolean,
                            blockedReason = it.stringOrNull("blockedReason"),
                        )
                    }
                val unlock = aiUnlock(i.getValue("pending").jsonPrimitive.boolean, capability)
                buildJsonObject {
                    put("pending", unlock.pending)
                    put("visible", unlock.visible)
                }
            }

            else -> error("no Kotlin harness for fn ${case.fn}")
        }
    }

    private fun runSupplementSchedule(case: FixtureCase): JsonElement {
        val i = case.input
        return when (case.fn) {
            "normalizeScheduleRule" -> ScheduleRule.normalize(i.stringOrNull("rule")).json()

            "isScheduleDue" ->
                JsonPrimitive(
                    SupplementSchedule.isScheduleDue(
                        ScheduleRule.parse(i.stringOrNull("rule")),
                        i.stringOrNull("startDate"),
                        i.string("day"),
                    ),
                )

            "scheduleRuleFromLegacy" ->
                scheduleType(i.string("scheduleType"))
                    ?.let { ScheduleRule.fromLegacy(it, i.ints("scheduleDays")) }
                    ?.format()
                    .json()

            "legacyScheduleFromRule" -> {
                val legacy = ScheduleRule.parse(i.stringOrNull("rule"))!!.legacySchedule
                buildJsonObject {
                    put("scheduleType", legacy.scheduleType.value)
                    put("scheduleDays", legacy.scheduleDays?.let { days -> JsonArray(days.map { JsonPrimitive(it) }) } ?: JsonNull)
                }
            }

            "supplementScheduleRule" ->
                scheduleType(i.string("scheduleType"))
                    ?.let { SupplementSchedule.rule(i.stringOrNull("scheduleRule"), it, i.ints("scheduleDays")) }
                    ?.format()
                    .json()

            "nextScheduleDay" ->
                SupplementSchedule
                    .nextScheduleDay(
                        ScheduleRule.parse(i.stringOrNull("rule")),
                        i.stringOrNull("startDate"),
                        i.string("from"),
                    ).json()

            else -> error("no Kotlin harness for fn ${case.fn}")
        }
    }

    /** The legacy `scheduleType` a fixture names; one this build does not know describes no rule. */
    private fun scheduleType(value: String): Supplement.ScheduleType? = Supplement.ScheduleType.entries.firstOrNull { it.value == value }

    private fun runRecapDates(case: FixtureCase): JsonElement {
        val year =
            case.input
                .getValue("year")
                .jsonPrimitive.int
        val today = case.input.string("today")
        return buildJsonObject {
            put("unlocked", RecapCalendar.isUnlocked(year, today))
            put("settled", RecapCalendar.isSettled(year, today))
            put("announced", RecapCalendar.announcedYear(today))
        }
    }

    private fun runServerUrl(case: FixtureCase): JsonElement {
        val i = case.input
        return when (case.fn) {
            "serverUrl" ->
                when (val result = ServerUrl.normalize(i.string("text"), i.getValue("allowHttp").jsonPrimitive.booleanOrNull!!)) {
                    is ServerUrlResult.Accepted -> buildJsonObject { put("url", result.url) }
                    is ServerUrlResult.Rejected -> buildJsonObject { put("error", result.error.name.lowercase()) }
                }

            "serverVersionSupported" -> JsonPrimitive(serverVersionSupported(i.string("version"), i.string("minimum")))

            else -> error("no Kotlin harness for fn ${case.fn}")
        }
    }

    private fun runTodayHero(case: FixtureCase): JsonElement {
        val i = case.input
        check(case.fn == "todayHero") { "no Kotlin harness for fn ${case.fn}" }
        val hero =
            todayHero(
                mode = (i.getValue("mode") as? JsonPrimitive)?.takeIf { it.isString }?.content,
                eaten = i.double("eaten"),
                goal = i.doubleOrNull("goal"),
                activityBonus = i.getValue("activityBonus").jsonPrimitive.int,
            )
        return buildJsonObject {
            put("eaten", hero.eaten)
            put("goal", hero.goal)
            put("figure", hero.figure)
            put("label", hero.label.name.lowercase())
            put("tone", hero.tone.name.lowercase())
            put("over", hero.over)
            put("progress", hero.progress)
            put("leftCaption", hero.leftCaption.json())
            put("rightCaption", hero.rightCaption.json())
            put("activityNote", hero.activityNote)
        }
    }

    private fun TodayHeroCaption?.json(): JsonElement =
        if (this == null) {
            JsonNull
        } else {
            buildJsonObject {
                put("kind", kind.name.lowercase())
                put("value", value)
            }
        }

    private fun runBudgetSuggestions(case: FixtureCase): JsonElement {
        val i = case.input
        return when (case.fn) {
            "suggestForRemainingBudget" -> {
                val activity = i.getValue("activity").jsonObject
                val suggestions =
                    suggestForRemainingBudget(
                        date = i.string("date"),
                        today = i.string("today"),
                        goals = (i.getValue("goals") as? JsonObject)?.let { fixtureJson.decodeFromJsonElement<Goals>(it) },
                        activityCalories = i.getValue("activityCalories").jsonPrimitive.intOrNull,
                        activityEnabled = activity.getValue("enabled").jsonPrimitive.booleanOrNull!!,
                        creditPercent = activity.getValue("creditPercent").jsonPrimitive.intOrNull!!,
                        eaten = i.getValue("eaten").jsonObject.budgetMacros(),
                        mealType = i.string("mealType"),
                        loggedToday =
                            i.getValue("loggedToday").jsonArray.map {
                                BudgetLoggedEntry(it.jsonObject.string("key"), it.jsonObject.string("mealType"))
                            },
                        candidates =
                            i.getValue("candidates").jsonArray.map {
                                val candidate = it.jsonObject
                                BudgetCandidate(
                                    key = candidate.string("key"),
                                    perServing = candidate.getValue("perServing").jsonObject.budgetMacros(),
                                    usualServings = candidate.double("usualServings"),
                                    logCount = candidate.getValue("logCount").jsonPrimitive.int,
                                )
                            },
                        limit = i["limit"]?.jsonPrimitive?.intOrNull ?: BUDGET_SUGGESTION_LIMIT,
                    )
                buildJsonArray {
                    for (suggestion in suggestions) {
                        add(
                            buildJsonObject {
                                put("key", suggestion.key)
                                put("servings", suggestion.servings)
                                put("calories", suggestion.macros.calories)
                                put("protein", suggestion.macros.protein)
                                put("carbs", suggestion.macros.carbs)
                                put("fat", suggestion.macros.fat)
                                put("fiber", suggestion.macros.fiber)
                                put("helps", suggestion.helps?.wire)
                            },
                        )
                    }
                }
            }

            "usualServings" -> usualServings(i.getValue("newestFirst").jsonArray.map { it.jsonPrimitive.double }).json()

            "budgetCandidates" -> {
                val candidates =
                    budgetCandidates(
                        today = i.string("today"),
                        items =
                            i.getValue("items").jsonArray.map {
                                val item = it.jsonObject
                                BudgetPoolItem(
                                    key = item.string("key"),
                                    perServing = item.getValue("perServing").jsonObject.budgetMacros(),
                                    lastServings = item.doubleOrNull("lastServings"),
                                )
                            },
                        history =
                            i.getValue("history").jsonArray.map {
                                val entry = it.jsonObject
                                BudgetHistoryEntry(
                                    id = entry.string("id"),
                                    key = entry.string("key"),
                                    servings = entry.double("servings"),
                                    date = entry.string("date"),
                                    loggedAt = entry.getValue("loggedAt").jsonPrimitive.longOrNull,
                                )
                            },
                    )
                buildJsonArray {
                    for (candidate in candidates) {
                        add(
                            buildJsonObject {
                                put("key", candidate.key)
                                put("perServing", candidate.perServing.json())
                                put("usualServings", candidate.usualServings)
                                put("logCount", candidate.logCount)
                            },
                        )
                    }
                }
            }

            else -> error("no Kotlin harness for fn ${case.fn}")
        }
    }

    private fun JsonObject.budgetMacros(): BudgetMacros =
        BudgetMacros(double("calories"), double("protein"), double("carbs"), double("fat"), double("fiber"))

    private fun BudgetMacros.json(): JsonObject =
        buildJsonObject {
            put("calories", calories)
            put("protein", protein)
            put("carbs", carbs)
            put("fat", fat)
            put("fiber", fiber)
        }

    private fun runRecipeMath(case: FixtureCase): JsonElement {
        val i = case.input
        return when (case.fn) {
            "convertQuantityForMacros" ->
                JsonPrimitive(convertQuantityForMacros(i.double("quantity"), i.string("from"), i.string("to")))

            "recipeMacros" -> {
                val ingredients = i.getValue("ingredients").jsonArray.map { it.jsonObject }
                val foods =
                    ingredients
                        .mapIndexed {
                            index,
                            ing,
                            ->
                            "f$index" to fixtureJson.decodeFromJsonElement<Food>(foodJson("f$index", ing))
                        }.toMap()
                val recipeIngredients =
                    ingredients.mapIndexed { index, ing ->
                        fixtureJson.decodeFromJsonElement<RecipeIngredient>(
                            buildJsonObject {
                                put("foodId", "f$index")
                                put("quantity", ing.double("quantity"))
                                put("servingUnit", ing.string("servingUnit"))
                                put("sortOrder", index)
                            },
                        )
                    }
                val totalServings = i.double("totalServings")
                val perServing = computeRecipePerServingMacros(recipeIngredients, totalServings) { foods[it] } ?: return JsonNull
                // Kotlin only aggregates per serving, so `total` is derived here; it is really asserted on web and iOS.
                buildJsonObject {
                    put("perServing", perServing.json())
                    put(
                        "total",
                        MacroSummary(
                            perServing.calories * totalServings,
                            perServing.protein * totalServings,
                            perServing.carbs * totalServings,
                            perServing.fat * totalServings,
                            perServing.fiber * totalServings,
                        ).json(),
                    )
                }
            }

            "cookedWeightServingSize" -> cookedWeightServingSize(i.doubleOrNull("cookedWeight"), i.double("totalServings")).json()

            "gramsToServings" -> gramsToServings(i.double("grams"), i.doubleOrNull("cookedWeight"), i.double("totalServings")).json()

            "caloriesPerHundredGrams" -> {
                val totalServings = i.double("totalServings")
                caloriesPerHundredGrams(i.double("calories") / totalServings, i.doubleOrNull("cookedWeight"), totalServings).json()
            }

            "recipeScaleFactor" ->
                recipeScaleFactor(
                    i.double("totalServings"),
                    i.doubleOrNull("cookedWeight"),
                    i.double("amount"),
                    if (i.string("mode") == "grams") RecipeScaleMode.Grams else RecipeScaleMode.Servings,
                ).json()

            "scaleIngredients" -> {
                val ingredients =
                    i.getValue("ingredients").jsonArray.mapIndexed { index, element ->
                        fixtureJson.decodeFromJsonElement<RecipeIngredient>(
                            buildJsonObject {
                                for ((key, value) in element.jsonObject) put(key, value)
                                put("sortOrder", index)
                            },
                        )
                    }
                buildJsonArray {
                    for (ing in scaleIngredients(ingredients, i.double("factor"))) {
                        add(
                            buildJsonObject {
                                put("foodId", ing.foodId)
                                put("quantity", ing.quantity)
                                put("servingUnit", ing.servingUnit.value)
                            },
                        )
                    }
                }
            }

            "recipeServingAmount" -> {
                val ingredients =
                    (i.getValue("ingredients") as? JsonArray).orEmpty().map { element ->
                        val row = element.jsonObject
                        fixtureJson.decodeFromJsonElement<RecipeIngredient>(
                            buildJsonObject {
                                put("foodId", "f")
                                put("quantity", row.double("quantity"))
                                put("servingUnit", row.string("servingUnit"))
                                put("sortOrder", 0)
                            },
                        )
                    }
                val amount = recipeServingAmount(i.doubleOrNull("cookedWeight"), i.double("totalServings"), ingredients)
                if (amount == null) {
                    JsonNull
                } else {
                    buildJsonObject {
                        put("amount", amount.amount)
                        put("unit", amount.unit)
                        put("estimated", amount.isEstimated)
                    }
                }
            }

            "wholeToPerServing" -> {
                val macros = i.getValue("macros").jsonObject
                val recipe =
                    fixtureJson.decodeFromJsonElement<RecipeDetail>(
                        buildJsonObject {
                            put("id", "r")
                            put("userId", "u")
                            put("name", "Recipe")
                            put("totalServings", i.double("totalServings"))
                            put("isFavorite", false)
                            put("imageUrl", JsonNull)
                            for (key in MACROS) put(key, macros.double(key))
                            put("ingredients", buildJsonArray { })
                        },
                    )
                val perServing = recipe.serverTotalsToPerServing()
                MacroSummary(perServing.calories, perServing.protein, perServing.carbs, perServing.fat, perServing.fiber).json()
            }

            else -> error("no Kotlin harness for fn ${case.fn}")
        }
    }

    private fun runLabelParsing(case: FixtureCase): JsonElement {
        val i = case.input
        return when (case.fn) {
            "parseRows" -> {
                val parsed = NutritionLabelParser.parse(i.strings("rows"))
                buildJsonObject {
                    put("calories", parsed.calories)
                    put("protein", parsed.protein)
                    put("carbs", parsed.carbs)
                    put("fat", parsed.fat)
                    put("fiber", parsed.fiber)
                    put("sugar", parsed.sugar)
                    put("saturatedFat", parsed.saturatedFat)
                    put("salt", parsed.salt)
                    put("sodium", parsed.sodium)
                    put("isVolume", parsed.isVolume)
                }
            }

            "isVolumeBasis" -> JsonPrimitive(NutritionLabelParser.isVolumeBasis(i.strings("rows")))

            "parseDecimal" ->
                NutritionLabelParser
                    .parseDecimal(i.string("token"), i.getValue("energyKJ").jsonPrimitive.booleanOrNull!!)
                    .json()

            else -> error("no Kotlin harness for fn ${case.fn}")
        }
    }

    private fun foodJson(
        id: String,
        ingredient: JsonObject,
    ): JsonObject {
        val food = ingredient.getValue("food").jsonObject
        return buildJsonObject {
            put("id", id)
            put("userId", "u")
            put("name", "Food $id")
            put("brand", JsonNull)
            put("servingSize", food.double("servingSize"))
            put("servingUnit", food.string("servingUnit"))
            for (key in MACROS) put(key, food.double(key))
            put("barcode", JsonNull)
            put("nutriScore", JsonNull)
            put("novaGroup", JsonNull)
            put("additives", JsonNull)
            put("ingredientsText", JsonNull)
            put("imageUrl", JsonNull)
            put("isFavorite", false)
        }
    }

    private fun MacroSummary.json(): JsonObject =
        buildJsonObject {
            put("calories", calories)
            put("protein", protein)
            put("carbs", carbs)
            put("fat", fat)
            put("fiber", fiber)
        }

    private fun JsonObject.string(key: String): String = getValue(key).jsonPrimitive.content

    private fun JsonObject.stringOrNull(key: String): String? = (get(key) as? JsonPrimitive)?.takeIf { it.isString }?.content

    private fun JsonObject.double(key: String): Double = getValue(key).jsonPrimitive.doubleOrNull!!

    private fun JsonObject.doubleOrNull(key: String): Double? = getValue(key).jsonPrimitive.doubleOrNull

    private fun JsonObject.strings(key: String): List<String> = getValue(key).jsonArray.map { it.jsonPrimitive.content }

    private fun JsonObject.ints(key: String): List<Int>? = (get(key) as? JsonArray)?.map { it.jsonPrimitive.int }

    private fun String?.json(): JsonElement = if (this == null) JsonNull else JsonPrimitive(this)

    private fun Double?.json(): JsonElement = if (this == null) JsonNull else JsonPrimitive(this)

    private companion object {
        val MACROS = listOf("calories", "protein", "carbs", "fat", "fiber")
    }
}
