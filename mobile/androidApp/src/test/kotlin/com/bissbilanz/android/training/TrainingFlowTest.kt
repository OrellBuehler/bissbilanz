package com.bissbilanz.android.training

import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasScrollToNodeAction
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.isDialog
import androidx.compose.ui.test.isEnabled
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performScrollToNode
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTextReplacement
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.rememberNavController
import com.bissbilanz.android.navigation.bissbilanzDestinations
import com.bissbilanz.android.screenshots.PHONE
import com.bissbilanz.android.screenshots.ScreenshotApp
import com.bissbilanz.android.screenshots.SeededApp
import com.bissbilanz.android.screenshots.settle
import com.bissbilanz.android.ui.theme.BissbilanzTheme
import com.bissbilanz.api.generated.model.TrainingExercise
import com.bissbilanz.api.generated.model.TrainingExerciseDoc
import com.bissbilanz.api.generated.model.TrainingSession
import com.bissbilanz.repository.TrainingRepository
import com.bissbilanz.training.doneSets
import com.bissbilanz.training.durationMinutes
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.koin.core.context.GlobalContext
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull

/** A workout and a run logged by tapping through the real screens, without a server. */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = [31], application = ScreenshotApp::class, qualifiers = PHONE)
class TrainingFlowTest {
    @get:Rule(order = 0)
    val seeded = SeededApp()

    @get:Rule(order = 1)
    val compose = createComposeRule()

    private fun open(route: String = "training") {
        compose.setContent {
            BissbilanzTheme {
                val navController = rememberNavController()
                NavHost(navController, startDestination = route) { bissbilanzDestinations(navController) { emptyList() } }
            }
        }
    }

    private fun tap(text: String) = compose.onNodeWithText(text, useUnmergedTree = true).performClick()

    private fun repository(): TrainingRepository = GlobalContext.get().get()

    private fun store(): WorkoutStore = GlobalContext.get().get()

    private fun sessions(): List<TrainingSession> = runBlocking { repository().sessions().first() }

    /** A change of a past workout is stored after the tap, and shown after that. */
    private fun awaitStored(isStored: (TrainingSession) -> Boolean) =
        compose.waitUntil(timeoutMillis = 10_000) {
            compose.waitForIdle()
            isStored(sessions().single())
        }

    private fun ownExercise(
        id: String,
        name: String,
        archived: Boolean,
    ) = TrainingExercise(
        id = id,
        name = name,
        archived = archived,
        doc =
            TrainingExerciseDoc(
                schemaVersion = 1,
                equipment = "other",
                mode = "reps",
                perSide = false,
                contributions = mapOf("lats" to 1.0),
                alsoInvolved = emptyList(),
                weightStepKg = null,
            ),
    )

    @Test
    fun aWorkoutFromTheFirstTapToTheHistory() {
        open()
        compose.settle("No workouts yet")
        tap("Start workout")
        compose.settle("No exercise yet")
        tap("Add exercise")
        compose.settle("Search exercises")
        compose.onNode(hasSetTextAction()).performTextInput("barbell back")
        compose.settle("Barbell back squat")
        tap("Barbell back squat")
        compose.settle("Set 1 of 3")

        // The first time there is no weight to start from, so Done asks for it.
        tap("Done")
        compose.settle("Enter a weight first")
        compose.onNode(hasSetTextAction() and hasContentDescription("Weight, kg")).performTextInput("80")
        compose.onNodeWithContentDescription("Reps +").performClick()
        tap("Done")
        compose.settle("Set 2 of 3", "Skip rest")

        compose.onNodeWithContentDescription("More").performClick()
        compose.settle("Finish workout")
        tap("Finish workout")
        compose.settle("2 sets are still open and will not count.")
        tap("Finish workout")
        compose.settle("Do it again")

        val session = sessions().single()
        assertNotNull(session.endedAt)
        val set = session.doneSets.single()
        assertEquals(80.0, set.actual?.kg)
        assertEquals(9, set.actual?.reps)
    }

    @Test
    fun aRunOfToday() {
        open()
        compose.settle("No workouts yet")
        tap("Log cardio")
        compose.settle("Running")
        compose.onNode(hasText("Log")).performClick()
        compose.settle("Enter the minutes.")
        compose.onAllNodes(hasSetTextAction())[0].performTextReplacement("30")
        tap("Moderate")
        tap("Log")
        compose.settle("30 min")

        val run = sessions().single()
        assertEquals("running", run.doc.activity)
        assertEquals(30, run.durationMinutes)
        assertEquals(5.0, run.doc.workoutEffort)
        assertEquals(30.0, run.doc.cardio?.moderateMin)
        // Nobody has logged a body weight, so there is nothing to work the calories out from.
        assertNull(run.netKcal)
        compose.onNodeWithText("Running Today").assertIsDisplayed()
    }

