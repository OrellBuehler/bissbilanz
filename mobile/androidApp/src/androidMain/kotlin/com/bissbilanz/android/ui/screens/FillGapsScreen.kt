package com.bissbilanz.android.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.UnfoldMore
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavController
import com.bissbilanz.android.R
import com.bissbilanz.android.navigation.LocalBarRoutes
import com.bissbilanz.android.navigation.PendingChatDraft
import com.bissbilanz.android.navigation.openDestination
import com.bissbilanz.android.ui.components.AppSnackbarHost
import com.bissbilanz.android.ui.components.AppTopBar
import com.bissbilanz.android.ui.components.BottomActionBar
import com.bissbilanz.android.ui.components.HairlineRule
import com.bissbilanz.android.ui.components.HeaderIconAction
import com.bissbilanz.android.ui.components.LedgerDropdownMenu
import com.bissbilanz.android.ui.components.LinkAction
import com.bissbilanz.android.ui.components.LoadingScreen
import com.bissbilanz.android.ui.components.PickerRow
import com.bissbilanz.android.ui.components.PrimaryButton
import com.bissbilanz.android.ui.components.RatingMark
import com.bissbilanz.android.ui.components.SecondaryButton
import com.bissbilanz.android.ui.components.SectionHeader
import com.bissbilanz.android.ui.components.SectionStatus
import com.bissbilanz.android.ui.components.ToggleRow
import com.bissbilanz.android.ui.components.ledgerMenuItemColors
import com.bissbilanz.android.ui.components.mealTypeDisplayName
import com.bissbilanz.android.ui.components.planDayAndMonth
import com.bissbilanz.android.ui.components.planWeekday
import com.bissbilanz.android.ui.components.shortMealName
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.viewmodels.FillRow
import com.bissbilanz.android.ui.viewmodels.FillState
import com.bissbilanz.android.ui.viewmodels.FillViewModel
import com.bissbilanz.android.ui.viewmodels.UiMessageSnackbar
import com.bissbilanz.mode.AppMode
import com.bissbilanz.mode.AppModeManager
import com.bissbilanz.util.formatAsInt
import com.bissbilanz.util.ratingOrNull
import org.koin.androidx.compose.koinViewModel
import org.koin.compose.koinInject
import kotlin.math.roundToInt

private val SlotColumn = 72.dp

