package com.bissbilanz.android.screenshots

import android.content.Context
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.rememberNavController
import androidx.test.core.app.ApplicationProvider
import com.bissbilanz.android.navigation.AppNavigation
import com.bissbilanz.android.navigation.NavTabPrefs
import com.bissbilanz.android.navigation.NavTabs
import com.bissbilanz.android.navigation.bissbilanzDestinations
import com.bissbilanz.android.ui.theme.BissbilanzTheme
import com.bissbilanz.api.generated.model.PreferencesUpdate
import com.bissbilanz.auth.AuthManager
import com.bissbilanz.repository.PreferencesRepository
import com.bissbilanz.repository.TrainingRepository
import com.bissbilanz.training.toSession
import io.mockk.coEvery
import io.mockk.spyk
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.koin.core.context.GlobalContext
import org.koin.dsl.module
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import org.robolectric.shadows.ShadowAlarmManager
import kotlin.test.assertEquals

/** The training screens on the week of [TrainingSeed]. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [31], application = ScreenshotApp::class, qualifiers = PHONE)
class TrainingScreenshotTest {
    @get:Rule(order = 0)
    val seeded = SeededApp()

    @get:Rule(order = 1)
    val compose = createComposeRule()

    private val koin get() = GlobalContext.get()

    /** [onToday] puts the card with the workouts of the day first on Today; with [ranToday] one is logged already. */
    private fun seed(
        running: Boolean,
        onToday: Boolean,
        ranToday: Boolean,
    ) {
        TrainingSeed.week(running = running) { catalog ->
            if (onToday) {
                koin.get<PreferencesRepository>().updatePreferences(
                    PreferencesUpdate(
                        showTrainingWidget = true,
                        widgetOrder = listOf(PreferencesUpdate.WidgetOrder.training, PreferencesUpdate.WidgetOrder.daylog),
                    ),
                )
                if (ranToday) {
                    koin.get<TrainingRepository>().saveSession(TrainingSeed.run("today", "2026-11-30T06:10:00.000Z").toSession(catalog))
                }
            }
        }
        NavTabPrefs(ApplicationProvider.getApplicationContext<Context>()).run {
            setTraining(true)
            addTraining(replaced = "weight")
        }
    }

    private fun shot(
        name: String,
        route: String,
        vararg expect: String,
        running: Boolean = true,
        whole: Boolean = false,
        alarms: Boolean = true,
        onToday: Boolean = false,
        ranToday: Boolean = true,
        act: () -> Unit = {},
    ) {
        seeded.open("home")
        // Without it the workout asks for exact alarms while the rest runs.
        ShadowAlarmManager.setCanScheduleExactAlarms(alarms)
        seed(running, onToday, ranToday)
        compose.setContent {
            BissbilanzTheme {
                if (route == NavTabs.TRAINING) {
                    AppNavigation()
                } else {
                    val navController = rememberNavController()
                    NavHost(navController, startDestination = route) { bissbilanzDestinations(navController) { emptyList() } }
                }
            }
        }
        // Opening the demo diary asks for Today, whatever tab the app would start on.
        if (route == NavTabs.TRAINING) {
            compose.settle("Training")
            tap("Training")
        }
        compose.settle(*expect)
        act()
        compose.settle()
        if (whole) compose.assertWhole()
        captureScreen(name)
    }

    private fun tap(text: String) = compose.onNodeWithText(text, useUnmergedTree = true).performClick()

    @Test
    fun overview() = shot("training_light", "training", "Workout running", "Legs")

    @Test
    @Config(qualifiers = "+de-night")
    fun overviewGerman() = shot("training_de_dark", "training", "Legs", "Laufen")

    @Test
    fun startSheet() = shot("training_start_light", "training", "Legs", running = false) { tap("Start workout") }

    @Test
    @Config(qualifiers = TALL)
    fun workout() = shot("training_workout_full_light", "training/workout", "Last time", "Skip rest", whole = true)

    @Test
    @Config(qualifiers = "+night")
    fun workoutDark() = shot("training_workout_dark", "training/workout", "Last time", "Skip rest")

    @Test
    @Config(qualifiers = "+de")
    fun workoutGerman() = shot("training_workout_de_light", "training/workout", "Letztes Mal")

    @Test
    @Config(qualifiers = "+de")
    fun workoutAsksForAlarmsGerman() = shot("training_alerts_de_light", "training/workout", "Letztes Mal", "Erlauben", alarms = false)

    @Test
    fun exerciseSheet() =
        shot("training_workout_exercise_light", "training/workout", "Last time") {
            compose.onAllNodesWithText("Bench press", useUnmergedTree = true).onFirst().performClick()
            compose.settle("Weight step", "Rest between sets")
        }

    @Test
    fun workoutSummary() =
        shot("training_summary_light", "training/workout", "Last time") {
            compose.onNodeWithContentDescription("More").performClick()
            compose.settle("Finish workout")
            tap("Finish workout")
        }

    @Test
    fun allExercises() =
        shot("training_all_exercises_light", "training/workout", "Last time") {
            compose.onNodeWithContentDescription("More").performClick()
            compose.settle("All exercises")
            tap("All exercises")
        }

    @Test
    @Config(qualifiers = "+de")
    fun pastWorkoutGerman() = shot("training_past_de_light", "training", "Legs") { tap("Workout nachtragen") }

    @Test
    fun cardioSheet() = shot("training_cardio_light", "training", "Legs") { tap("Log cardio") }

    @Test
    @Config(qualifiers = "+de")
    fun cardioSheetGerman() = shot("training_cardio_de_light", "training", "Legs") { tap("Ausdauer erfassen") }

    @Test
    @Config(qualifiers = TALL)
    fun session() =
        shot(
            "training_session_full_light",
            "training/session/2026-11-28T09:00:00Z",
            "Summary",
            "Do it again",
            running = false,
            whole = true,
        ) {
            compose.onAllNodesWithText("Set 1", useUnmergedTree = true).onFirst().performClick()
        }

    @Test
    fun today() = shot("training_today_light", "dashboard", "Workout running", "Running", onToday = true)

    @Test
    @Config(qualifiers = "+de-night")
    fun todayEmptyGerman() =
        shot("training_today_empty_de_dark", "dashboard", "Kein Workout erfasst", running = false, onToday = true, ranToday = false)

    /** Switching Training on changes no tab: it stays under More until the user gives it a place. */
    @Test
    fun tabQuestion() {
        seeded.open("home")
        // Settings in Local mode asks the server which sign-in buttons to show.
        val auth = spyk(koin.get<AuthManager>()) { coEvery { fetchLoginProviders() } returns null }
        koin.loadModules(listOf(module { single<AuthManager> { auth } }))
        val tabs = NavTabPrefs(ApplicationProvider.getApplicationContext<Context>())
        val before = tabs.tabs()
        compose.setContent {
            BissbilanzTheme {
                val navController = rememberNavController()
                NavHost(navController, startDestination = NavTabs.SETTINGS) { bissbilanzDestinations(navController) { emptyList() } }
            }
        }
        compose.settle("Log workouts and cardio")
        compose.onNodeWithText("Log workouts and cardio", useUnmergedTree = true).performScrollTo()
        tap("Log workouts and cardio")
        compose.settle("Where should Training be?", "Only under More")
        assertEquals(before, tabs.tabs())
        captureScreen("training_tab_light")

        tap("Only under More")
        compose.settle("Training on Today")
        assertEquals(before, tabs.tabs())

        compose.onNodeWithText("Training on Today", useUnmergedTree = true).performScrollTo()
        tap("Training on Today")
        compose.settle()
        val preferences = runBlocking { koin.get<PreferencesRepository>().preferences().first() }
        assertEquals(true, preferences?.trainingEnabled)
        assertEquals(true, preferences?.showTrainingWidget)
        compose.onNodeWithText("Show effort as", useUnmergedTree = true).performScrollTo()
        compose.settle()
        captureScreen("training_settings_light")
    }

    @Test
    fun todayLayout() = shot("training_today_layout_light", "dashboard-layout", "Training", onToday = true)

    @Test
    fun picker() = shot("training_exercises_light", "training/exercises", "Recently used")

    @Test
    fun exercise() = shot("training_exercise_light", "training/exercise/barbell-bench-press", "How to do it", "Your last workouts")
}
