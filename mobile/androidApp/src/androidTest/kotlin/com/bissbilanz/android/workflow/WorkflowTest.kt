package com.bissbilanz.android.workflow

import android.content.Context
import android.net.ConnectivityManager
import android.os.ParcelFileDescriptor
import androidx.annotation.StringRes
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasAnyDescendant
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isDialog
import androidx.compose.ui.test.isPopup
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextReplacement
import androidx.test.core.app.ActivityScenario
import androidx.test.platform.app.InstrumentationRegistry
import com.bissbilanz.android.MainActivity
import com.bissbilanz.android.R
import com.bissbilanz.android.TIMEOUT_MILLIS
import com.bissbilanz.android.awaitCondition
import com.bissbilanz.android.dayTitle
import com.bissbilanz.android.navigation.NavTabs
import com.bissbilanz.android.navigation.ledgerTabTestTag
import com.bissbilanz.android.tips.TipIds
import com.bissbilanz.android.tips.TipStore
import com.bissbilanz.android.ui.screens.DashboardTestTags
import com.bissbilanz.android.util.formatLocalizedNumber
import com.bissbilanz.android.waitForNode
import com.bissbilanz.auth.AuthManager
import com.bissbilanz.auth.AuthState
import com.bissbilanz.mode.AppMode
import com.bissbilanz.mode.AppModeManager
import com.bissbilanz.sync.ConnectivityProvider
import com.bissbilanz.sync.SyncQueue
import com.bissbilanz.util.formatAsInt
import kotlinx.coroutines.runBlocking
import kotlinx.datetime.TimeZone
import kotlinx.datetime.todayIn
import org.json.JSONObject
import org.junit.Before
import org.junit.Rule
import org.junit.rules.TestRule
import org.junit.runners.model.Statement
import org.koin.core.Koin
import org.koin.java.KoinJavaComponent
import java.util.UUID
import kotlin.math.abs
import kotlin.time.Clock

/**
 * A whole user workflow against the e2e server: each test signs the app in with the test
 * token, starts online in Synced mode, names what it creates uniquely and deletes it again
 * afterwards, so no test depends on another's data or on the order they run in. The day's
 * totals are checked against what the server holds for today, so the seeded entries (and
 * anything a crashed run left behind) only move the baseline.
 */
abstract class WorkflowTest {
    /** Outermost, so the cleanup runs after everything else and never hides the test's own failure. */
    @get:Rule(order = 0)
    val cleanupRule =
        TestRule { base, _ ->
            object : Statement() {
                override fun evaluate() {
                    val failure = runCatching { base.evaluate() }.exceptionOrNull()
                    val cleanupFailure = runCatching { tearDown() }.exceptionOrNull()
                    if (failure != null) {
                        cleanupFailure?.let(failure::addSuppressed)
                        throw failure
                    }
                    cleanupFailure?.let { throw it }
                }
            }
        }

    @get:Rule(order = 1)
    val compose = createEmptyComposeRule()

    private var scenario: ActivityScenario<MainActivity>? = null
    private val cleanups = mutableListOf<() -> Unit>()

    protected val koin: Koin get() = KoinJavaComponent.getKoin()

    /** Read once, so a run that crosses midnight keeps comparing against the day it started on. */
    protected val today: String = Clock.System.todayIn(TimeZone.currentSystemDefault()).toString()

    @Before
    fun signInOnline() {
        setNetwork(enabled = true)
        koin.get<AuthManager>().injectTestToken(TestServer.token)
        koin.get<AppModeManager>().setMode(AppMode.SYNCED)
        val tips = koin.get<TipStore>()
        listOf(TipIds.DASHBOARD_LAYOUT, TipIds.SCANNING, TipIds.FAVORITES, TipIds.WIDGETS).forEach(tips::dismiss)
    }

