package com.bissbilanz.android.ui.components

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.res.stringResource
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.bissbilanz.android.R
import com.bissbilanz.android.fasting.FastingManager
import com.bissbilanz.android.ui.screens.formatElapsed
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import kotlinx.coroutines.delay
import org.koin.compose.koinInject
import kotlin.time.Clock

/**
 * Entry point to the fasting tracker on the dashboard. Only rendered for today —
 * a fast is a "now" concept, not tied to the browsed date — and shows the live
 * elapsed timer while one is running, matching iOS.
 */
@Composable
fun FastingCard(
    onClick: () -> Unit,
    divider: Boolean = true,
) {
    val fastingManager: FastingManager = koinInject()
    val session by fastingManager.session.collectAsStateWithLifecycle()

    LaunchedEffect(Unit) { fastingManager.refresh() }

    var now by remember { mutableStateOf(Clock.System.now()) }
    LaunchedEffect(session?.id) {
        while (session != null) {
            now = Clock.System.now()
            delay(1000)
        }
    }

    val target = session?.let { stringResource(R.string.fasting_target_hours, it.targetHours) }
    LedgerRow(
        label = stringResource(R.string.fasting_title),
        suffix = target,
        value = session?.let { formatElapsed(it.elapsed(now)) } ?: stringResource(R.string.fasting_card_start),
        valueColor = if (session != null) Ledger.colors.ink else Ledger.colors.accent,
        valueStyle = if (session != null) Ledger.type.rowValueLarge else Ledger.type.labelMedium,
        onClick = onClick,
        minHeight = Dimens.RowHeight,
        divider = divider,
    )
}
