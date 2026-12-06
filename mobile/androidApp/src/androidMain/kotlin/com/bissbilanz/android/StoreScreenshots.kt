package com.bissbilanz.android

import android.content.Context
import android.content.Intent
import android.util.Log
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.fasting.FastingNotifier
import com.bissbilanz.android.navigation.NavTabPrefs
import com.bissbilanz.android.navigation.PendingNavigation
import com.bissbilanz.android.tips.TipIds
import com.bissbilanz.android.tips.TipStore
import com.bissbilanz.api.UpdateGate
import com.bissbilanz.mode.AppMode
import com.bissbilanz.mode.AppModeManager
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.datetime.TimeZone
import kotlinx.datetime.todayIn
import org.koin.java.KoinJavaComponent
import kotlin.time.Clock

/**
 * Debug-only launch mode for the Play Store screenshots
 * (`scripts/android/store-screenshots.sh`, workflow `store-screenshots-android.yml`).
 *
 * `am start -n .../.MainActivity --es store_screenshot <screen>` makes a debug build run
 * in Local mode on invented demo data ([StoreScreenshotSeed]), so no real diary ever ends
 * up in a screenshot: the first launch fills the throwaway emulator database, later
 * launches reuse it. Every entry point is behind `BuildConfig.DEBUG`, a compile-time
 * constant, so release builds drop the whole thing.
 *
 * Language and appearance are not handled here: the script writes the app's own language
 * preference before the launch and flips the emulator's night mode.
 *
 * Screens: `home`, `log-food`, `foods`, `favorites`, `insights` (with
 * `--es store_screenshot_insights_tab overview|nutrition|weight|sleep`, optionally followed by
 * `:7`, `:30` or `:90` for the range in days; 30 without), `weight`,
 * `log-food` (with `--es store_screenshot_query <text>` typed into the search field),
 * `sleep`, `calendar`, `recipes`, `recipe`, `recipe-bowl`, `nutrients`, `settings`, and any other
 * route of the nav graph by name. For the design review also `daylog`, `entry-edit`,
 * `weight-log`, `sleep-log`, `fasting`, `supplements`, `supplement-add`, `supplement-history`,
 * `recipe-suggestions`, `calendar-previous`, `fasting-start` (the start time dialog),
 * `history-from` (a date picker), `food-edit`, `food-export`, `recipe-edit`, `recipe-log`,
 * `recipe-delete`, `recipe-picker`, `recipe-source`, `recipe-cook`, `login` (clears the mode,
 * so the sign-in screen shows; the next launch sets Local mode again) and `update-required`.
 */
object StoreScreenshots {
    const val EXTRA_SCREEN = "store_screenshot"
    const val EXTRA_INSIGHTS_TAB = "store_screenshot_insights_tab"
    const val EXTRA_QUERY = "store_screenshot_query"
    const val TAG = "StoreScreenshots"

    private const val PREFS = "store_screenshots"
    private const val KEY_SEEDED = "seeded"
    private const val KEY_SALMON = "salmon_food_id"
    private const val KEY_OATS = "oats_recipe_id"
    private const val KEY_BOWL = "bowl_recipe_id"

    /** The day the demo diary was written for: the dashboard's "today" in every capture of the run. */
    private const val KEY_DEMO_DAY = "demo_day"

    private val insightsTabs = listOf("overview", "nutrition", "weight", "sleep")

    private val _addFoodMeal = MutableStateFlow<String?>(null)

    /** The meal the dashboard should open its add-food sheet for, once. */
    val addFoodMeal: StateFlow<String?> = _addFoodMeal.asStateFlow()

    fun consumeAddFoodMeal() {
        _addFoodMeal.value = null
    }

    private val _searchQuery = MutableStateFlow<String?>(null)

    /** What the add-food sheet should have typed into its search field, once. */
    val searchQuery: StateFlow<String?> = _searchQuery.asStateFlow()

    fun consumeSearchQuery() {
        _searchQuery.value = null
    }

    // Design review of the diary and body tracking screens (Ledger G2): the sheet the screen
    // on display opens once it is ready, and the routes these review screens need.
    private val _reviewSheet = MutableStateFlow<String?>(null)