    private fun tearDown() {
        scenario?.close()
        setNetwork(enabled = true)
        if (koin.get<AuthManager>().authState.value !is AuthState.Authenticated) {
            koin.get<AuthManager>().injectTestToken(TestServer.token)
        }
        if (koin.get<AppModeManager>().mode.value != AppMode.SYNCED) koin.get<AppModeManager>().setMode(AppMode.SYNCED)
        // An upload still in the queue could land after the cleanup and leave data behind.
        val queue = koin.get<SyncQueue>()
        val drained = { awaitServer("the sync queue to drain") { runBlocking { queue.pendingCount() } == 0L } }
        val failures = (listOf(drained) + cleanups.reversed()).mapNotNull { runCatching(it).exceptionOrNull() }
        failures.firstOrNull()?.let { first ->
            throw AssertionError("Cleanup failed (${failures.size} step(s))", first).apply { failures.drop(1).forEach(::addSuppressed) }
        }
    }

    /** Runs after the test, newest first, whether it passed or not. */
    protected fun cleanUp(step: () -> Unit) {
        cleanups += step
    }

    protected fun launchApp() {
        scenario = ActivityScenario.launch(MainActivity::class.java)
    }

    protected fun relaunchApp() {
        scenario?.close()
        scenario = ActivityScenario.launch(MainActivity::class.java)
    }

    protected fun str(
        @StringRes id: Int,
        vararg args: Any,
    ): String = InstrumentationRegistry.getInstrumentation().targetContext.getString(id, *args)

    protected fun unique(prefix: String) = "$prefix ${UUID.randomUUID().toString().take(8)}"

    /** Creates [food] on the server and deletes it (and whatever logged it today) after the test. */
    protected fun seedFood(food: TestFood): String {
        val id = TestServer.createFood(food)
        cleanUp { TestServer.deleteFood(id) }
        deleteEntriesAfterwards(food.name)
        return id
    }

    /** Deletes today's entries named [name] after the test. */
    protected fun deleteEntriesAfterwards(name: String) {
        val date = today
        cleanUp {
            TestServer.entries(date).filter { it.optString("foodName") == name }.forEach { TestServer.deleteEntry(it.getString("id")) }
        }
    }

    /** Deletes the foods named [name] after the test. */
    protected fun deleteFoodsAfterwards(name: String) {
        cleanUp { TestServer.foodsNamed(name).forEach { TestServer.deleteFood(it.getString("id")) } }
    }

    // Foods

    /** Creates [food] through the Foods tab's create menu and waits for the form to close. */
    protected fun createFoodInApp(food: TestFood) {
        openFoods()
        click(hasContentDescription(str(R.string.food_search_create)) and hasClickAction())
        click(hasText(str(R.string.food_search_create_food)) and hasClickAction() and hasAnyAncestor(isPopup()))
        compose.waitForNode(hasText(str(R.string.food_create_title)))
        fillFoodForm(food)
        clickText(R.string.action_save)
        awaitGone(hasText(str(R.string.food_create_title)))
    }

    /** Fills the open food form with [food]'s name, serving and macros. */
    protected fun fillFoodForm(food: TestFood) {
        typeIntoField(R.string.food_form_name, food.name)
        typeIntoField(R.string.food_form_serving_size, number(food.servingSize))
        typeIntoField(R.string.food_form_calories_required, number(food.calories))
        typeIntoField(R.string.food_form_protein_required, number(food.protein))
        typeIntoField(R.string.food_form_carbs_required, number(food.carbs))
        typeIntoField(R.string.food_form_fat_required, number(food.fat))
        typeIntoField(R.string.food_form_fiber_optional, number(food.fiber))
    }

    // Navigation

    protected fun awaitToday() {
        compose.waitForNode(dayTitle(str(R.string.weight_widget_today)))
    }

    protected fun openTab(key: String) {
        compose.waitForNode(hasTestTag(ledgerTabTestTag(key))).performClick()
    }

    protected fun openToday() {
        openTab(NavTabs.HOME)
        awaitToday()
    }

    protected fun openFoods() {
        openTab(FOODS)
        compose.waitForNode(hasSetTextAction() and hasText(str(R.string.food_search_placeholder)))
    }

