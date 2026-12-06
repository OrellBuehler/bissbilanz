package com.bissbilanz.android.workflow

import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasText
import androidx.test.ext.junit.runners.AndroidJUnit4
import com.bissbilanz.android.R
import com.bissbilanz.android.navigation.NavTabs
import com.bissbilanz.android.waitForNode
import com.bissbilanz.model.Entry
import com.bissbilanz.repository.EntryRepository
import com.bissbilanz.util.isTempId
import com.bissbilanz.util.resolvedName
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

/**
 * Creates a food and logs it with the network off: both wait in the sync queue under temp
 * ids, Settings says so, and once the network is back they upload, the entry pointing at the
 * uploaded food, and the device keeps the server's ids across a relaunch.
 */
@RunWith(AndroidJUnit4::class)
class OfflineSyncWorkflowTest : WorkflowTest() {
    @Test
    fun logOfflineThenSyncWithServerIds() {
        val food = TestFood(unique("E2E Offline Bar"), calories = 210.0, protein = 8.0, carbs = 24.0, fat = 9.0, fiber = 3.0)
        deleteEntriesAfterwards(food.name)
        deleteFoodsAfterwards(food.name)
        val goals = TestServer.goals()
        val baseline = TestServer.dayTotals(today)

        launchApp()
        awaitToday()
        awaitDayTotals(baseline, goals)
        setNetwork(enabled = false)

        createFoodInApp(food)
        openToday()
        openLogFood()
        chooseMeal(BREAKFAST)
        logFromSearch(food.name, servings = 1.0)
        closeLogFood()

        compose.waitForNode(entryRow(BREAKFAST, food.name, 1.0, food.calories))
        awaitDayTotals(baseline + food.totals(1.0), goals)
        val offline = localEntry(food.name)
        assertTrue("an entry logged offline has a temp id, was ${offline.id}", offline.id.isTempId())
        assertTrue("its food has a temp id, was ${offline.foodId}", offline.foodId.orEmpty().isTempId())

        openTab(NavTabs.SETTINGS)
        click(hasTextMatching(pattern(R.string.pending_sync_row, sample = 7654321, group = "\\d+")) and hasClickAction(), scroll = true)
        awaitShown(hasText(str(R.string.sync_create_food)))
        awaitShown(hasText(str(R.string.sync_create_entry)))

        setNetwork(enabled = true)
        awaitShown(hasText(str(R.string.pending_sync_empty), substring = true), SYNC_TIMEOUT_MILLIS)

        val uploaded = awaitServerEntry(food.name) { it.getDouble("servings") == 1.0 }
        val serverFood = TestServer.foodsNamed(food.name).single()
        assertEquals(serverFood.getString("id"), uploaded.getString("foodId"))

        relaunchApp()
        awaitToday()
        compose.waitForNode(entryRow(BREAKFAST, food.name, 1.0, food.calories))
        awaitDayTotals(baseline + food.totals(1.0), goals)
        val synced = localEntry(food.name)
        assertEquals(uploaded.getString("id"), synced.id)
        assertEquals(serverFood.getString("id"), synced.foodId)
    }

    /** The one entry named [name] in the device's own store for today. */
    private fun localEntry(name: String): Entry =
        runBlocking { koin.get<EntryRepository>().entriesByDateOnce(today) }
            .single { it.resolvedName() == name }

    private companion object {
        const val BREAKFAST = "Breakfast"
        const val SYNC_TIMEOUT_MILLIS = 45_000L
    }
}
