package com.bissbilanz.android.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.withLink
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavController
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.components.AppTopBar
import com.bissbilanz.android.ui.components.BottomActionBar
import com.bissbilanz.android.ui.components.HairlineRule
import com.bissbilanz.android.ui.components.LedgerBar
import com.bissbilanz.android.ui.components.PrimaryButton
import com.bissbilanz.android.ui.components.SectionHeader
import com.bissbilanz.android.ui.components.SectionStatus
import com.bissbilanz.android.ui.components.planNumber
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.viewmodels.BalanceState
import com.bissbilanz.android.ui.viewmodels.BalanceViewModel
import com.bissbilanz.mealplan.BalanceRow
import org.koin.androidx.compose.koinViewModel
import kotlin.math.roundToInt

/** How the planned week compares with the user's goals and the Swiss recommendations. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun BalanceScreen(
    week: String,
    navController: NavController,
) {
    val viewModel: BalanceViewModel = koinViewModel()
    val state by viewModel.state.collectAsStateWithLifecycle()
    LaunchedEffect(week) { viewModel.show(week) }

    Scaffold(
        topBar = {
            AppTopBar(
                title = stringResource(R.string.balance_title),
                eyebrow = state?.let { stringResource(R.string.balance_eyebrow, it.week.isoWeek, it.week.plannedDays) },
                onBack = { navController.popBackStack() },
            )
        },
        bottomBar = {
            if (state?.hasGaps == true) {
                BottomActionBar {
                    PrimaryButton(
                        stringResource(R.string.fill_title),
                        { navController.navigate("meal-plan/fill/$week") },
                        Modifier.weight(1f),
                        large = true,
                    )
                }
            }
        },
    ) { padding ->
        val shown = state ?: return@Scaffold
        LazyColumn(
            modifier = Modifier.fillMaxSize().padding(padding).testTag("balanceList"),
            contentPadding =
                PaddingValues(start = Dimens.ScreenPadding, end = Dimens.ScreenPadding, bottom = Dimens.ScreenPadding * 2),
        ) {
            if (shown.balance.groups.isEmpty()) {
                item(key = "empty") {
                    Text(
                        stringResource(R.string.balance_empty),
                        style = Ledger.type.bodyDense,
                        color = Ledger.colors.secondary,
                        modifier = Modifier.padding(top = 16.dp),
                    )
                }
                return@LazyColumn
            }
            item(key = "goals") { GoalRows(shown) }
            item(key = "swiss") {
                SectionHeader(stringResource(R.string.balance_swiss), modifier = Modifier.padding(top = 22.dp)) {
                    SectionStatus("${shown.balance.met} / ${shown.balance.groups.size}", color = Ledger.colors.ink)
                }
                shown.balance.groups.forEach { GroupRow(it, shown.balance.days) }
            }
            item(key = "note") { BalanceNote(shown.balance.uncounted) }
        }
    }
}

private class Goal(
    val label: String,
    val value: Double,
    val goal: Double,
    val unit: String,
    val color: Color,
)

@Composable
private fun GoalRows(state: BalanceState) {
    val average = state.week.average ?: return
    val goals = state.goals ?: return
    val colors = Ledger.colors
    val rows =
        listOf(
            Goal(stringResource(R.string.macro_calories), average.calories, goals.calorieGoal, "", colors.accent),
            Goal(stringResource(R.string.macro_protein), average.protein, goals.proteinGoal, " g", colors.protein),
            Goal(stringResource(R.string.macro_carbs), average.carbs, goals.carbGoal, " g", colors.carbs),
            Goal(stringResource(R.string.macro_fat), average.fat, goals.fatGoal, " g", colors.fat),
            Goal(stringResource(R.string.macro_fiber), average.fiber, goals.fiberGoal, " g", colors.fiber),
        ).filter { it.goal > 0 }
    if (rows.isEmpty()) return
    SectionHeader(stringResource(R.string.balance_goals), modifier = Modifier.padding(top = 8.dp)) {
        SectionStatus(stringResource(R.string.balance_average))
    }
    rows.forEach { row ->
        Column(modifier = Modifier.fillMaxWidth().semantics(mergeDescendants = true) {}) {
            Row(
                modifier = Modifier.fillMaxWidth().padding(top = 10.dp, bottom = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(row.label, style = Ledger.type.bodyDense, color = Ledger.colors.ink, modifier = Modifier.weight(1f))
                Text("${row.value.roundToInt()}${row.unit}", style = Ledger.type.rowValue, color = Ledger.colors.ink)
                Text(" / ${row.goal.roundToInt()}${row.unit}", style = Ledger.type.rowValue, color = Ledger.colors.secondary)
            }
            LedgerBar((row.value / row.goal).toFloat(), row.color)
            HairlineRule(Modifier.padding(top = 10.dp))
        }
    }
}

internal fun groupLabel(group: String): Int =
    when (group) {
        "produce" -> R.string.balance_produce
        "legumes" -> R.string.balance_legumes
        "meat" -> R.string.balance_meat
        "fish" -> R.string.balance_fish
        "nuts" -> R.string.balance_nuts
        else -> R.string.balance_sweets
    }

private fun groupHint(group: String): Int =
    when (group) {
        "produce" -> R.string.balance_produce_hint
        "legumes" -> R.string.balance_legumes_hint
        "meat" -> R.string.balance_meat_hint
        "fish" -> R.string.balance_fish_hint
        "nuts" -> R.string.balance_nuts_hint
        else -> R.string.balance_sweets_hint
    }

@Composable
internal fun groupValue(
    row: BalanceRow,
    days: Int,
): String =
    when (row.group) {
        "produce", "sweets" -> planNumber(row.value)
        "nuts" -> stringResource(R.string.balance_nuts_days, planNumber(row.value), days)
        else -> stringResource(R.string.balance_times, planNumber(row.value))
    }

@Composable
internal fun verdictWord(row: BalanceRow): String =
    stringResource(
        when {
            row.verdict == "below" -> R.string.balance_verdict_below
            row.verdict == "above" -> R.string.balance_verdict_above
            row.group == "meat" || row.group == "sweets" -> R.string.balance_verdict_within
            else -> R.string.balance_verdict_met
        },
    )

@Composable
internal fun verdictColor(row: BalanceRow) = if (row.verdict == "met") Ledger.colors.positive else Ledger.colors.warning

@Composable
private fun GroupRow(
    row: BalanceRow,
    days: Int,
) {
    Column(modifier = Modifier.fillMaxWidth().semantics(mergeDescendants = true) {}) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(stringResource(groupLabel(row.group)), style = Ledger.type.bodyDense, color = Ledger.colors.ink)
                Text(stringResource(groupHint(row.group)), style = Ledger.type.label, color = Ledger.colors.secondary)
            }
            Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(groupValue(row, days), style = Ledger.type.rowValue, color = Ledger.colors.ink)
                Text(verdictWord(row), style = Ledger.type.label, color = verdictColor(row))
            }
        }
        HairlineRule()
    }
}

@Composable
private fun BalanceNote(uncounted: Int) {
    val left = if (uncounted > 0) " " + pluralStringResource(R.plurals.balance_uncounted, uncounted, uncounted) else ""
    val note = stringResource(R.string.balance_note) + left
    val source = stringResource(R.string.balance_source)
    val link =
        LinkAnnotation.Url(
            stringResource(R.string.balance_source_url),
            TextLinkStyles(SpanStyle(color = Ledger.colors.accent)),
        )
    Text(
        buildAnnotatedString {
            append(note)
            append(" ")
            withLink(link) { append(source) }
        },
        style = Ledger.type.label,
        color = Ledger.colors.secondary,
        modifier = Modifier.padding(top = 16.dp),
    )
}
