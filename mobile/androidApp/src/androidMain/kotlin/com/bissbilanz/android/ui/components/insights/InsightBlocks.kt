package com.bissbilanz.android.ui.components.insights

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.ui.components.HeroFigure
import com.bissbilanz.android.ui.components.appendWithMonoNumbers
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.util.formatLocalizedNumber

/**
 * The headline of an insight section: a mono 44 [value] with its [label] at 15sp on the
 * baseline ("0% ultra-processed", "−1.7 DII score"). [aside] puts mono detail lines on the
 * right ("ω-3 2.4 g/day").
 */
@Composable
fun InsightFigure(
    value: String,
    label: String?,
    modifier: Modifier = Modifier,
    color: Color = Ledger.colors.ink,
    aside: List<String> = emptyList(),
) {
    // The aside is measured first at its own width and set flush right; the figure takes
    // what is left and shrinks only when both cannot fit.
    Row(
        modifier = modifier.fillMaxWidth(),
        verticalAlignment = Alignment.Bottom,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        HeroFigure(
            value = value,
            unit = label,
            style = Ledger.type.figure,
            color = color,
            unitStyle = Ledger.type.bodyDense,
            modifier = Modifier.weight(1f, fill = false),
        )
        if (aside.isNotEmpty()) {
            Column(modifier = Modifier.padding(start = 12.dp, bottom = 4.dp), horizontalAlignment = Alignment.End) {
                aside.forEach {
                    Text(it, style = Ledger.type.rowValue, color = Ledger.colors.secondary, textAlign = TextAlign.End, maxLines = 1)
                }
            }
        }
    }
}

/** A short explanation or an "needs more data" line inside an insight section. */
@Composable
fun InsightNote(
    text: String,
    modifier: Modifier = Modifier,
    color: Color = Ledger.colors.secondary,
    style: TextStyle = Ledger.type.label,
) {
    Text(text, modifier = modifier, style = style, color = color)
}

/** An [InsightNote] with its numbers in mono. */
@Composable
fun InsightNumberNote(
    text: String,
    modifier: Modifier = Modifier,
    style: TextStyle = Ledger.type.label,
) {
    Text(buildAnnotatedString { appendWithMonoNumbers(text) }, modifier = modifier, style = style, color = Ledger.colors.secondary)
}

/** A decimal with an explicit sign and a real minus ("−1.7", "+0.3"), in the UI locale. */
fun signedNumber(
    value: Double,
    decimals: Int,
): String {
    val text = formatLocalizedNumber(kotlin.math.abs(value), decimals, minDecimals = decimals)
    return when {
        value < 0 -> "−$text"
        value > 0 -> "+$text"
        else -> text
    }
}