/** Suggests a dish for every empty slot of the week; nothing is saved until it is accepted. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun FillGapsScreen(
    week: String,
    navController: NavController,
) {
    val viewModel: FillViewModel = koinViewModel()
    val state by viewModel.state.collectAsStateWithLifecycle()
    val message by viewModel.message.collectAsStateWithLifecycle()
    val snackbarHostState = remember { SnackbarHostState() }
    val appModeManager: AppModeManager = koinInject()
    val mode by appModeManager.mode.collectAsStateWithLifecycle()
    val barRoutes = LocalBarRoutes.current
    val draft =
        state.week?.let {
            stringResource(R.string.fill_assistant_draft, planDayAndMonth(it.start), planDayAndMonth(it.end))
        }

    UiMessageSnackbar(message, snackbarHostState, viewModel::clearMessage)
    LaunchedEffect(week) { viewModel.show(week) }

    Scaffold(
        topBar = {
            val gaps = state.rows.size
            AppTopBar(
                title = stringResource(R.string.fill_title),
                eyebrow =
                    state.week?.let {
                        stringResource(R.string.fill_eyebrow, it.isoWeek, pluralStringResource(R.plurals.fill_gaps, gaps, gaps))
                    },
                onBack = { navController.popBackStack() },
            )
        },
        bottomBar = {
            BottomActionBar {
                SecondaryButton(
                    stringResource(R.string.fill_shuffle),
                    viewModel::shuffle,
                    Modifier.weight(1f),
                    enabled = state.canShuffle,
                    large = true,
                )
                PrimaryButton(
                    stringResource(R.string.fill_accept),
                    { viewModel.accept { navController.popBackStack("meal-plan", inclusive = false) } },
                    Modifier.weight(1.4f),
                    enabled = state.canAccept,
                    large = true,
                )
            }
        },
        snackbarHost = { AppSnackbarHost(snackbarHostState) },
    ) { padding ->
        if (state.week == null && !state.failed) {
            Box(modifier = Modifier.padding(padding)) { LoadingScreen() }
            return@Scaffold
        }
        LazyColumn(
            modifier = Modifier.fillMaxSize().padding(padding).testTag("fillList"),
            contentPadding =
                PaddingValues(start = Dimens.ScreenPadding, end = Dimens.ScreenPadding, bottom = Dimens.ScreenPadding),
        ) {
            if (state.failed) {
                item(key = "failed") { Hint(stringResource(R.string.fill_failed)) }
                return@LazyColumn
            }
            item(key = "rules") { Rules(state, viewModel) }
            item(key = "suggestion") {
                SectionHeader(stringResource(R.string.fill_suggestion), modifier = Modifier.padding(top = 22.dp)) {
                    SectionStatus(state.picks.size.toString(), color = Ledger.colors.ink)
                }
                if (state.nothingToSuggest) {
                    Hint(stringResource(R.string.fill_nothing))
                } else {
                    state.rows.forEach { row -> PickLine(row) { viewModel.swap(row) } }
                }
                if (mode != AppMode.LOCAL) {
                    LinkAction(
                        stringResource(R.string.fill_ask_assistant),
                        {
                            draft?.let(PendingChatDraft::request)
                            navController.openDestination("chat", barRoutes)
                        },
                    )
                }
            }
            if (state.after != null) {
                item(key = "after") { After(state) }
            }
        }
    }
}

@Composable
private fun Hint(text: String) {
    Text(text, style = Ledger.type.bodyDense, color = Ledger.colors.secondary, modifier = Modifier.padding(vertical = 12.dp))
}

@Composable
private fun Rules(
    state: FillState,
    viewModel: FillViewModel,
) {
    val rules = state.rules
    var showMeals by remember { mutableStateOf(false) }
    var showMax by remember { mutableStateOf(false) }
    val selected = state.chosen.map { shortMealName(it) }

    SectionHeader(stringResource(R.string.fill_rules), modifier = Modifier.padding(top = 8.dp))
    Box {
        PickerRow(
            label = stringResource(R.string.fill_meals),
            value = selected.joinToString(", "),
            onClick = { showMeals = true },
            icon = Icons.Default.UnfoldMore,
            role = Role.DropdownList,
            valueMono = false,
        )
        Box(modifier = Modifier.align(Alignment.BottomEnd)) {
            LedgerDropdownMenu(expanded = showMeals, onDismissRequest = { showMeals = false }) {
                state.mealTypeOptions.forEach { type ->
                    val on = type in state.chosen
                    DropdownMenuItem(
                        text = { Text(mealTypeDisplayName(type), style = Ledger.type.bodyDense) },
                        trailingIcon =
                            if (on) {
                                { Icon(Icons.Default.Check, contentDescription = null) }
                            } else {
                                null
                            },
                        // The last ticked type stays.
                        enabled = !on || state.chosen.size > 1,
                        onClick = {
                            val next = if (on) state.chosen - type else state.chosen + type
                            viewModel.setRules(rules.copy(mealTypes = next.toSet()))
                        },
                        colors = ledgerMenuItemColors(),
                    )
                }
            }
        }
    }
    ToggleRow(
        stringResource(R.string.fill_only_rated),
        rules.onlyRated,
        { viewModel.setRules(rules.copy(onlyRated = it)) },
    )
    HairlineRule()
    Box {
        PickerRow(
            label = stringResource(R.string.fill_same_dish),
            value = stringResource(R.string.fill_per_week, rules.maxPerWeek),
            onClick = { showMax = true },
            icon = Icons.Default.UnfoldMore,
            role = Role.DropdownList,
            valueMono = false,
        )
        Box(modifier = Modifier.align(Alignment.BottomEnd)) {
            LedgerDropdownMenu(expanded = showMax, onDismissRequest = { showMax = false }) {
                (1..7).forEach { times ->
                    DropdownMenuItem(
                        text = { Text(stringResource(R.string.fill_per_week, times), style = Ledger.type.bodyDense) },
                        onClick = {
                            showMax = false
                            viewModel.setRules(rules.copy(maxPerWeek = times))
                        },
                        colors = ledgerMenuItemColors(),
                    )
                }
            }
        }
    }
    ToggleRow(
        stringResource(R.string.fill_leftovers),
        rules.useLeftovers,
        { viewModel.setRules(rules.copy(useLeftovers = it)) },
    )
    HairlineRule()
}

@Composable
private fun reasonText(
    reason: String,
    leftoverFrom: String?,
): String =
    when (reason) {
        "leftover" -> stringResource(R.string.fill_reason_leftover, leftoverFrom?.let { planWeekday(it) }.orEmpty())
        "fish" -> stringResource(R.string.fill_reason_fish)
        "legumes" -> stringResource(R.string.fill_reason_legumes)
        "produce" -> stringResource(R.string.fill_reason_produce)
        "rated" -> stringResource(R.string.fill_reason_rated)
        "untried" -> stringResource(R.string.fill_reason_untried)
        else -> stringResource(R.string.fill_reason_usual)
    }

@Composable
private fun PickLine(
    row: FillRow,
    onSwap: () -> Unit,
) {
    val pick = row.pick
    Column {
        Row(
            modifier = Modifier.fillMaxWidth().heightIn(min = Dimens.TouchTarget).padding(vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                "${planWeekday(row.slot.date)}\n${shortMealName(row.slot.mealType)}",
                style = Ledger.type.label,
                color = Ledger.colors.secondary,
                modifier = Modifier.width(SlotColumn),
            )
            if (pick == null) {
                Text(
                    stringResource(R.string.fill_nothing_fits),
                    style = Ledger.type.bodyDense,
                    color = Ledger.colors.secondary,
                    modifier = Modifier.weight(1f),
                )
            } else {
                Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(
                            pick.name,
                            style = Ledger.type.bodyDense,
                            color = Ledger.colors.ink,
                            maxLines = 2,
                            modifier = Modifier.weight(1f, fill = false),
                        )
                        ratingOrNull(pick.rating)?.let { RatingMark(it) }
                    }
                    Text(
                        pick.reasons.map { reasonText(it, row.leftoverFrom) }.joinToString(", "),
                        style = Ledger.type.label,
                        color = Ledger.colors.secondary,
                    )
                }
                Text(
                    pick.calories?.let { (it * pick.servings).formatAsInt() }.orEmpty(),
                    style = Ledger.type.rowValue,
                    color = Ledger.colors.ink,
                    modifier = Modifier.padding(horizontal = 8.dp),
                )
                HeaderIconAction(Icons.Default.Refresh, stringResource(R.string.fill_swap), onSwap)
            }
        }
        HairlineRule()
    }
}

@Composable
private fun AfterLine(
    label: String,
    value: String,
    verdict: (@Composable () -> Unit)? = null,
) {
    Column {
        Row(
            modifier = Modifier.fillMaxWidth().heightIn(min = 40.dp).padding(vertical = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(label, style = Ledger.type.bodyDense, color = Ledger.colors.ink, modifier = Modifier.weight(1f))
            Text(value, style = Ledger.type.rowValue, color = Ledger.colors.secondary)
            verdict?.invoke()
        }
        HairlineRule()
    }
}

@Composable
private fun After(state: FillState) {
    val after = state.after ?: return
    val average = after.week.average
    SectionHeader(stringResource(R.string.fill_after), modifier = Modifier.padding(top = 22.dp))
    if (average != null) {
        val goal = state.calorieGoal?.let { " / ${it.roundToInt()}" }.orEmpty()
        AfterLine(stringResource(R.string.balance_calories_per_day), "${average.calories.roundToInt()}$goal")
        val protein = state.proteinGoal?.let { " / ${it.roundToInt()}" }.orEmpty()
        AfterLine(stringResource(R.string.balance_protein_per_day), "${average.protein.roundToInt()}$protein g")
    }
    after.balance.groups.filter { it.group in after.changed }.forEach { row ->
        AfterLine(stringResource(groupLabel(row.group)), groupValue(row, after.balance.days)) {
            Text(verdictWord(row), style = Ledger.type.label, color = verdictColor(row))
        }
    }
}