    /** The sheet the screen on display should open for a review capture, once. */
    val reviewSheet: StateFlow<String?> = _reviewSheet.asStateFlow()

    fun consumeReviewSheet() {
        _reviewSheet.value = null
    }

    /**
     * Opens a diary review [screen] ([diaryReviewScreens]): its route, and the sheet it shows
     * there. The day log opens on [demoDay], the day the dashboard captures show.
     */
    private fun openDiaryReview(
        screen: String,
        demoDay: String,
    ) {
        val today = demoDay
        val route =
            when (screen) {
                "weight-log" -> "weight"
                "sleep-log" -> "sleep"
                "supplement-add" -> "supplements"
                "calendar-previous" -> "calendar"
                "fasting-start" -> "fasting"
                "history-from" -> "supplement-history"
                else -> "daylog/$today"
            }
        _reviewSheet.value = screen.takeIf { it != "daylog" }
        PendingNavigation.request(route)
    }

    private val diaryReviewScreens =
        setOf("daylog", "entry-edit", "weight-log", "sleep-log", "supplement-add", "calendar-previous", "fasting-start", "history-from")

    // Design review shots of the foods and recipes group: a sheet opened over its screen.
    const val SHEET_EDIT = "edit"
    const val SHEET_LOG = "log"
    const val SHEET_DELETE = "delete"

    /** The recipe's edit sheet with its ingredient picker open over it. */
    const val SHEET_PICKER = "picker"

    /** The recipe's edit sheet with "Add from recipe" open over it. */
    const val SHEET_SOURCE = "source"

    private val _exportFoods = MutableStateFlow(false)

    /** Whether the Foods screen should open its share-foods sheet, once. */
    val exportFoods: StateFlow<Boolean> = _exportFoods.asStateFlow()

    fun consumeExportFoods() {
        _exportFoods.value = false
    }

    private val _editFoodId = MutableStateFlow<String?>(null)

    /** The food the Foods screen should open its edit form for, once. */
    val editFoodId: StateFlow<String?> = _editFoodId.asStateFlow()

    fun consumeEditFoodId() {
        _editFoodId.value = null
    }

    private val _recipeSheet = MutableStateFlow<String?>(null)

    /** The sheet ([SHEET_EDIT] or [SHEET_LOG]) the recipe detail should open, once. */
    val recipeSheet: StateFlow<String?> = _recipeSheet.asStateFlow()

    fun consumeRecipeSheet() {
        _recipeSheet.value = null
    }

    /** Routes for the foods and recipes review shots; null when [screen] is not one of them. */
    private fun foodsReviewRoute(
        screen: String,
        salmonId: String?,
        oatsId: String?,
    ): String? =
        when (screen) {
            "food-edit" -> "foods".also { _editFoodId.value = salmonId }
            "food-export" -> "foods".also { _exportFoods.value = true }
            "recipe-edit" -> "recipe/$oatsId".also { _recipeSheet.value = SHEET_EDIT }
            "recipe-log" -> "recipe/$oatsId".also { _recipeSheet.value = SHEET_LOG }
            "recipe-delete" -> "recipe/$oatsId".also { _recipeSheet.value = SHEET_DELETE }
            "recipe-picker" -> "recipe/$oatsId".also { _recipeSheet.value = SHEET_PICKER }
            "recipe-source" -> "recipe/$oatsId".also { _recipeSheet.value = SHEET_SOURCE }
            "recipe-cook" -> "recipe/$oatsId/cook"
            else -> null
        }

    @Volatile
    private var insightsTab: Int? = null

    /** The Insights tab to open on, claimed once by the Insights view model. */
    fun takeInsightsTab(): Int? = insightsTab.also { insightsTab = null }

    @Volatile
    private var insightsRangeDays: Int? = null

    /** The Insights range in days to open on, claimed once with the tab. */
    fun takeInsightsRangeDays(): Int? = insightsRangeDays.also { insightsRangeDays = null }

    fun isRequested(intent: Intent): Boolean = BuildConfig.DEBUG && intent.hasExtra(EXTRA_SCREEN)

