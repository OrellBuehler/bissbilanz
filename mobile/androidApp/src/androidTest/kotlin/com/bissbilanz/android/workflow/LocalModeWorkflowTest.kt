package com.bissbilanz.android.workflow

import androidx.compose.ui.test.hasClickAction
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.bissbilanz.android.R
import com.bissbilanz.android.waitForNode
import com.bissbilanz.auth.AuthManager
import com.bissbilanz.cache.LocalDataWiper
import com.bissbilanz.mode.AppMode
import com.bissbilanz.mode.AppModeManager
import com.bissbilanz.sync.SyncManager
import com.bissbilanz.sync.SyncQueue
import com.bissbilanz.util.DefaultGoals
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

/**
 * First launch without an account: a food is created and logged on the device alone, and
 * signing in later uploads both to the account.
 */
@RunWith(AndroidJUnit4::class)
class LocalModeWorkflowTest : WorkflowTest() {
    @Test
    fun logWithoutAnAccountThenUploadOnSignIn() {
        val food = TestFood(unique("E2E Local Pie"), calories = 300.0, protein = 4.0, carbs = 40.0, fat = 14.0, fiber = 2.0)
        deleteEntriesAfterwards(food.name)
        deleteFoodsAfterwards(food.name)
        startAsFreshInstall()

        launchApp()
        clickText(R.string.login_continue_without_account)
        awaitToday()
        assertEquals(AppMode.LOCAL, koin.get<AppModeManager>().mode.value)
        val defaultGoals = Goals(DefaultGoals.PROTEIN, DefaultGoals.CARBS, DefaultGoals.FAT, DefaultGoals.FIBER)
        awaitDayTotals(Totals.ZERO, defaultGoals)

        createFoodInApp(food)
        openToday()
        openLogFood()
        chooseMeal(SNACKS)
        logFromSearch(food.name, servings = 2.0)
        closeLogFood()

        compose.waitForNode(entryRow(SNACKS, food.name, 2.0, food.calories * 2.0))
        awaitDayTotals(food.totals(2.0), defaultGoals)
        val sync = koin.get<SyncManager>()
        awaitServer("the sync machinery to go idle") { !sync.state.value.isSyncing }
        assertEquals("nothing is queued for upload in Local mode", 0L, runBlocking { koin.get<SyncQueue>().pendingCount() })
        assertTrue("nothing leaves the device in Local mode", serverEntries(food.name).isEmpty())
        assertTrue("nothing leaves the device in Local mode", TestServer.foodsNamed(food.name).isEmpty())

        koin.get<AuthManager>().injectTestToken(TestServer.token)
        click(hasTextMatching(uploadButton()) and hasClickAction())

        awaitToday()
        awaitServer("the app back in Synced mode") { koin.get<AppModeManager>().mode.value == AppMode.SYNCED }
        val uploaded = awaitServerEntry(food.name) { it.getString("mealType") == SNACKS && it.getDouble("servings") == 2.0 }
        assertEquals(TestServer.foodsNamed(food.name).single().getString("id"), uploaded.getString("foodId"))
        compose.waitForNode(entryRow(SNACKS, food.name, 2.0, food.calories * 2.0))
        awaitDayTotals(TestServer.dayTotals(today), TestServer.goals())
    }

    /** Signed out with no mode chosen and nothing stored: what a new install starts from. */
    private fun startAsFreshInstall() {
        koin.get<AuthManager>().logout()
        runBlocking { koin.get<LocalDataWiper>().wipeAll() }
        koin.get<AppModeManager>().clear()
    }

    /** "Upload local data (N items)", whatever N is. */
    private fun uploadButton(): Regex {
        val sample = 7654321
        val resources = InstrumentationRegistry.getInstrumentation().targetContext.resources
        val before = resources.getQuantityString(R.plurals.migration_upload_button, sample, sample).substringBefore(sample.toString())
        return Regex(Regex.escape(before) + "\\d+.*")
    }

    private companion object {
        const val SNACKS = "Snacks"
    }
}
