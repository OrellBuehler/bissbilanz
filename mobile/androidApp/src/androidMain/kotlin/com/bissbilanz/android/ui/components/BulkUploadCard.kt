package com.bissbilanz.android.ui.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.bissbilanz.android.R
import com.bissbilanz.android.bulk.BulkUploadController
import com.bissbilanz.android.bulk.formatCount
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.foodpackage.BulkUploadCounts
import kotlinx.coroutines.launch
import org.koin.compose.koinInject

/**
 * "Syncing 12,340 / 48,000 foods": how far the background upload of a bulk-imported package has
 * come, as a Ledger section (header, progress line, Wi-Fi-only switch, pause and resume).
 * Shows nothing when there is nothing to upload or the app is in Local mode.
 */
@Composable
fun BulkUploadCard(modifier: Modifier = Modifier) {
    val controller: BulkUploadController = koinInject()
    val scope = rememberCoroutineScope()
    val counts by controller.counts.collectAsStateWithLifecycle(initialValue = BulkUploadCounts(0, 0, 0, 0))
    val paused by controller.paused.collectAsStateWithLifecycle()
    val wifiOnly by controller.wifiOnly.collectAsStateWithLifecycle()
    if (!controller.isAvailable || !counts.isActive) return
    val progress = if (counts.total > 0) counts.done.toFloat() / counts.total else 0f

    Column(modifier = modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        SectionHeader(stringResource(R.string.bulk_upload_title))
        Text(
            if (paused) {
                stringResource(R.string.bulk_upload_paused, formatCount(counts.done), formatCount(counts.total))
            } else {
                stringResource(R.string.bulk_upload_progress, formatCount(counts.done), formatCount(counts.total))
            },
            style = Ledger.type.bodyDense,
            color = Ledger.colors.ink,
        )
        LedgerProgressLine(progress = { progress }, height = Dimens.MacroBarHeight)
        if (counts.failed > 0) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                FormNote(
                    stringResource(R.string.bulk_upload_failed, formatCount(counts.failed)),
                    isError = true,
                    modifier = Modifier.weight(1f),
                )
                TertiaryButton(
                    text = stringResource(R.string.bulk_upload_retry),
                    onClick = { scope.launch { controller.retryFailed() } },
                )
            }
        }
        Column {
            ToggleRow(
                label = stringResource(R.string.bulk_upload_wifi_only),
                checked = wifiOnly,
                onCheckedChange = { controller.setWifiOnly(it) },
            )
            HairlineRule()
        }
        SecondaryButton(
            onClick = { if (paused) controller.resume() else controller.pause() },
            modifier = Modifier.fillMaxWidth().padding(top = 4.dp),
        ) {
            Icon(
                if (paused) Icons.Default.PlayArrow else Icons.Default.Pause,
                contentDescription = null,
                modifier = Modifier.size(18.dp),
            )
            Spacer(Modifier.width(8.dp))
            Text(stringResource(if (paused) R.string.bulk_upload_resume else R.string.bulk_upload_pause), maxLines = 1)
        }
    }
}