    /**
     * Synchronous, before the UI is composed: Local mode (no login screen), no tips or
     * hints, and a bottom bar of Foods, Insights and Weight like the iOS captures.
     */
    fun prepare(context: Context) {
        if (!BuildConfig.DEBUG) return
        val koin = KoinJavaComponent.getKoin()
        koin.get<AppModeManager>().setMode(AppMode.LOCAL)
        val tipStore = koin.get<TipStore>()
        listOf(
            TipIds.DASHBOARD_LAYOUT,
            TipIds.SCANNING,
            TipIds.FAVORITES,
            TipIds.WIDGETS,
            TipIds.HEALTH_CONNECT_WEIGHT,
            TipIds.HEALTH_CONNECT_SLEEP,
        ).forEach(tipStore::dismiss)
        NavTabPrefs(context).setTabs(listOf("foods", "insights", "weight"))
        // The demo diary runs a fast; its Live Update chip would show in the status bar.
        FastingNotifier.suppressed = true
        FastingNotifier.clear(context)
    }

    /**
     * Seeds on the first launch, then opens the requested screen. Logs `ready` when done; the
     * returned job completes then too (the JVM screenshot tests wait on it).
     */
    fun start(
        context: Context,
        intent: Intent,
    ): Job? {
        if (!BuildConfig.DEBUG) return null
        val screen = intent.getStringExtra(EXTRA_SCREEN).orEmpty()
        val insightsTabName = intent.getStringExtra(EXTRA_INSIGHTS_TAB)
        val query = intent.getStringExtra(EXTRA_QUERY)
        val german =
            context.resources.configuration.locales[0]
                .language == "de"
        val koin = KoinJavaComponent.getKoin()
        val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        return koin.get<CoroutineScope>().launch {
            try {
                if (!prefs.getBoolean(KEY_SEEDED, false)) {
                    val ids = StoreScreenshotSeed.seed(koin, german)
                    prefs
                        .edit()
                        .putString(KEY_SALMON, ids.salmonFoodId)
                        .putString(KEY_OATS, ids.oatsRecipeId)
                        .putString(KEY_BOWL, ids.bowlRecipeId)
                        .putString(KEY_DEMO_DAY, Clock.System.todayIn(TimeZone.currentSystemDefault()).toString())
                        .putBoolean(KEY_SEEDED, true)
                        .commit()
                    Log.i(TAG, "seeded")
                }
                insightsTab = insightsTabName?.substringBefore(':')?.let { insightsTabs.indexOf(it) }?.takeIf { it >= 0 }
                insightsRangeDays = insightsTabName?.substringAfter(':', "")?.toIntOrNull()
                if (screen in StoreScreenshotDiarySeed.SCREENS) StoreScreenshotDiarySeed.seedOnce(context, koin, german)
                when (screen) {
                    in diaryReviewScreens ->
                        openDiaryReview(
                            screen,
                            prefs.getString(KEY_DEMO_DAY, null) ?: Clock.System.todayIn(TimeZone.currentSystemDefault()).toString(),
                        )
                    "log-food" -> {
                        _searchQuery.value = query
                        _addFoodMeal.value = "Dinner"
                    }
                    "nutrients" -> PendingNavigation.request("food/${prefs.getString(KEY_SALMON, null)}")
                    "recipe" -> PendingNavigation.request("recipe/${prefs.getString(KEY_OATS, null)}")
                    "recipe-bowl" -> PendingNavigation.request("recipe/${prefs.getString(KEY_BOWL, null)}")
                    "login" -> koin.get<AppModeManager>().clear()
                    "update-required" -> koin.get<UpdateGate>().flag("99.0.0")
                    "", "home" -> Unit
                    else ->
                        PendingNavigation.request(
                            foodsReviewRoute(screen, prefs.getString(KEY_SALMON, null), prefs.getString(KEY_OATS, null))
                                ?: screen,
                        )
                }
                Log.i(TAG, "ready $screen")
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                Log.e(TAG, "failed $screen", e)
                koin.get<ErrorReporter>().captureException(e)
            }
        }
    }
}
