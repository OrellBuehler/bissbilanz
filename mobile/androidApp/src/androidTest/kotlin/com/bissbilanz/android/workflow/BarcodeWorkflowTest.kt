package com.bissbilanz.android.workflow

import android.Manifest
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasText
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.rule.GrantPermissionRule
import com.bissbilanz.android.R
import com.bissbilanz.android.ScannerTestSeam
import com.bissbilanz.android.waitForNode
import com.bissbilanz.repository.FoodRepository
import kotlinx.coroutines.runBlocking
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import kotlin.random.Random

/** Scans the barcode of a known food (handed to the scanner through [ScannerTestSeam]) and logs it. */
@RunWith(AndroidJUnit4::class)
class BarcodeWorkflowTest : WorkflowTest() {
    @get:Rule
    val camera: GrantPermissionRule = GrantPermissionRule.grant(Manifest.permission.CAMERA)

    @Test
    fun scanAKnownFoodAndLogIt() {
        val barcode = "29" + (1..11).joinToString("") { Random.nextInt(10).toString() }
        val food =
            TestFood(unique("E2E Yogurt"), calories = 120.0, protein = 9.0, carbs = 8.0, fat = 5.0, fiber = 0.0, barcode = barcode)
        val id = seedFood(food)
        val known = runBlocking { koin.get<FoodRepository>().findOrCreateByBarcode(barcode) }
        check(known?.id == id) { "The scanner's lookup finds ${known?.name} (${known?.id}) for the barcode of ${food.name} ($id)" }
        val goals = TestServer.goals()
        val baseline = TestServer.dayTotals(today)

        launchApp()
        awaitToday()
        openLogFood()
        click(hasContentDescription(str(R.string.log_food_scan)) and hasClickAction())
        compose.waitForNode(hasText(str(R.string.scan_barcode_title)))
        ScannerTestSeam.scan(barcode)

        val logTo = hasTextMatching(pattern(R.string.food_detail_log_to)) and hasClickAction()
        compose.waitForNode(logTo)
        awaitShown(hasText(food.name))
        click(hasContentDescription(str(R.string.log_food_more)) and hasClickAction())
        click(logTo)

        val entry = awaitServerEntry(food.name) { it.getDouble("servings") == 1.5 }
        close()

        val meal = entry.getString("mealType")
        compose.waitForNode(entryRow(meal, food.name, 1.5, food.calories * 1.5))
        awaitDayTotals(baseline + food.totals(1.5), goals)
    }
}