    protected fun openFromMore(
        @StringRes label: Int,
    ) {
        openTab(NavTabs.SETTINGS)
        click(hasText(str(label)) and hasClickAction(), scroll = true)
    }

    protected fun back() {
        click(hasContentDescription(str(R.string.action_back)) and hasClickAction())
    }

    // Interaction

    protected fun click(
        matcher: SemanticsMatcher,
        scroll: Boolean = false,
    ): SemanticsNodeInteraction {
        val node = compose.waitForNode(matcher)
        if (scroll) node.performScrollTo()
        return node.performClick()
    }

    protected fun awaitGone(matcher: SemanticsMatcher) {
        compose.awaitCondition("no node (${matcher.description})") { compose.onAllNodes(matcher).fetchSemanticsNodes().isEmpty() }
    }

    /** Waits for at least one node matching [matcher], for text a screen may show more than once. */
    protected fun awaitShown(
        matcher: SemanticsMatcher,
        timeoutMillis: Long = TIMEOUT_MILLIS,
    ) {
        compose.awaitCondition("a node (${matcher.description})", timeoutMillis) {
            compose.onAllNodes(matcher).fetchSemanticsNodes().isNotEmpty()
        }
    }

    protected fun clickText(
        @StringRes label: Int,
        vararg args: Any,
    ) = click(hasText(str(label, *args)) and hasClickAction())

    /** Replaces the text of the field [field] names: its own label or placeholder, or the row label beside it. */
    protected fun typeInto(
        field: SemanticsMatcher,
        text: String,
    ) {
        compose.waitForNode(hasSetTextAction() and (field or hasAnyAncestor(field))).performTextReplacement(text)
    }

    protected fun typeIntoField(
        @StringRes label: Int,
        text: String,
    ) = typeInto(hasText(str(label)), text)

    // Log food

    protected fun openLogFood() {
        click(hasContentDescription(str(R.string.ledger_log_food)) and hasClickAction())
        compose.waitForNode(hasSetTextAction() and hasText(str(R.string.food_search_placeholder)))
    }

    /** Switches the open Log food sheet to [meal], one of the four default meal types. */
    protected fun chooseMeal(meal: String) {
        click(hasOnClickLabel(str(R.string.log_food_pick_meal)))
        click(hasText(mealName(meal)) and hasClickAction() and hasAnyAncestor(isPopup()))
        compose.waitForNode(hasOnClickLabel(str(R.string.log_food_pick_meal)) and hasText(mealName(meal)))
    }

    /**
     * Searches the open Log food sheet for [name], opens its row and logs [servings] with the
     * stepper; [amount] is what the add button names, "Add 200 g" for a food of 100 g servings.
     */
    protected fun logFromSearch(
        name: String,
        servings: Double,
        amount: String = amountLabel(100.0 * servings),
        placeholder: Int = R.string.food_search_placeholder,
    ) {
        typeInto(hasText(str(placeholder)), name)
        // Only rows beside the search field: Today can show the same name behind the sheet.
        click(pickRow(name) and hasAnyAncestor(hasAnyDescendant(hasSetTextAction() and hasText(name))))
        stepTo(servings)
        click(hasText(str(R.string.log_food_add_amount, amount)) and hasClickAction())
    }

    /** Logs [servings] of the recipe [name] from the Recipes tab of the open Log food sheet. */
    protected fun logRecipeFromSearch(
        name: String,
        servings: Double,
    ) {
        click(hasText(str(R.string.recipe_list_title)) and hasClickAction())
        logFromSearch(name, servings, "${formatLocalizedNumber(servings, 2)} ×", R.string.recipe_list_search_placeholder)
    }

    protected fun closeLogFood() {
        close()
        compose.awaitCondition("Log food to close") {
            compose.onAllNodes(hasOnClickLabel(str(R.string.log_food_pick_meal))).fetchSemanticsNodes().isEmpty()
        }
    }

    /** Taps the one "Close" on screen: a sheet's or a detail screen's. */
    protected fun close() {
        click(hasText(str(R.string.action_close)) and hasClickAction())
    }

