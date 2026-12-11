package com.bissbilanz.android.ui.components

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.toggleable
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.viewmodels.DashboardWidgetsViewModel
import com.bissbilanz.util.SupplementSchedule
import kotlinx.datetime.LocalDate
import org.koin.androidx.compose.koinViewModel

@Composable
fun SupplementsWidget(
    date: String,
    onViewAll: () -> Unit,
    viewModel: DashboardWidgetsViewModel = koinViewModel(),
) {
    val active =
        viewModel.supplements
            .collectAsStateWithLifecycle()
            .value
            .orEmpty()
    // Only the day's due ones, as the server's checklist: a weekly one shows on its day.
    val supplements =
        remember(active, date) {
            val day = LocalDate.parse(date)
            active.filter { SupplementSchedule.isDueOn(it, day) }
        }
    val takenByDate by viewModel.takenByDate.collectAsStateWithLifecycle()
    val takenIds = takenByDate[date]

    LaunchedEffect(date) {
        viewModel.loadChecklist(date)
    }

    Column(modifier = Modifier.fillMaxWidth()) {
        SectionHeader(stringResource(R.string.chart_supplements)) {
            Text(
                stringResource(R.string.chart_supplements_taken, supplements.count { takenIds?.contains(it.id) == true }, supplements.size),
                style = Ledger.type.caption,
                color = Ledger.colors.secondary,
                maxLines = 1,
            )
            SectionTextAction(stringResource(R.string.chart_view_all), onViewAll)
        }
        supplements.forEachIndexed { index, supplement ->
            val isTaken = takenIds?.contains(supplement.id) == true
            val ings = supplement.ingredients
            val summary =
                when {
                    ings.isEmpty() -> {
                        supplement.name
                    }

                    ings.size == 1 -> {
                        ings[0].food.ingredientsText.orEmpty().let { label ->
                            if (label.isBlank()) supplement.name else "${supplement.name} - $label"
                        }
                    }

                    else -> {
                        stringResource(R.string.supplements_widget_multi_ingredient, supplement.name, ings.size)
                    }
                }
            LedgerRow(
                label = summary,
                modifier =
                    Modifier.toggleable(
                        value = isTaken,
                        enabled = takenIds != null,
                        role = Role.Checkbox,
                        onValueChange = { checked -> viewModel.setSupplementTaken(supplement.id, date, checked) },
                    ),
                leading = {
                    LedgerCheckbox(checked = isTaken, enabled = takenIds != null)
                },
                divider = index != supplements.lastIndex,
            )
        }
    }
}
