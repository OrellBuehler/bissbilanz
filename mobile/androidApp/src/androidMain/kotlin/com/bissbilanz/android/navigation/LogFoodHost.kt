package com.bissbilanz.android.navigation

import androidx.compose.material3.SnackbarHostState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.ui.res.stringResource
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavHostController
import androidx.navigation.compose.currentBackStackEntryAsState
import com.bissbilanz.android.BuildConfig
import com.bissbilanz.android.R
import com.bissbilanz.android.StoreScreenshots
import com.bissbilanz.android.chat.ViewedDiaryDay
import com.bissbilanz.android.ui.components.AddFoodSheet
import com.bissbilanz.android.ui.components.AiMealSheet
import com.bissbilanz.android.ui.components.FoodEditSheet
import com.bissbilanz.mode.AppMode
import com.bissbilanz.mode.AppModeManager
import com.bissbilanz.util.mealForCurrentTime
import kotlinx.coroutines.launch
import kotlinx.datetime.TimeZone
import kotlinx.datetime.todayIn
import org.koin.compose.koinInject
import kotlin.time.Clock

/**
 * Opens Log food from anywhere: the bar's "+" (no arguments: the meal for the time of day,
 * the day on screen or today) or a meal's "+" on Today (that meal and day).
 */
val LocalLogFood = staticCompositionLocalOf<(meal: String?, date: String?) -> Unit> { { _, _ -> } }

/**
 * Log food lives in the app shell rather than on Today, so the bar's "+" opens it over any
 * tab. It also owns what Log food leads to: a barcode scan that ends in "create food", the
 * assistant meal sheet, and the confirmation snackbar.
 */
@Composable
fun rememberLogFoodHost(
    navController: NavHostController,
    barRoutes: () -> List<String>,
    snackbarHostState: SnackbarHostState,
): (String?, String?) -> Unit {
    var meal by rememberSaveable { mutableStateOf<String?>(null) }
    var date by rememberSaveable { mutableStateOf<String?>(null) }
    var aiMealDate by rememberSaveable { mutableStateOf<String?>(null) }
    var createFoodBarcode by rememberSaveable { mutableStateOf<String?>(null) }
    val viewedDiaryDay: ViewedDiaryDay = koinInject()
    val appModeManager: AppModeManager = koinInject()
    val mode by appModeManager.mode.collectAsStateWithLifecycle()
    val scope = rememberCoroutineScope()
    val aiQueuedMessage = stringResource(R.string.ai_task_queued)
    val aiKeptMessage = stringResource(R.string.outbox_kept)
    val backStackEntry by navController.currentBackStackEntryAsState()
    val currentRoute = backStackEntry?.destination?.route

    val open: (String?, String?) -> Unit = { requestedMeal, requestedDate ->
        val today = Clock.System.todayIn(TimeZone.currentSystemDefault()).toString()
        // The day on screen when that is a diary day (Today, a day log), otherwise today.
        val onDiary = currentRoute == NavTabs.HOME || currentRoute?.startsWith("daylog/") == true
        date = requestedDate ?: (if (onDiary) viewedDiaryDay.current() else null) ?: today
        meal = requestedMeal ?: mealForCurrentTime()
    }

    // Debug-only: lets the store screenshot run open Log food (StoreScreenshots).
    if (BuildConfig.DEBUG) {
        val screenshotMeal by StoreScreenshots.addFoodMeal.collectAsStateWithLifecycle()
        LaunchedEffect(screenshotMeal) {
            screenshotMeal?.let {
                open(it, null)
                StoreScreenshots.consumeAddFoodMeal()
            }
        }
    }

    // The scanner hands a barcode without a food back to whichever screen opened it.
    LaunchedEffect(backStackEntry) {
        backStackEntry?.savedStateHandle?.remove<String>(NAV_KEY_CREATE_FOOD_BARCODE)?.let { createFoodBarcode = it }
    }

    val openMeal = meal
    val openDate = date
    if (openMeal != null && openDate != null) {
        val close = {
            meal = null
            date = null
        }
        AddFoodSheet(
            mealType = openMeal,
            date = openDate,
            onDismiss = close,
            // Stays open after logging, so several things can be logged in a row.
            onScanBarcode = {
                close()
                navController.navigate("scanner")
            },
            onDescribeMeal =
                if (mode != AppMode.LOCAL) {
                    {
                        close()
                        aiMealDate = openDate
                    }
                } else {
                    null
                },
            onAskAssistant =
                if (mode != AppMode.LOCAL) {
                    {
                        close()
                        navController.openDestination(Screen.Chat.route, barRoutes())
                    }
                } else {
                    null
                },
        )
    }

    aiMealDate?.let { day ->
        AiMealSheet(
            date = day,
            onDismiss = { aiMealDate = null },
            onQueued = { sending ->
                aiMealDate = null
                scope.launch { snackbarHostState.showSnackbar(if (sending) aiQueuedMessage else aiKeptMessage) }
            },
            onConnectAssistant = {
                aiMealDate = null
                navController.navigate("connect-claude")
            },
        )
    }

    createFoodBarcode?.let { barcode ->
        FoodEditSheet(
            foodId = null,
            onDismiss = { createFoodBarcode = null },
            onSaved = { createFoodBarcode = null },
            initialBarcode = barcode,
        )
    }

    return open
}
