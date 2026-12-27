package com.bissbilanz.migration

import com.bissbilanz.api.ApiException
import com.bissbilanz.api.BissbilanzApi
import com.bissbilanz.api.generated.model.AccountDataRange
import com.bissbilanz.api.generated.model.AccountResponse
import com.bissbilanz.api.generated.model.Preferences
import com.bissbilanz.api.generated.model.ShoppingItem
import com.bissbilanz.api.generated.model.ShoppingListResponse
import com.bissbilanz.api.generated.model.ShoppingPref
import com.bissbilanz.auth.AuthManager
import com.bissbilanz.mode.AppMode
import com.bissbilanz.sync.SyncQueue
import com.bissbilanz.test.appModeManager
import com.bissbilanz.test.inMemoryCacheDatabase
import com.bissbilanz.test.inMemoryUserDataDatabase
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.Json
import kotlin.test.Test
import kotlin.test.assertEquals

private const val PREFERENCES =
    """{"userId":"0000000a-0000-4000-8000-000000000001","showChartWidget":true,"showFavoritesWidget":false,"showSupplementsWidget":true,"showWeightWidget":true,"showMealBreakdownWidget":true,"showTopFoodsWidget":true,"showSleepWidget":true,"showFastingWidget":true,"showDayPropertiesWidget":true,"showWaterWidget":true,"showActivityWidget":true,"showNotesWidget":true,"showRecipeSuggestionsWidget":false,"widgetOrder":["fasting","activity","notes","day-properties","streaks","recipe-suggestions","meal-breakdown","top-foods","sleep","summary","daylog","water","chart","supplements","weight","favorites"],"startPage":"favorites","favoriteTapAction":"picker","favoriteMealAssignmentMode":"ask_meal","visibleNutrients":["sodium","vitaminD","caffeine"],"pinnedInsights":["protein-distribution","nova-score"],"mealOrder":["Breakfast","Brunch","Lunch","Nachmittagsjause \ud83c\udf75","Dinner","Snacks"],"caloricLagDaysOverride":3,"biologicalSex":"female","correlationWindowDays":30,"waterGoalMl":2500,"timeZone":"Europe/Zurich","activityGoalAdjustment":true,"activityCreditPercent":50,"aiTaskProcessor":"assistant","aiTaskAutoLog":true,"aiResearchNutrients":true,"aiWebResearch":false,"aiRealServings":true,"aiTaskCreateFoods":true,"todayHeroFigure":"budget","nutrientReferenceSet":"custom","customNutrientReferences":{"iron":15,"vitaminD":20},"updatedAt":"2026-03-01T09:00:00.000Z","aiTaskProcessorKind":"claude","locale":"de","favoriteMealTimeframes":[{"id":"7f000000-0000-4000-8000-000000000001","mealType":"Breakfast","customMealTypeId":null,"startMinute":300,"endMinute":600,"startTime":"05:00","endTime":"10:00","sortOrder":0},{"id":"7f000000-0000-4000-8000-000000000002","mealType":"Brunch","customMealTypeId":"3ea10000-0000-4000-8000-000000000001","startMinute":600,"endMinute":720,"startTime":"10:00","endTime":"12:00","sortOrder":1}]}"""

class AccountDowngraderMealPlanTest {
    private val api = mockk<BissbilanzApi>(relaxed = true)
    private val db = inMemoryUserDataDatabase()
    private val cacheDb = inMemoryCacheDatabase()
    private val appMode = appModeManager(AppMode.SYNCED)
    private val json = Json { ignoreUnknownKeys = true }
    private val downgrader =
        AccountDowngrader(api, db, cacheDb, SyncQueue(cacheDb, json, appMode), mockk<AuthManager>(relaxed = true), appMode, json)

    private fun stubAccount() {
        val account = mockk<AccountResponse>(relaxed = true)
        val range = mockk<AccountDataRange>()
        every { range.earliest } returns "2026-12-01"
        every { range.latest } returns "2026-12-20"
        every { account.dataRange } returns range
        every { account.user.createdAt } returns "2026-12-01T00:00:00Z"
        coEvery { api.getAccount() } returns account
        coEvery { api.getPreferences() } returns json.decodeFromString<Preferences>(PREFERENCES)
    }

    @Test
    fun theShoppingListComesAlong() =
        runTest {
            stubAccount()
            coEvery { api.getMealPlan(any(), any()) } returns emptyList()
            coEvery { api.getShoppingList() } returns
                ShoppingListResponse(
                    items =
                        listOf(
                            ShoppingItem(
                                id = "i",
                                name = "Brot",
                                key = "brot",
                                amount = null,
                                unit = null,
                                count = null,
                                category = "bakery",
                                fromPlan = false,
                                uses = emptyList(),
                                checked = true,
                                createdAt = "2026-12-01T00:00:00Z",
                                updatedAt = "2026-12-01T00:00:00Z",
                            ),
                        ),
                    prefs = listOf(ShoppingPref(key = "brot", name = null, category = null, pantry = true)),
                )

            downgrader.downloadAll()

            assertEquals(
                listOf("i"),
                db.userDataDatabaseQueries
                    .selectAllShoppingItems()
                    .executeAsList()
                    .map { it.id },
            )
            assertEquals(
                listOf("brot"),
                db.userDataDatabaseQueries
                    .selectAllShoppingPrefs()
                    .executeAsList()
                    .map { it.key },
            )
            coVerify(atLeast = 1) { api.getMealPlan(any(), any()) }
        }

    @Test
    fun aServerWithoutTheMealPlanDoesNotStopTheDownload() =
        runTest {
            stubAccount()
            coEvery { api.getMealPlan(any(), any()) } throws ApiException("Not found", 404)
            coEvery { api.getShoppingList() } throws ApiException("Not found", 404)

            downgrader.downloadAll()

            assertEquals(
                0,
                db.userDataDatabaseQueries
                    .selectAllPlannedMeals()
                    .executeAsList()
                    .size,
            )
        }
}