    /** Taps [label] in the alert dialog on screen, which may repeat the label of the button that opened it. */
    protected fun confirm(
        @StringRes label: Int,
    ) {
        click(hasText(str(label)) and hasClickAction() and hasAnyAncestor(isDialog()))
    }

    /** Steps the one serving stepper on screen from 1 to [servings] in its 0.5 steps. */
    protected fun stepTo(servings: Double) {
        val steps = ((servings - 1.0) / 0.5).toInt()
        val button = if (steps >= 0) R.string.log_food_more else R.string.log_food_less
        repeat(abs(steps)) {
            click(hasContentDescription(str(button)) and hasClickAction())
        }
    }

    protected fun amountLabel(grams: Double) = "${formatLocalizedNumber(grams, 1)} g"

    /** [value] as typed into a number field in the app's language. */
    protected fun number(value: Double) = formatLocalizedNumber(value, 2)

    protected fun mealName(meal: String): String =
        when (meal) {
            "Breakfast" -> str(R.string.meal_type_breakfast)
            "Lunch" -> str(R.string.meal_type_lunch)
            "Dinner" -> str(R.string.meal_type_dinner)
            else -> str(R.string.meal_type_snack)
        }

    // Today

    /** The entry row of [servings] of [name] under [meal] on Today, showing [calories]. */
    protected fun entryRow(
        meal: String,
        name: String,
        servings: Double,
        calories: Double,
    ): SemanticsMatcher =
        hasText(entryLabel(name, servings)) and
            hasText(calories.formatAsInt()) and
            hasAnyAncestor(hasTestTag(DashboardTestTags.meal(meal)))

    /** A row's label: the name, and the portion after it unless it is one serving ("Oats 2×"). */
    protected fun entryLabel(
        name: String,
        servings: Double,
    ) = if (servings == 1.0) name else "$name ${formatLocalizedNumber(servings, 2)}×"

    protected fun awaitEntryGone(
        meal: String,
        name: String,
    ) {
        val row = hasText(name, substring = true) and hasAnyAncestor(hasTestTag(DashboardTestTags.meal(meal)))
        compose.awaitCondition("no entry named $name under $meal") { compose.onAllNodes(row).fetchSemanticsNodes().isEmpty() }
    }

    /**
     * Waits for Today's headline and macro columns to show [expected]: each figure is the
     * rounded sum, so it has to lie within half a unit of the exact one.
     */
    protected fun awaitDayTotals(
        expected: Totals,
        goals: Goals,
    ) {
        val eaten = pattern(R.string.dashboard_kcal_eaten, group = "(\\d+)")
        val checks =
            listOf(
                "kcal eaten ${expected.calories}" to Pair(eaten, expected.calories),
                "protein ${expected.protein}" to Pair(macroColumn(goals.protein), expected.protein),
                "carbs ${expected.carbs}" to Pair(macroColumn(goals.carbs), expected.carbs),
                "fat ${expected.fat}" to Pair(macroColumn(goals.fat), expected.fat),
                "fiber ${expected.fiber}" to Pair(macroColumn(goals.fiber), expected.fiber),
            )
        compose.awaitCondition("Today to show ${checks.joinToString { it.first }}") {
            checks.all { (_, check) -> shownNumbers(check.first).any { abs(it - check.second) <= 0.5 + 1e-6 } }
        }
    }

    private fun macroColumn(goal: Double) = Regex("(\\d+)/${Regex.escape(goal.formatAsInt())}")

    private fun shownNumbers(pattern: Regex): List<Double> =
        compose
            .onAllNodes(SemanticsMatcher("any text") { it.config.contains(SemanticsProperties.Text) })
            .fetchSemanticsNodes()
            .flatMap { it.config.getOrNull(SemanticsProperties.Text).orEmpty() }
            .mapNotNull {
                pattern
                    .matchEntire(it.text)
                    ?.groupValues
                    ?.get(1)
                    ?.toDoubleOrNull()
            }

