package com.bissbilanz.android.ui.components

import androidx.compose.material3.SnackbarDuration
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.SnackbarResult
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.res.stringResource
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavController
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.viewmodels.AddFoodViewModel
import com.bissbilanz.android.ui.viewmodels.PlanningViewModel
import com.bissbilanz.android.ui.viewmodels.UiMessageSnackbar
import com.bissbilanz.api.generated.model.PlannedMeal
import kotlinx.coroutines.launch
import org.koin.androidx.compose.koinViewModel

/** What the planning sheet is open for: a day and meal, and the planned meal it replaces. */
data class PlanTarget(
    val date: String,
    val mealType: String,
    val swapMealId: String? = null,
)

/** The sheets and actions of planned meals, for the week, Today and the day log. */
class PlanHost(
    val plan: (PlanTarget) -> Unit,
    val open: (mealId: String) -> Unit,
    val log: (PlannedMeal) -> Unit,
)

@Composable
fun rememberPlanHost(
    navController: NavController,
    snackbarHostState: SnackbarHostState,
    onLogged: () -> Unit = {},
): PlanHost {
    val viewModel: PlanningViewModel = koinViewModel()
    val resources = LocalResources.current
    val scope = rememberCoroutineScope()
    var targetDate by rememberSaveable { mutableStateOf<String?>(null) }
    var targetMeal by rememberSaveable { mutableStateOf("") }
    var swapId by rememberSaveable { mutableStateOf<String?>(null) }
    var mealId by rememberSaveable { mutableStateOf<String?>(null) }
    var keyword by remember { mutableStateOf<PlannedMeal?>(null) }

    val message by viewModel.message.collectAsStateWithLifecycle()
    UiMessageSnackbar(message, snackbarHostState, viewModel::clearMessage)

    val plan: (PlanTarget) -> Unit = {
        targetDate = it.date
        targetMeal = it.mealType
        swapId = it.swapMealId
    }
    val log: (PlannedMeal) -> Unit = { meal ->
        viewModel.log(meal, onNeedsCalories = { keyword = it }) { entry ->
            onLogged()
            scope.launch {
                val result =
                    snackbarHostState.showSnackbar(
                        message = resources.getString(R.string.food_detail_logged, meal.name),
                        actionLabel = resources.getString(R.string.undo),
                        duration = SnackbarDuration.Short,
                    )
                if (result == SnackbarResult.ActionPerformed) {
                    viewModel.undoLog(entry.id)
                    onLogged()
                }
            }
        }
    }

    targetDate?.let { date ->
        AddFoodSheet(
            mealType = targetMeal,
            date = date,
            onDismiss = { targetDate = null },
            planning = PlanTarget(date, targetMeal, swapId),
        )
    }

    mealId?.let { id ->
        val removed = stringResource(R.string.planned_removed)
        PlannedMealSheet(
            mealId = id,
            viewModel = viewModel,
            onDismiss = { mealId = null },
            onPlan = {
                mealId = null
                plan(it)
            },
            onLog = {
                mealId = null
                log(it)
            },
            onOpenSource = { route ->
                mealId = null
                navController.navigate(route)
            },
            onRemove = { meal ->
                mealId = null
                viewModel.remove(meal) { leftoverIds ->
                    scope.launch {
                        // The server forgets a logged meal's link, so undoing would let it be logged twice.
                        val result =
                            snackbarHostState.showSnackbar(
                                message = removed,
                                actionLabel = if (meal.logged) null else resources.getString(R.string.undo),
                                duration = SnackbarDuration.Short,
                            )
                        if (result == SnackbarResult.ActionPerformed) viewModel.restore(meal, leftoverIds)
                    }
                }
            },
        )
    }

    keyword?.let { meal ->
        val addFood: AddFoodViewModel = koinViewModel()
        QuickEntrySheet(
            viewModel = addFood,
            meal = meal.mealType,
            logDate = meal.date,
            initialName = meal.name,
            plannedMealId = meal.id,
            onDismiss = { keyword = null },
            onLogged = {
                keyword = null
                addFood.clearSnackbar()
                onLogged()
                scope.launch { snackbarHostState.showSnackbar(resources.getString(R.string.food_detail_logged, meal.name)) }
            },
        )
    }

    return PlanHost(plan, open = { mealId = it }, log = log)
}
