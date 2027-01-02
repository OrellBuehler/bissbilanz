package com.bissbilanz.android.screenshots

import androidx.annotation.StringRes
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isToggleable
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onLast
import androidx.compose.ui.test.performClick
import com.bissbilanz.android.R
import com.bissbilanz.android.navigation.AppNavigation
import com.bissbilanz.android.navigation.ledgerTabTestTag
import com.bissbilanz.android.ui.components.RecipeEditTestTags
import com.bissbilanz.android.ui.theme.BissbilanzTheme
import com.bissbilanz.auth.AuthManager
import com.bissbilanz.repository.FoodRepository
import com.bissbilanz.util.newTempId
import io.mockk.coEvery
import io.mockk.every
import io.mockk.mockkStatic
import io.mockk.spyk
import io.mockk.unmockkStatic
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TestRule
import org.junit.runner.RunWith
import org.junit.runners.model.Statement
import org.koin.core.context.GlobalContext
import org.koin.dsl.module
import org.robolectric.ParameterizedRobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import org.robolectric.shadows.ShadowAlarmManager

/**
 * The pictures of the web app's help center (`src/lib/help/content/`), in both languages on the
 * demo diary, with the places their numbered markers point at ([captureGuide]). A marker is found
 * by the text the app shows there, so a guide cannot point at a button that moved or went away.
 */
