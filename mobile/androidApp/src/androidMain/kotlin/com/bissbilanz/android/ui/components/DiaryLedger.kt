package com.bissbilanz.android.ui.components

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.bissbilanz.android.BuildConfig
import com.bissbilanz.android.R
import com.bissbilanz.android.StoreScreenshots
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.util.formatLocalizedNumber
import com.bissbilanz.util.formatAsInt
import kotlin.math.roundToInt

/**
 * A day's totals as the head of its log: the calories as the display figure in the accent
 * colour, the calorie split by macro as a split bar, then protein, carbs, fat and fiber as
 * mono columns in grams.
 */
@Composable
fun DayTotals(
    calories: Double,
    protein: Double,
    carbs: Double,
    fat: Double,
    fiber: Double,
    modifier: Modifier = Modifier,
) {
    Column(modifier = modifier.fillMaxWidth()) {
        HeroFigure(
            value = calories.formatAsInt(),
            unit = stringResource(R.string.unit_kcal),
            style = Ledger.type.display,
        )
        Spacer(Modifier.height(18.dp))
        val p = protein * 4
        val c = carbs * 4
        val f = fat * 9
        val total = (p + c + f).takeIf { it > 0 } ?: 1.0

        fun pct(v: Double) = (v / total * 100).roundToInt()
        MacroSplitBar(
            segments =
                listOf(
                    SplitSegment((p / total).toFloat(), Ledger.colors.protein),
                    SplitSegment((c / total).toFloat(), Ledger.colors.carbs),
                    SplitSegment((f / total).toFloat(), Ledger.colors.fat),
                ),
            contentDescription = stringResource(R.string.food_detail_split_description, pct(p), pct(c), pct(f)),
        )
        Spacer(Modifier.height(12.dp))
        MacroColumns(
            columns =
                listOf(
                    gramsColumn(stringResource(R.string.macro_protein), protein),
                    gramsColumn(stringResource(R.string.macro_carbs), carbs),
                    gramsColumn(stringResource(R.string.macro_fat), fat),
                    gramsColumn(stringResource(R.string.macro_fiber), fiber),
                ),
        )
    }
}

private fun gramsColumn(
    label: String,
    grams: Double,
) = MacroColumn(
    label = label,
    value = formatLocalizedNumber(grams, if (grams < 10) 1 else 0),
    suffix = " g",
    color = Color.Unspecified,
)

/** The day log while its entries load: a figure, then two meal ledgers of placeholder rows. */
@Composable
fun DayLedgerSkeleton(modifier: Modifier = Modifier) {
    Column(modifier = modifier.fillMaxWidth().padding(horizontal = Dimens.ScreenPadding, vertical = 8.dp)) {
        SkeletonStub(width = 150.dp, height = 56.dp)
        Spacer(Modifier.height(18.dp))
        SkeletonStub(width = null, height = Dimens.SplitBarHeight)
        Spacer(Modifier.height(Dimens.CardGap + 8.dp))
        LedgerSkeleton(rowsPerSection = listOf(4, 2))
    }
}

/**
 * Debug builds only: opens a sheet when the design-review screenshot run asked for [name]
 * (see [StoreScreenshots.reviewSheet]), once the screen is [ready] to show it.
 */
@Composable
fun ReviewSheetRequest(
    name: String,
    ready: Boolean = true,
    open: () -> Unit,
) {
    if (!BuildConfig.DEBUG) return
    val requested by StoreScreenshots.reviewSheet.collectAsStateWithLifecycle()
    LaunchedEffect(requested, ready) {
        if (requested == name && ready) {
            StoreScreenshots.consumeReviewSheet()
            open()
        }
    }
}