    /** [id] as a pattern, its one placeholder (a text, or a number when [sample] is one) standing for [group]. */
    protected fun pattern(
        @StringRes id: Int,
        sample: Any = PLACEHOLDER,
        group: String = "(.+)",
    ): Regex {
        val (before, after) = str(id, sample).split(sample.toString())
        return Regex(Regex.escape(before) + group + Regex.escape(after))
    }

    // Server

    /** Today's entries on the server named [name]. */
    protected fun serverEntries(name: String) = TestServer.entries(today).filter { it.optString("foodName") == name }

    /** Waits as long as an upload through the sync queue may take for [condition] to hold on the server. */
    protected fun awaitServer(
        description: String,
        condition: () -> Boolean,
    ) = waitFor(description, SYNC_TIMEOUT_MILLIS, condition = condition)

    /** Waits for the server to hold exactly one entry named [name] today that satisfies [check], and returns it. */
    protected fun awaitServerEntry(
        name: String,
        check: (JSONObject) -> Boolean = { true },
    ): JSONObject {
        var found: JSONObject? = null
        awaitServer("one entry named $name on the server") {
            found = serverEntries(name).singleOrNull()?.takeIf(check)
            found != null
        }
        return checkNotNull(found)
    }

    // Network

    /** Switches Wi-Fi and mobile data and waits until the app sees it, and back online until the server answers. */
    protected fun setNetwork(enabled: Boolean) {
        val state = if (enabled) "enable" else "disable"
        shell("svc wifi $state")
        shell("svc data $state")
        val connectivity = koin.get<ConnectivityProvider>()
        val direction = if (enabled) "up" else "down"
        waitFor("the app to see the network go $direction", NETWORK_TIMEOUT_MILLIS, ::systemNetworks) {
            connectivity.isOnline.value == enabled
        }
        if (enabled) waitFor("the server to answer again", NETWORK_TIMEOUT_MILLIS, ::systemNetworks) { TestServer.isReachable() }
    }

    @Suppress("DEPRECATION")
    private fun systemNetworks(): String {
        val manager =
            InstrumentationRegistry.getInstrumentation().targetContext.getSystemService(Context.CONNECTIVITY_SERVICE)
                as ConnectivityManager
        val networks = manager.allNetworks.joinToString { "$it ${manager.getNetworkCapabilities(it)}" }
        return "the system's networks: [$networks], active: ${manager.activeNetwork}"
    }

    private fun shell(command: String) {
        val output = InstrumentationRegistry.getInstrumentation().uiAutomation.executeShellCommand(command)
        ParcelFileDescriptor.AutoCloseInputStream(output).use { it.readBytes() }
    }

    protected fun waitFor(
        description: String,
        timeoutMillis: Long = TIMEOUT_MILLIS,
        details: () -> String = { "" },
        condition: () -> Boolean,
    ) {
        val deadline = System.currentTimeMillis() + timeoutMillis
        while (!condition()) {
            check(System.currentTimeMillis() < deadline) { "Timed out after $timeoutMillis ms waiting for $description. ${details()}" }
            Thread.sleep(POLL_MILLIS)
        }
    }

    private companion object {
        const val NETWORK_TIMEOUT_MILLIS = 30_000L
        const val POLL_MILLIS = 250L
        const val SYNC_TIMEOUT_MILLIS = 45_000L
        const val FOODS = "foods"
        const val PLACEHOLDER = "\u0000"
    }
}

/** A clickable row showing [name] (and perhaps its portion), not the search field the name was typed into. */
fun pickRow(name: String): SemanticsMatcher = hasText(name, substring = true) and hasClickAction() and hasSetTextAction().not()

fun hasOnClickLabel(label: String): SemanticsMatcher =
    SemanticsMatcher("onClickLabel = '$label'") { it.config.getOrNull(SemanticsActions.OnClick)?.label == label }

fun hasTextMatching(pattern: Regex): SemanticsMatcher =
    SemanticsMatcher("text matching $pattern") { node ->
        node.config
            .getOrNull(SemanticsProperties.Text)
            .orEmpty()
            .any { pattern.matches(it.text) }
    }
