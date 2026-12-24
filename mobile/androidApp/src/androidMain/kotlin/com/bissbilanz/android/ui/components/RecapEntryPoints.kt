package com.bissbilanz.android.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.bissbilanz.android.R
import com.bissbilanz.android.tips.TipStore
import com.bissbilanz.android.tips.recapTipId
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.theme.RecapColors
import com.bissbilanz.recap.RecapRepository
import com.bissbilanz.recap.RecapYear

/** Announces the newest review on Today from 31 December to the end of January, until it is opened or put away. */
@Composable
fun RecapBanner(
    repository: RecapRepository,
    tipStore: TipStore,
    onOpen: (Int) -> Unit,
) {
    val year = repository.announcedYear ?: return
    val dismissed by tipStore.dismissedIds.collectAsStateWithLifecycle()
    if (recapTipId(year) in dismissed) return
    val available by produceState(false, year) { value = repository.years().any { it.year == year && !it.preview } }
    if (!available) return
    RecapBannerBlock(year, onOpen = { onOpen(year) }, onDismiss = { tipStore.dismiss(recapTipId(year)) })
    Spacer(modifier = Modifier.height(Dimens.CardGap))
}

@Composable
fun RecapBannerBlock(
    year: Int,
    onOpen: () -> Unit,
    onDismiss: () -> Unit,
) {
    Column(
        modifier =
            Modifier
                .fillMaxWidth()
                .background(RecapColors.blue, RoundedCornerShape(Dimens.LargeRadius))
                .padding(start = 20.dp, end = 20.dp, top = 18.dp, bottom = 10.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Text(stringResource(R.string.recap_banner_title, year), style = Ledger.type.title, color = RecapColors.paper)
        Text(stringResource(R.string.recap_banner_body), style = Ledger.type.bodyDense, color = RecapColors.paper)
        Row(
            modifier = Modifier.padding(top = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Button(
                onClick = onOpen,
                shape = RoundedCornerShape(Dimens.ControlRadius),
                colors = ButtonDefaults.buttonColors(containerColor = RecapColors.paper, contentColor = RecapColors.ink),
            ) {
                Text(stringResource(R.string.recap_banner_action), maxLines = 1)
            }
            TextButton(onClick = onDismiss, colors = ButtonDefaults.textButtonColors(contentColor = RecapColors.paper)) {
                Text(stringResource(R.string.recap_banner_dismiss), maxLines = 1)
            }
        }
    }
}

/** Every review there is, at the top of Insights; nothing while there is none. */
@Composable
fun RecapSection(
    repository: RecapRepository,
    onOpen: (Int) -> Unit,
) {
    val years by produceState(emptyList<RecapYear>()) { value = repository.years() }
    if (years.isEmpty()) return
    SectionHeader(stringResource(R.string.recap_section_title))
    years.forEachIndexed { index, recap ->
        LedgerRow(
            label = recap.year.toString(),
            value = stringResource(if (recap.preview) R.string.recap_section_preview else R.string.recap_banner_action),
            valueStyle = Ledger.type.bodyDense,
            valueColor = if (recap.preview) Ledger.colors.secondary else Ledger.colors.accent,
            minHeight = 48.dp,
            onClick = { onOpen(recap.year) },
            divider = index != years.lastIndex,
        )
    }
    Spacer(modifier = Modifier.height(Dimens.CardGap))
}