@RunWith(ParameterizedRobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [31], application = ScreenshotApp::class, qualifiers = PHONE)
class HelpGuideScreenshotTest(
    private val language: String,
) {
    private val german = language == "de"

    /** The language of the run, and ids that count up: recent foods of one day come in their order. */
    @get:Rule(order = 0)
    val inLanguage =
        TestRule { base, _ ->
            object : Statement() {
                override fun evaluate() {
                    RuntimeEnvironment.setQualifiers("+$language")
                    var ids = 0
                    mockkStatic(::newTempId)
                    every { newTempId() } answers { "temp_%08d".format(ids++) }
                    try {
                        base.evaluate()
                    } finally {
                        unmockkStatic(::newTempId)
                    }
                }
            }
        }

    @get:Rule(order = 1)
    val seeded =
        SeededApp(
            module {
                single<FoodRepository> {
                    spyk(FoodRepository(get(), get(), get(), get(), get(), get(), get(), get(), get())) {
                        coEvery { searchSwissFoods(any(), "en") } returns SwissFoodScreenshotTest.english
                        coEvery { searchSwissFoods(any(), "de") } returns SwissFoodScreenshotTest.german
                    }
                }
            },
        )

    @get:Rule(order = 2)
    val compose = createComposeRule()

    private fun guide(
        name: String,
        screen: String,
        vararg spots: Pair<String, Spot>,
        query: String? = null,
        from: Spot? = null,
        to: Spot? = null,
        seed: () -> Unit = {},
        then: () -> Unit = {},
    ) {
        seeded.open(screen, query)
        // Settings in Local mode asks the server which sign-in buttons to show.
        val koin = GlobalContext.get()
        val auth = spyk(koin.get<AuthManager>()) { coEvery { fetchLoginProviders() } returns null }
        koin.loadModules(listOf(module { single<AuthManager> { auth } }))
        seed()
        compose.setContent { BissbilanzTheme { AppNavigation() } }
        compose.settle()
        then()
        compose.settle()
        compose.captureGuide("$name-$language", spots.toMap(), from, to)
    }

    private fun button(
        @StringRes id: Int,
        vararg args: Any,
    ) = labelled(id, *args) and hasClickAction()

    private fun containing(
        @StringRes id: Int,
    ) = hasText(string(id), substring = true, ignoreCase = true)

    private fun tap(matcher: SemanticsMatcher) {
        compose.onAllNodes(matcher).onLast().performClick()
    }

    private val amount get() = spot(button(R.string.log_food_less), button(R.string.log_food_more))

    private val yogurt = if (german) "Griechischer Joghurt" else "Greek yogurt"
    private val rice = if (german) "Basmatireis" else "Basmati rice"
    private val bowl = if (german) "Poulet-Reis-Bowl" else "Chicken rice bowl"

    @Test
    fun today() =
        guide(
            "today",
            "home",
            "left" to spot(containing(R.string.dashboard_kcal_left)),
            "macros" to spot(labelled(R.string.macro_protein), hasText("31/30")),
            "add" to spot(button(R.string.dashboard_add_to_meal, string(R.string.meal_type_breakfast))),
            "log" to spot(button(R.string.ledger_log_food)),
            "days" to spot(button(R.string.dashboard_previous_day), labelled(R.string.dashboard_next_day)),
            "layout" to spot(button(R.string.dashboard_layout_title)),
            "more" to spot(hasTestTag(ledgerTabTestTag("settings"))),
        )

    @Test
    fun dashboardLayout() =
        guide(
            "dashboard-layout",
            "dashboard-layout",
            "question" to spot(labelled(R.string.rating_prompt_title), labelled(R.string.rating_prompt_setting_desc)),
            "switch" to spot(isToggleable(), index = 1),
            "order" to spot(button(R.string.dashboard_layout_drag_handle), index = 1),
        )

    @Test
    fun logFood() =
        guide(
            "log-food",
            "log-food",
            "meal" to spot(button(R.string.meal_type_dinner)),
            "search" to spot(button(R.string.food_search_placeholder)),
            "scan" to spot(button(R.string.log_food_scan)),
            "tabs" to spot(button(R.string.food_search_tab_recent), button(R.string.recipe_list_title)),
            "fits" to spot(labelled(R.string.log_food_fits_title), hasText(rice)),
            "add" to spot(button(R.string.log_food_add_one, yogurt)),
            "more" to spot(button(R.string.log_food_more_actions)),
        )

    @Test
    fun logAmount() =
        guide(
            "log-amount",
            "log-food",
            "amount" to amount,
            then = { tap(hasText(yogurt) and hasClickAction()) },
        )

    @Test
    fun swissFoods() =
        guide(
            "swiss-foods",
            "log-food",
            "own" to spot(hasText(rice)),
            "source" to spot(containing(R.string.food_search_swiss_section)),
            "add" to spot(hasText(if (german) "Reis, weiss, gekocht" else "Rice, white, cooked")),
            query = if (german) "reis" else "rice",
        )

    @Test
    fun editEntry() =
        guide(
            "edit-entry",
            "entry-edit",
            "details" to spot(button(R.string.entry_edit_meal_type_label), button(R.string.entry_edit_time_label)),
            "amount" to amount,
            "save" to spot(button(R.string.action_save)),
            "delete" to spot(button(R.string.action_delete)),
        )

    @Test
    fun foods() =
        guide(
            "foods",
            "foods",
            "search" to spot(button(R.string.food_search_placeholder)),
            "tabs" to spot(button(R.string.food_search_tab_all), button(R.string.rating_tab)),
            "create" to spot(button(R.string.food_search_create)),
            "menu" to spot(button(R.string.food_package_more)),
            "duplicates" to spot(button(R.string.food_duplicates_title)),
            "log" to spot(button(R.string.food_search_quick_log)),
        )

    @Test
    fun food() =
        guide(
            "food",
            "nutrients",
            "favorite" to spot(button(R.string.action_favorite)),
            "rating" to spot(labelled(R.string.rating_title), index = 1),
            "edit" to spot(button(R.string.action_edit)),
            "log" to spot(button(R.string.log_food_less), button(R.string.food_detail_log_to, string(R.string.meal_type_dinner))),
        )

    @Test
    fun newFood() =
        guide(
            "new-food",
            "foods",
            "label" to spot(button(R.string.scan_label)),
            "barcode" to spot(button(R.string.scan_barcode_title)),
            "per" to spot(button(R.string.food_form_per_serving), button(R.string.food_form_per_100_g)),
            "save" to spot(labelled(R.string.action_save)),
            then = {
                tap(button(R.string.food_search_create))
                compose.settle()
                tap(button(R.string.food_search_create_food))
            },
        )

    @Test
    fun recipe() =
        guide(
            "recipe",
            "recipe-bowl",
            "cook" to spot(button(R.string.recipe_detail_start_cooking)),
            "amount" to amount,
            "log" to spot(button(R.string.food_detail_log_to, string(R.string.meal_type_dinner))),
            "edit" to spot(button(R.string.action_edit)),
            "menu" to spot(button(R.string.food_detail_more_actions)),
        )

    @Test
    fun recipeEdit() =
        guide(
            "recipe-edit",
            "recipe-edit",
            "servings" to spot(labelled(R.string.recipe_edit_total_servings)),
            "weight" to spot(labelled(R.string.recipe_edit_cooked_weight)),
            "add" to spot(hasTestTag(RecipeEditTestTags.ADD_INGREDIENT)),
            "ingredient" to spot(hasText(if (german) "Haferflocken" else "Rolled oats"), button(R.string.recipe_edit_remove)),
        )

    @Test
    fun recipeCook() =
        guide(
            "recipe-cook",
            "recipe-cook",
            "check" to spot(isToggleable()),
            "next" to spot(button(R.string.recipe_cook_next)),
        )

    @Test
    fun recipeSuggestions() =
        guide(
            "recipe-suggestions",
            "recipe-suggestions",
            "left" to spot(labelled(R.string.recipe_suggestions_remaining_header), hasText("199"), hasText("kcal")),
            "recipe" to spot(hasText("Overnight Oats", substring = true)),
            to = spot(hasText("Overnight Oats", substring = true)),
        )

    @Test
    @Config(qualifiers = TALLEST)
    fun goals() =
        guide(
            "goals",
            "settings",
            "calories" to spot(labelled(R.string.macro_calories)),
            "macros" to
                Spot(
                    listOf(
                        labelled(R.string.macro_protein) to 0,
                        hasText("27%", substring = true) to 0,
                        SemanticsMatcher.keyIsDefined(SemanticsProperties.ProgressBarRangeInfo) to 2,
                    ),
                ),
            "save" to spot(button(R.string.action_save)),
            "reference" to spot(button(R.string.settings_reference_values)),
            "workouts" to spot(isToggleable()),
            from = spot(labelled(R.string.settings_daily_goals)),
            to = spot(isToggleable()),
        )

    @Test
    @Config(qualifiers = TALL)
    fun maintenance() =
        guide(
            "maintenance",
            "maintenance",
            "period" to spot(hasText("2") and hasClickAction(), hasText("12") and hasClickAction()),
            "ratio" to spot(containing(R.string.maintenance_muscle), hasText("30% / 70%")),
            "result" to spot(hasText("2314"), hasText("kcal"), labelled(R.string.maintenance_estimated_calories)),
            "range" to spot(labelled(R.string.insights_likely_range, "2150", "2450")),
            to = spot(labelled(R.string.maintenance_muscle_mass_change)),
            then = { tap(button(R.string.maintenance_calculate)) },
        )

    @Test
    fun weight() =
        guide(
            "weight",
            "weight",
            "add" to spot(button(R.string.weight_add_content_desc)),
            "trend" to spot(hasContentDescription(string(R.string.ledger_weight_trend_steady), substring = true)),
            "projected" to
                spot(labelled(R.string.ledger_weight_projected), hasText("73", substring = true), hasText("90d", substring = true)),
            "target" to spot(labelled(R.string.ledger_weight_target), hasText(if (german) "1,8 kg" else "1.8 kg")),
            "range" to spot(hasText("7d") and hasClickAction(), button(R.string.weight_range_all)),
        )

    @Test
    fun sleepLog() =
        guide(
            "sleep-log",
            "sleep-log",
            "date" to spot(button(R.string.insights_sleep_date_label)),
            "duration" to spot(labelled(R.string.insights_sleep_duration_label)),
            "quality" to spot(labelled(R.string.ledger_sleep_quality), labelled(R.string.sleep_quality_great)),
            "times" to spot(isToggleable()),
        )

    @Test
    fun supplements() =
        guide(
            "supplements",
            "supplements",
            "check" to spot(isToggleable(), index = 1),
            "add" to spot(button(R.string.supplements_add)),
            "edit" to spot(button(R.string.supplements_edit)),
            "history" to spot(button(R.string.fasting_history)),
            to = spot(isToggleable(), index = 3),
        )

    @Test
    fun supplementSchedule() =
        guide(
            "supplement-schedule",
            "supplement-add",
            "repeats" to spot(button(R.string.supplement_schedule_frequency_daily), button(R.string.supplement_schedule_frequency_monthly)),
            "every" to amount,
            "next" to spot(hasText(string(R.string.supplement_schedule_next, "").trim(), substring = true)),
            "time" to spot(button(R.string.supplement_edit_time_of_day)),
            "reminders" to spot(button(R.string.supplement_add_reminder)),
        )

    @Test
    fun fasting() =
        guide(
            "fasting",
            "fasting",
            "start" to spot(button(R.string.fasting_started)),
            "target" to spot(button(R.string.fasting_target)),
            "notification" to spot(isToggleable()),
            "history" to spot(labelled(R.string.fasting_history)),
            "end" to spot(button(R.string.fasting_end)),
        )

    @Test
    fun insights() =
        guide(
            "insights",
            "insights",
            "range" to spot(button(R.string.insights_range_7_days), button(R.string.insights_range_90_days)),
            "tabs" to spot(button(R.string.insights_tab_overview), button(R.string.sleep_section_title)),
            "collapse" to spot(button(R.string.insights_trends)),
        )

    @Test
    fun mealPlan() =
        guide(
            "meal-plan",
            "meal-plan",
            "week" to spot(button(R.string.meal_plan_previous_week), button(R.string.meal_plan_next_week)),
            "choose" to spot(button(R.string.meal_plan_choose)),
            "meal" to spot(hasText(bowl) and hasClickAction()),
            "balance" to spot(button(R.string.balance_title)),
            "fill" to spot(button(R.string.fill_title)),
            "list" to spot(button(R.string.shopping_title)),
            seed = { PlanSeed.week(german) },
        )

    @Test
    fun shoppingList() =
        guide(
            "shopping-list",
            "shopping",
            "add" to spot(hasTestTag("shoppingAdd")),
            "check" to spot(isToggleable()),
            "more" to spot(button(R.string.shopping_item_actions, if (german) "Brokkoli" else "Broccoli")),
            "share" to spot(button(R.string.shopping_share)),
            to = spot(hasText(if (german) "Backpapier" else "Baking paper")),
            seed = {
                PlanSeed.week(german)
                PlanSeed.list(german)
            },
        )

    @Test
    fun training() =
        guide(
            "training",
            "home",
            "start" to spot(button(R.string.training_start)),
            "cardio" to spot(button(R.string.training_log_cardio)),
            "past" to spot(button(R.string.training_enter_past)),
            "exercises" to spot(button(R.string.training_exercises)),
            "history" to spot(hasText(if (german) "Beine" else "Legs", substring = true)),
            to = spot(hasText(if (german) "Beine" else "Legs", substring = true)),
            seed = { TrainingSeed.week(german, running = false) },
            then = { openTraining() },
        )

    @Test
    fun workout() =
        guide(
            "workout",
            "home",
            "exercise" to spot(hasText(if (german) "Bankdrücken" else "Bench press") and hasClickAction()),
            "values" to
                spot(
                    hasContentDescription("${string(R.string.training_weight)} −"),
                    hasContentDescription("${string(R.string.training_reps_label)} +"),
                ),
            "last" to spot(labelled(R.string.training_last_time)),
            "add" to spot(button(R.string.training_add_set), button(R.string.training_add_warmup)),
            "rest" to spot(labelled(R.string.training_rest), button(R.string.training_skip_rest)),
            "done" to spot(button(R.string.training_done)),
            "menu" to spot(button(R.string.food_package_more)),
            seed = {
                // Without it the workout asks for exact alarms while the rest runs.
                ShadowAlarmManager.setCanScheduleExactAlarms(true)
                TrainingSeed.week(german, running = true)
            },
            then = {
                openTraining()
                tap(button(R.string.training_continue))
            },
        )

    private fun openTraining() {
        tap(hasTestTag(ledgerTabTestTag("settings")))
        compose.settle()
        tap(button(R.string.training_title))
        compose.settle()
    }

    companion object {
        @JvmStatic
        @ParameterizedRobolectricTestRunner.Parameters(name = "{0}")
        fun languages() = listOf(arrayOf("en"), arrayOf("de"))
    }
}
