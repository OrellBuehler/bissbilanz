package com.bissbilanz.android.ui.components

import androidx.annotation.StringRes
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.ReadOnlyComposable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.components.insights.InsightBarRow
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.viewmodels.MacroSourcesState
import com.bissbilanz.model.DailyStatsEntry
import com.bissbilanz.model.TopFoodEntry
import com.bissbilanz.util.formatAsInt
import kotlinx.datetime.DateTimeUnit
import kotlinx.datetime.TimeZone
import kotlinx.datetime.minus
import kotlinx.datetime.todayIn
import kotlin.math.roundToInt
import kotlin.time.Clock

/** The Macro Balance axes; [key] is the top-foods `sort` value. */
enum class MacroSource(
    val key: String,
    @StringRes val label: Int,
) {
    PROTEIN("protein", R.string.macro_protein),
    CARBS("carbs", R.string.macro_carbs),
    FAT("fat", R.string.macro_fat),
    FIBER("fiber", R.string.macro_fiber),
    ;

    /** The macro's colour in the active theme. */
    val color: Color
        @Composable
        @ReadOnlyComposable
        get() =
            when (this) {
                PROTEIN -> Ledger.colors.protein
                CARBS -> Ledger.colors.carbs
                FAT -> Ledger.colors.fat
                FIBER -> Ledger.colors.fiber
            }

    fun of(food: TopFoodEntry): Double =
        when (this) {
            PROTEIN -> food.protein
            CARBS -> food.carbs
            FAT -> food.fat
            FIBER -> food.fiber
        }

    fun of(day: DailyStatsEntry): Double =
        when (this) {
            PROTEIN -> day.protein
            CARBS -> day.carbs
            FAT -> day.fat
            FIBER -> day.fiber
        }
}

/**
 * The foods behind one Macro Balance axis: which ones contributed the most of it over the
 * selected range and their share of the period's total, as a ledger with a bar per food in
 * the macro's colour.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MacroSourcesSheet(
    macro: MacroSource,
    days: Int,
    dailyStats: List<DailyStatsEntry>,
    state: MacroSourcesState,
    onDismiss: () -> Unit,
) {
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    // Same window as the server's top-foods (today and the days - 1 before it), so
    // the shares line up with the listed totals.
    val cutoff =
        Clock.System
            .todayIn(TimeZone.currentSystemDefault())
            .minus(days - 1, DateTimeUnit.DAY)
            .toString()
    val periodTotal = dailyStats.filter { it.date >= cutoff }.sumOf { macro.of(it) }

    LedgerBottomSheet(onDismissRequest = onDismiss, sheetState = sheetState) {
        Column(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = Dimens.ScreenPadding)
                    .padding(top = Dimens.SheetTopPadding, bottom = Dimens.SheetBottomPadding)
                    .navigationBarsPadding(),
        ) {
            LedgerSheetHeader(
                title = stringResource(macro.label),
                onClose = onDismiss,
                eyebrow = stringResource(R.string.insights_macro_sources_title),
            )
            Spacer(Modifier.height(6.dp))
            Text(
                stringResource(R.string.insights_macro_sources_subtitle, days),
                style = Ledger.type.label,
                color = Ledger.colors.secondary,
            )
            Spacer(Modifier.height(Dimens.HeaderGap))

            when (state) {
                MacroSourcesState.Loading ->
                    LedgerLoadingRow()

                MacroSourcesState.Failed ->
                    Text(
                        stringResource(R.string.insights_load_failed),
                        style = Ledger.type.bodyDense,
                        color = Ledger.colors.secondary,
                    )

                is MacroSourcesState.Loaded ->
                    if (state.foods.isEmpty()) {
                        Text(
                            stringResource(R.string.insights_macro_sources_empty),
                            style = Ledger.type.bodyDense,
                            color = Ledger.colors.secondary,
                        )
                    } else {
                        SectionHeader(title = stringResource(R.string.insights_macro_sources_share_header))
                        state.foods.forEachIndexed { i, food ->
                            SourceRow(rank = i + 1, food = food, macro = macro, periodTotal = periodTotal)
                        }
                    }
            }
        }
    }
}

@Composable
private fun SourceRow(
    rank: Int,
    food: TopFoodEntry,
    macro: MacroSource,
    periodTotal: Double,
) {
    val amount = macro.of(food) * food.count
    val share = if (periodTotal > 0) (amount / periodTotal).coerceIn(0.0, 1.0) else 0.0

    InsightBarRow(
        label = food.foodName,
        value = "${(share * 100).roundToInt()}%",
        progress = share.toFloat(),
        color = macro.color,
        caption = stringResource(R.string.insights_macro_sources_amount, food.count, amount.formatAsInt()),
        leading = {
            Text(
                "$rank",
                style = Ledger.type.rowValue,
                color = Ledger.colors.secondary,
                modifier = Modifier.width(20.dp),
            )
        },
    )
}
