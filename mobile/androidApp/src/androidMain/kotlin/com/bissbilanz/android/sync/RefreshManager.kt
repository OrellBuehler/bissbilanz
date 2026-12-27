package com.bissbilanz.android.sync

import com.bissbilanz.ErrorReporter
import com.bissbilanz.repository.AiTaskRepository
import com.bissbilanz.repository.EntryRepository
import com.bissbilanz.repository.FoodRepository
import com.bissbilanz.repository.GoalsRepository
import com.bissbilanz.repository.MealPlanRepository
import com.bissbilanz.repository.PreferencesRepository
import com.bissbilanz.repository.RecipeRepository
import com.bissbilanz.repository.ReminderRepository
import com.bissbilanz.repository.ShoppingRepository
import com.bissbilanz.repository.SupplementRepository
import com.bissbilanz.repository.TrainingRepository
import com.bissbilanz.repository.WeightRepository
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.datetime.TimeZone
import kotlinx.datetime.todayIn
import kotlin.time.Clock

class RefreshManager(
    private val foodRepo: FoodRepository,
    private val entryRepo: EntryRepository,
    private val recipeRepo: RecipeRepository,
    private val goalsRepo: GoalsRepository,
    private val weightRepo: WeightRepository,
    private val supplementRepo: SupplementRepository,
    private val reminderRepo: ReminderRepository,
    private val prefsRepo: PreferencesRepository,
    private val aiTaskRepo: AiTaskRepository,
    private val mealPlanRepo: MealPlanRepository,
    private val shoppingRepo: ShoppingRepository,
    private val trainingRepo: TrainingRepository,
    private val errorReporter: ErrorReporter,
) {
    suspend fun refreshAll(date: String = Clock.System.todayIn(TimeZone.currentSystemDefault()).toString()) {
        coroutineScope {
            launch { safeRefresh { entryRepo.refresh(date) } }
            launch { safeRefresh { goalsRepo.refresh() } }
            launch { refreshAllButDay() }
        }
    }

    /** Everything [refreshAll] covers but a day's entries and the goals, for a screen that loads those itself. */
    suspend fun refreshAllButDay() {
        coroutineScope {
            launch { safeRefresh { foodRepo.refreshFoods() } }
            launch { safeRefresh { foodRepo.refreshFavorites() } }
            launch { safeRefresh { foodRepo.refreshRecentFoods() } }
            launch { safeRefresh { recipeRepo.refresh() } }
            launch { safeRefresh { weightRepo.refresh() } }
            launch { safeRefresh { supplementRepo.refresh() } }
            launch { safeRefresh { reminderRepo.refresh() } }
            launch {
                safeRefresh { prefsRepo.refresh() }
                safeRefresh { if (prefsRepo.preferences().first()?.trainingEnabled == true) trainingRepo.refresh() }
            }
            launch { safeRefresh { prefsRepo.reportTimeZone(TimeZone.currentSystemDefault().id) } }
            launch { safeRefresh { aiTaskRepo.refresh() } }
            launch { safeRefresh { mealPlanRepo.refreshAround(Clock.System.todayIn(TimeZone.currentSystemDefault()).toString()) } }
            launch { safeRefresh { shoppingRepo.refresh() } }
        }
    }

    private suspend fun safeRefresh(block: suspend () -> Unit) {
        try {
            block()
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            errorReporter.captureException(e)
        }
    }
}
