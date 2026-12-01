package com.bissbilanz.android.ui.components

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.ui.theme.Dimens

/**
 * Ledger sections while they load: per entry of [rowsPerSection], a section header's stub on
 * its ink rule, then that many 40dp rows, each a short label stub and a figure stub on a
 * hairline. The same lines the loaded ledger draws, without filled slabs.
 */
@Composable
fun LedgerSkeleton(
    rowsPerSection: List<Int>,
    modifier: Modifier = Modifier,
) {
    Column(modifier = modifier.fillMaxWidth()) {
        rowsPerSection.forEachIndexed { section, rows ->
            if (section > 0) Spacer(Modifier.height(Dimens.CardGap + 8.dp))
            SkeletonStub(width = 90.dp)
            Spacer(Modifier.height(Dimens.SectionRuleGap))
            StrongRule()
            repeat(rows) { index ->
                Row(
                    modifier = Modifier.fillMaxWidth().height(Dimens.RowHeight),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    SkeletonStub(width = if (index % 2 == 0) 160.dp else 120.dp)
                    Spacer(Modifier.weight(1f))
                    SkeletonStub(width = 32.dp)
                }
                HairlineRule()
            }
        }
    }
}

/** A text-sized placeholder that shimmers: a 12dp bar in the hairline colour, full width without [width]. */
@Composable
fun SkeletonStub(
    width: Dp?,
    modifier: Modifier = Modifier,
    height: Dp = 12.dp,
) {
    Spacer(
        modifier
            .then(if (width != null) Modifier.width(width) else Modifier.fillMaxWidth())
            .height(height)
            .clip(RoundedCornerShape(Dimens.BarRadius))
            .shimmer(),
    )
}

/** The dashboard's sections under the hero while the day loads. */
@Composable
fun DashboardSkeleton() {
    LedgerSkeleton(rowsPerSection = listOf(3, 2), modifier = Modifier.padding(vertical = 16.dp))
}
