package com.bissbilanz.android.ui.components

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBars
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.sync.SyncManager
import org.koin.compose.koinInject

/**
 * Surfaces offline edits that lost last-write-wins, or that targeted a record deleted
 * on another device. The sync manager records these while draining; before this banner
 * existed nothing read them, so the resolution was silent and the user never learned
 * their change had been dropped. Mirrors the web PWA's SyncConflictBanner.
 *
 * The notice text itself comes from the shared sync manager in English, matching how
 * the Pending Sync screen already reports sync errors.
 */
@Composable
fun SyncConflictBanner(modifier: Modifier = Modifier) {
    val syncManager: SyncManager = koinInject()
    val syncState by syncManager.state.collectAsStateWithLifecycle()
    val notices = syncState.conflictNotices
    if (notices.isEmpty()) return

    Surface(
        // Sits in the app shell's topBar slot, which the shell leaves inset-free
        // so screens can draw under the status bar; when the banner is showing it
        // takes that inset itself.
        modifier = modifier.fillMaxWidth().windowInsetsPadding(WindowInsets.statusBars),
        color = Ledger.colors.raised,
        contentColor = Ledger.colors.ink,
    ) {
        Row(
            modifier = Modifier.padding(start = Dimens.ScreenPadding, end = 12.dp, top = 8.dp, bottom = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            Icon(
                Icons.Outlined.Info,
                contentDescription = null,
                tint = Ledger.colors.warning,
                modifier = Modifier.size(18.dp),
            )
            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(
                    pluralStringResource(R.plurals.sync_conflict_banner, notices.size, notices.size),
                    style = Ledger.type.labelStrong,
                    color = Ledger.colors.ink,
                )
                Text(
                    notices.first(),
                    style = Ledger.type.label,
                    color = Ledger.colors.secondary,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            HeaderTextAction(stringResource(R.string.sync_conflict_dismiss), { syncManager.clearConflictNotices() })
        }
    }
}
