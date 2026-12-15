package com.bissbilanz.android.ui.components

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.AddComment
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.util.formatIsoDateTime
import com.bissbilanz.api.generated.model.ChatConversationListItem
import kotlinx.coroutines.launch

const val CHAT_SHARE_PICKER_TAG = "chat-share-picker"

/**
 * Asks which chat images shared from another app go to: a new one ([onPick] with null), or one
 * of [conversations], most recently active first. A new chat can be picked while they load.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ChatSharePickerSheet(
    conversations: List<ChatConversationListItem>?,
    failed: Boolean,
    onPick: (String?) -> Unit,
    onDismiss: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    var closing by remember { mutableStateOf(false) }

    // Once only: a second tap cancels the hide animation, which completes it too.
    fun close(then: () -> Unit) {
        if (closing) return
        closing = true
        scope.launch { sheetState.hide() }.invokeOnCompletion { then() }
    }

    LedgerBottomSheet(onDismissRequest = onDismiss, sheetState = sheetState) {
        LedgerSheetHeader(
            title = stringResource(R.string.chat_share_pick_title),
            onClose = { close(onDismiss) },
            modifier = Modifier.padding(horizontal = Dimens.ScreenPadding).padding(top = Dimens.SheetTopPadding, bottom = Dimens.HeaderGap),
        )
        LazyColumn(
            modifier = Modifier.weight(1f, fill = false).testTag(CHAT_SHARE_PICKER_TAG),
            contentPadding = PaddingValues(bottom = Dimens.ScreenPadding),
        ) {
            item(key = "new") {
                ShareTargetRow(stringResource(R.string.chat_new), null, Icons.Outlined.AddComment) { close { onPick(null) } }
            }
            items(conversations.orEmpty(), key = { it.id }) { conversation ->
                ShareTargetRow(
                    conversation.title ?: stringResource(R.string.chat_new),
                    formatIsoDateTime(conversation.lastMessageAt),
                    null,
                ) { close { onPick(conversation.id) } }
            }
            if (conversations == null) {
                item(key = "status") {
                    Box(
                        modifier =
                            Modifier
                                .fillMaxWidth()
                                .heightIn(
                                    min = Dimens.PickerRowHeight,
                                ).padding(horizontal = Dimens.ScreenPadding),
                        contentAlignment = Alignment.CenterStart,
                    ) {
                        if (failed) {
                            Text(
                                stringResource(R.string.chat_share_list_failed),
                                style = Ledger.type.bodyDense,
                                color = Ledger.colors.secondary,
                            )
                        } else {
                            InlineSpinner(color = Ledger.colors.ink, size = 18.dp)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ShareTargetRow(
    title: String,
    detail: String?,
    icon: ImageVector?,
    onClick: () -> Unit,
) {
    Column(modifier = Modifier.fillMaxWidth()) {
        Row(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .clickable(role = Role.Button, onClick = onClick)
                    .heightIn(min = Dimens.PickerRowHeight)
                    .padding(horizontal = Dimens.ScreenPadding, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            if (icon != null) Icon(icon, contentDescription = null, tint = Ledger.colors.accent, modifier = Modifier.size(20.dp))
            Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text(
                    title,
                    style = Ledger.type.body,
                    color = if (icon != null) Ledger.colors.accent else Ledger.colors.ink,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                if (!detail.isNullOrEmpty()) Text(detail, style = Ledger.type.meta, color = Ledger.colors.secondary, maxLines = 1)
            }
        }
        HairlineRule(modifier = Modifier.padding(horizontal = Dimens.ScreenPadding))
    }
}