    @Test
    fun aWorkoutOfThePastWithAnExerciseAddedAndRemoved() {
        open()
        compose.settle("No workouts yet")
        tap("Enter a past workout")
        compose.settle("Continue")
        tap("Continue")
        compose.settle("Summary", "Add exercise")

        tap("Add exercise")
        compose.settle("Search exercises")
        compose.onNode(hasSetTextAction()).performTextInput("barbell back")
        compose.settle("Barbell back squat")
        tap("Barbell back squat")
        compose.settle("Remove exercise", "Done")
        // The weight is missing, so nothing counts yet.
        compose.onNodeWithText("Done").performScrollTo().assertIsNotEnabled()
        compose.onAllNodes(hasSetTextAction())[0].performTextInput("80")
        awaitStored { compose.onAllNodes(hasText("Done") and isEnabled()).fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithText("Done").performScrollTo().performClick()
        awaitStored { it.doneSets.isNotEmpty() }

        val workout = sessions().single()
        assertEquals(60, workout.durationMinutes)
        val set = workout.doneSets.single()
        assertEquals(80.0, set.actual?.kg)

        compose.onNodeWithText("Remove exercise").performScrollTo().performClick()
        compose.settle("Remove Barbell back squat?")
        compose.onNode(hasText("Remove exercise") and hasAnyAncestor(isDialog())).performClick()
        awaitStored { it.doc.items.isEmpty() }
        compose.settle("Summary", "Add exercise")
    }

    @Test
    fun theWeightStepOfAnExerciseIsKeptForTheNextTime() {
        open()
        compose.settle("No workouts yet")
        tap("Start workout")
        compose.settle("No exercise yet")
        tap("Add exercise")
        compose.settle("Search exercises")
        compose.onNode(hasSetTextAction()).performTextInput("barbell back")
        compose.settle("Barbell back squat")
        tap("Barbell back squat")
        compose.settle("Set 1 of 3")
        tap("Barbell back squat")
        compose.settle("Weight step")
        compose.onNodeWithText("Weight step").performClick()
        compose.settle("1.25 kg")
        tap("1.25 kg")
        compose.settle("Weight step")

        val running = assertNotNull(store().workout.value)
        assertEquals(
            1.25,
            running.doc.items
                .single()
                .weightStepKg,
        )
    }

    @Test
    fun theLastSetIsTakenBackFromTheSummary() {
        open()
        compose.settle("No workouts yet")
        tap("Start workout")
        compose.settle("No exercise yet")
        tap("Add exercise")
        compose.settle("Search exercises")
        compose.onNode(hasSetTextAction()).performTextInput("push-up")
        compose.settle("Push-up")
        tap("Push-up")
        compose.settle("Set 1 of 3")
        for (set in 1..3) {
            compose.settle("Set $set of 3")
            tap("Done")
        }
        compose.settle("All sets done")

        tap("Push-up")
        compose.settle("Set 3")
        tap("Set 3")
        compose.settle("Not done")
        compose.onNodeWithText("Not done").performScrollTo().performClick()
        compose.settle("Set 3 of 3", "Done")
    }

    @Test
    fun aNumberBeingTypedStaysWithItsSet() {
        open()
        compose.settle("No workouts yet")
        tap("Start workout")
        compose.settle("No exercise yet")
        tap("Add exercise")
        compose.settle("Search exercises")
        compose.onNode(hasSetTextAction()).performTextInput("push-up")
        compose.settle("Push-up")
        tap("Push-up")
        compose.settle("Set 1 of 3")
        val reps = hasSetTextAction() and hasContentDescription("Reps")
        val usual =
            compose
                .onNode(reps)
                .fetchSemanticsNode()
                .config[SemanticsProperties.EditableText]
                .text
        compose.onNode(reps).performTextReplacement("33")

        tap("Set 1")
        compose.settle("Skip set")
        compose.onNodeWithText("Skip set").performScrollTo().performClick()
        compose.settle("Set 2 of 3")

        compose.onNode(reps).assertTextEquals(usual)
    }

    @Test
    fun aCarryAsksForItsWeight() {
        open()
        compose.settle("No workouts yet")
        tap("Start workout")
        compose.settle("No exercise yet")
        tap("Add exercise")
        compose.settle("Search exercises")
        compose.onNode(hasSetTextAction()).performTextInput("farmer's carry")
        compose.settle("Dumbbell")
        compose.onNode(hasText("Farmer's carry") and !hasSetTextAction(), useUnmergedTree = true).performClick()
        compose.settle("Set 1 of 3")

        compose.onNode(hasSetTextAction() and hasContentDescription("Weight, kg")).performTextInput("24")
        compose.runOnIdle {
            val running = store().workout.value
            assertEquals(
                24.0,
                running
                    ?.doc
                    ?.items
                    ?.single()
                    ?.sets
                    ?.first()
                    ?.actual
                    ?.kg,
            )
        }
    }

    @Test
    fun theScreenClosesWhenTheWorkoutIsGone() {
        open()
        compose.settle("No workouts yet")
        tap("Start workout")
        compose.settle("No exercise yet")

        runBlocking { store().discard() }

        compose.settle("No workouts yet")
    }

    @Test
    fun theListShowsTheExercisesTakenOffIt() {
        runBlocking {
            repository().saveExercise(ownExercise("00000000-0000-4000-8000-000000000001", "Ring row", archived = false))
            repository().saveExercise(ownExercise("00000000-0000-4000-8000-000000000002", "Rope climb", archived = true))
        }
        open("training/exercises")
        compose.settle("Ring row")
        compose.onNode(hasScrollToNodeAction()).performScrollToNode(hasText("Rope climb"))
        compose.onNodeWithText("Rope climb").assertIsDisplayed()
    }
}
