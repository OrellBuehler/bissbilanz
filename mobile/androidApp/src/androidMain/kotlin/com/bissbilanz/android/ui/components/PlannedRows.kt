package com.bissbilanz.android.ui.components

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.api.generated.model.PlannedMeal
import com.bissbilanz.mealplan.plannedCalories
import com.bissbilanz.mealplan.toPlan
import com.bissbilanz.util.formatAsInt
import com.bissbilanz.util.ratingOrNull

/** "planned 846" beside a meal's name. */
@Composable
fun PlannedStatus(meals: List<PlannedMeal>) {
    if (meals.isEmpty()) return
    SectionStatus(stringResource(R.string.planned_status, plannedCalories(meals.map { it.toPlan() }).formatAsInt()))
}

/** A planned meal among a day's entries: grey until "+" logs it, a tap opens it. */
@Composable
fun PlannedRow(
    meal: PlannedMeal,
    onClick: () -> Unit,
    onLog: () -> Unit,
    modifier: Modifier = Modifier,
    divider: Boolean = true,
) {
    LedgerRow(
        label = meal.name,
        suffix = meal.servings.takeIf { it != 1.0 }?.let { "${planNumber(it)}×" },
        onClick = onClick,
        labelColor = Ledger.colors.secondary,
        minHeight = Dimens.TouchTarget,
        divider = divider,
        modifier = modifier,
        trailing = {
            ratingOrNull(meal.rating)?.let { RatingMark(it) }
            Text(
                meal.calories?.let { (it * meal.servings).formatAsInt() }.orEmpty(),
                style = Ledger.type.rowValue,
                color = Ledger.colors.secondary,
                maxLines = 1,
            )
            SectionIconAction(
                Icons.Default.Add,
                stringResource(R.string.planned_log_named, meal.name),
                onLog,
                tint = Ledger.colors.accent,
            )
        },
    )
}

/** What is still planned today and what that leaves of the budget. */
@Composable
fun StillPlannedRow(
    planned: Int,
    caloriesLeft: Int?,
    onClick: () -> Unit,
) {
    Row(
        modifier = Modifier.fillMaxWidth().heightIn(min = Dimens.TouchTarget).clickable(role = Role.Button, onClick = onClick),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Text(stringResource(R.string.planned_still, planned.toString()), style = Ledger.type.label, color = Ledger.colors.secondary)
        caloriesLeft?.let {
            val rest = it - planned
            Text(
                stringResource(
                    if (rest < 0) R.string.planned_then_over else R.string.planned_then_left,
                    kotlin.math.abs(rest).toString(),
                ),
                style = Ledger.type.label,
                color = Ledger.colors.secondary,
            )
        }
    }
    HairlineRule()
}
