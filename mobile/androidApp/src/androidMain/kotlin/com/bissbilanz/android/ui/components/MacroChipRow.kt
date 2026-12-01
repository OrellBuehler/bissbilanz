package com.bissbilanz.android.ui.components

import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.util.formatAsInt

/**
 * A food's or a meal's macros as one mono meta line: "P 34 · C 0 · F 2" (with "Fi 3" when
 * [fiber] is given), the localised macro letters and grams, in the secondary colour.
 */
@Composable
fun MacroChipRow(
    protein: Double,
    carbs: Double,
    fat: Double,
    fiber: Double? = null,
    modifier: Modifier = Modifier,
) {
    val parts =
        listOfNotNull(
            "${stringResource(R.string.macro_chip_protein)} ${protein.formatAsInt()}",
            "${stringResource(R.string.macro_chip_carbs)} ${carbs.formatAsInt()}",
            "${stringResource(R.string.macro_chip_fat)} ${fat.formatAsInt()}",
            fiber?.let { "${stringResource(R.string.macro_chip_fiber)} ${it.formatAsInt()}" },
        )
    Text(
        parts.joinToString(" · "),
        modifier = modifier,
        style = Ledger.type.meta,
        color = Ledger.colors.secondary,
        maxLines = 1,
    )
}
