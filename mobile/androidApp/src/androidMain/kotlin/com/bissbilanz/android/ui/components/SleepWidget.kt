package com.bissbilanz.android.ui.components

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.viewmodels.DashboardWidgetsViewModel
import com.bissbilanz.android.util.formatIsoDate
import com.bissbilanz.android.util.formatLocalizedNumber
import com.bissbilanz.repository.SleepRepository
import org.koin.androidx.compose.koinViewModel
import org.koin.compose.koinInject

/**
 * Dashboard card showing the most recent night, mirroring the iOS sleep widget.
 * Tapping through opens the dedicated sleep screen — logging happens there so
 * bed/wake times and wake-ups stay available.
 */
@Composable
fun SleepWidget(
    date: String,
    onViewAll: () -> Unit,
    viewModel: DashboardWidgetsViewModel = koinViewModel(),
) {
    val sleepRepo: SleepRepository = koinInject()
    val errorReporter: ErrorReporter = koinInject()
    val loadedEntries by viewModel.sleepEntries.collectAsStateWithLifecycle()

    val latest = remember(loadedEntries, date) { loadedEntries?.closestToDate(date) { it.entryDate } }

    LaunchedEffect(Unit) {
        try {
            sleepRepo.refresh()
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            errorReporter.captureException(e)
        }
    }

    Column(modifier = Modifier.fillMaxWidth()) {
        SectionHeader(stringResource(R.string.sleep_section_title)) {
            SectionTextAction(stringResource(R.string.chart_view_all), onViewAll)
        }
        if (latest != null) {
            LedgerRow(
                label = formatIsoDate(latest.entryDate),
                suffix = stringResource(R.string.sleep_quality_value, formatLocalizedNumber(latest.quality, 1)),
                value = "${formatLocalizedNumber((latest.durationMinutes / 60.0), 1, minDecimals = 1)} h",
                valueStyle = Ledger.type.rowValueLarge,
                valueColor = Ledger.colors.ink,
                divider = false,
            )
        } else if (loadedEntries != null) {
            LedgerRow(label = stringResource(R.string.sleep_no_entries), labelColor = Ledger.colors.secondary, divider = false)
        }
    }
}
