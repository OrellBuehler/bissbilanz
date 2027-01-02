package com.bissbilanz.android.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.boundsInWindow
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.bissbilanz.android.R
import com.bissbilanz.android.aitasks.WaitingReply
import com.bissbilanz.android.outbox.OutboxPhase
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.viewmodels.ReplyDraft
import com.bissbilanz.android.ui.viewmodels.message
import com.bissbilanz.android.ui.viewmodels.refusalMessage
import com.bissbilanz.api.generated.model.AiTaskClaudeThread
import com.bissbilanz.api.generated.model.AiTaskThreadMessage
import com.bissbilanz.util.AI_TASK_REPLY_MAX_CHARS
import com.bissbilanz.util.CorrectionState
import com.bissbilanz.util.ReplyAuthor
import com.bissbilanz.util.ReplyBlock
import com.bissbilanz.util.ReplyOutcome
import com.bissbilanz.util.author
import com.bissbilanz.util.correction
import com.bissbilanz.util.isInProgress
import com.bissbilanz.util.replyBlock
import com.bissbilanz.util.replyOutcome

/**
 * The replies between the user and Claude on an AI task, set like the assistant chat: the
 * user's replies as raised blocks on the right, Claude's answers as plain text with what they
 * did, then the reply field (or why there is none).
 */
@Composable
fun AiTaskThread(
    thread: AiTaskClaudeThread,
    draft: ReplyDraft,
    newReplyIds: Set<String>,
    onTextChange: (String) -> Unit,
    onSend: () -> Unit,
    modifier: Modifier = Modifier,
    onAnswerVisible: (messageId: String, visible: Boolean) -> Unit = { _, _ -> },
    viewportHeight: () -> Int = { 0 },
    waiting: WaitingReply? = null,
    onEditWaiting: () -> Unit = {},
) {
    val correction = thread.correction()
    Column(modifier = modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        HairlineRule()
        thread.messages.forEach { message ->
            ThreadMessage(
                message = message,
                isNew = message.unread || message.id in newReplyIds,
                onAnswerVisible = onAnswerVisible,
                viewportHeight = viewportHeight,
            )
        }
        when {
            waiting != null -> WaitingReplyBlock(waiting, onEditWaiting)
            correction.isInProgress() -> CorrectionInProgress(retrying = correction == CorrectionState.RETRYING)
            thread.canReply -> ReplyComposer(draft = draft, onTextChange = onTextChange, onSend = onSend)
            else ->
                thread.replyBlock()?.takeIf { thread.replyBlockedReason != null && it != ReplyBlock.NOT_COMPLETED }?.let {
                    Text(stringResource(it.message()), style = Ledger.type.label, color = Ledger.colors.secondary)
                }
        }
    }
}

internal fun isAnswerShown(
    shownHeight: Float,
    bubbleHeight: Int,
    viewportHeight: Int,
): Boolean {
    if (bubbleHeight <= 0 || shownHeight <= 0f) return false
    val needed = if (viewportHeight > 0) minOf(bubbleHeight, viewportHeight) else bubbleHeight
    return shownHeight * 2 >= needed
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun ThreadMessage(
    message: AiTaskThreadMessage,
    isNew: Boolean,
    onAnswerVisible: (messageId: String, visible: Boolean) -> Unit,
    viewportHeight: () -> Int,
) {
    val fromUser = message.author() == ReplyAuthor.USER
    if (fromUser) {
        UserReply(message.text)
        return
    }
    val outcome = message.replyOutcome()
    DisposableEffect(message.id) { onDispose { onAnswerVisible(message.id, false) } }
    Column(
        modifier =
            Modifier
                .fillMaxWidth()
                .padding(end = 32.dp)
                .onGloballyPositioned { coordinates ->
                    val shown = coordinates.boundsInWindow().height
                    onAnswerVisible(message.id, isAnswerShown(shown, coordinates.size.height, viewportHeight()))
                }.semantics(mergeDescendants = true) {},
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalArrangement = Arrangement.spacedBy(2.dp),
            itemVerticalAlignment = Alignment.CenterVertically,
        ) {
            Text(stringResource(R.string.ai_tasks_reply_claude), style = Ledger.type.labelMedium, color = Ledger.colors.secondary)
            when (outcome) {
                ReplyOutcome.CHANGED ->
                    OutcomeLabel(Icons.Default.CheckCircle, stringResource(R.string.ai_tasks_reply_changed), Ledger.colors.positive)
                ReplyOutcome.FAILED ->
                    OutcomeLabel(Icons.Default.Warning, stringResource(R.string.ai_tasks_reply_failed), Ledger.colors.destructive)
                else -> {}
            }
            if (isNew) Text(stringResource(R.string.ai_tasks_unread), style = Ledger.type.labelStrong, color = Ledger.colors.accent)
        }
        Text(message.text, style = Ledger.type.bodyDense, color = Ledger.colors.ink)
    }
}

@Composable
private fun UserReply(text: String) {
    Box(modifier = Modifier.fillMaxWidth().padding(start = 32.dp), contentAlignment = Alignment.CenterEnd) {
        Column(
            modifier =
                Modifier
                    .background(Ledger.colors.raised, RoundedCornerShape(Dimens.LargeRadius))
                    .padding(horizontal = 14.dp, vertical = 10.dp)
                    .semantics(mergeDescendants = true) {},
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            Text(stringResource(R.string.ai_tasks_reply_you), style = Ledger.type.labelMedium, color = Ledger.colors.secondary)
            Text(text, style = Ledger.type.bodyDense, color = Ledger.colors.ink)
        }
    }
}

/** A reply that is only on this device: it goes out by itself, or says why the server did not take it. */
@Composable
private fun WaitingReplyBlock(
    reply: WaitingReply,
    onEdit: () -> Unit,
) {
    Column(modifier = Modifier.fillMaxWidth(), horizontalAlignment = Alignment.End) {
        UserReply(reply.text)
        val refusal = reply.refusalMessage()
        if (refusal == null) {
            WaitingLine(Modifier.padding(top = 6.dp))
        } else {
            Text(
                stringResource(refusal),
                style = Ledger.type.label,
                color = Ledger.colors.destructive,
                modifier = Modifier.padding(start = 32.dp, top = 6.dp).semantics { liveRegion = LiveRegionMode.Polite },
            )
        }
        TertiaryButton(stringResource(R.string.action_edit), onClick = onEdit, enabled = reply.phase != OutboxPhase.SENDING)
    }
}

@Composable
private fun OutcomeLabel(
    icon: ImageVector,
    label: String,
    tint: Color,
) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Icon(icon, contentDescription = null, tint = tint, modifier = Modifier.size(12.dp))
        Spacer(modifier = Modifier.width(4.dp))
        Text(label, style = Ledger.type.labelMedium, color = tint, maxLines = 1)
    }
}

@Composable
private fun CorrectionInProgress(retrying: Boolean) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        modifier = Modifier.semantics(mergeDescendants = true) { liveRegion = LiveRegionMode.Polite },
    ) {
        CircularProgressIndicator(modifier = Modifier.size(12.dp), strokeWidth = 1.5.dp, color = Ledger.colors.secondary)
        Text(
            stringResource(if (retrying) R.string.ai_tasks_reply_retrying else R.string.ai_tasks_reply_working),
            style = Ledger.type.label,
            color = Ledger.colors.secondary,
            modifier = Modifier.weight(1f),
        )
    }
}

@Composable
private fun ReplyComposer(
    draft: ReplyDraft,
    onTextChange: (String) -> Unit,
    onSend: () -> Unit,
) {
    val length = draft.text.trim().length
    val tooLong = length > AI_TASK_REPLY_MAX_CHARS
    val focusRequester = remember { FocusRequester() }
    var focused by rememberSaveable { mutableStateOf(false) }
    val refocus = remember { focused }
    LaunchedEffect(Unit) { if (refocus) focusRequester.requestFocus() }
    LedgerTextArea(
        value = draft.text,
        onValueChange = onTextChange,
        readOnly = draft.sending,
        label = stringResource(R.string.ai_tasks_reply_label),
        placeholder = stringResource(R.string.ai_tasks_reply_placeholder),
        isError = tooLong,
        supportingText = {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(
                    if (tooLong) stringResource(R.string.ai_tasks_reply_too_long, AI_TASK_REPLY_MAX_CHARS) else "",
                    style = Ledger.type.caption,
                    modifier = Modifier.weight(1f),
                )
                Text(
                    stringResource(R.string.ai_tasks_reply_counter, length, AI_TASK_REPLY_MAX_CHARS),
                    style = Ledger.type.meta,
                    maxLines = 1,
                )
            }
        },
        minLines = 2,
        maxLines = 6,
        modifier =
            Modifier
                .fillMaxWidth()
                .focusRequester(focusRequester)
                .onFocusChanged { focused = it.isFocused },
    )
    draft.failure?.let { failure ->
        Text(
            stringResource(failure.message),
            style = Ledger.type.label,
            color = Ledger.colors.destructive,
            modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
        )
    }
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(
            stringResource(R.string.ai_tasks_reply_hint),
            style = Ledger.type.label,
            color = Ledger.colors.secondary,
            modifier = Modifier.weight(1f),
        )
        val sendingLabel = stringResource(R.string.ai_tasks_reply_sending)
        PrimaryButton(
            onClick = onSend,
            enabled = draft.canSend,
            modifier = Modifier.semantics { if (draft.sending) stateDescription = sendingLabel },
        ) {
            if (draft.sending) {
                CircularProgressIndicator(
                    modifier = Modifier.size(18.dp),
                    strokeWidth = 2.dp,
                    color = LocalContentColor.current,
                )
            } else {
                Icon(Icons.AutoMirrored.Filled.Send, contentDescription = null, modifier = Modifier.size(18.dp))
            }
            Spacer(modifier = Modifier.width(8.dp))
            Text(stringResource(R.string.ai_tasks_reply_send), maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

@Composable
internal fun retryAfterText(seconds: Long): String =
    when {
        seconds < 60 -> stringResource(R.string.ai_tasks_reply_retry_soon)
        seconds < 3600 -> {
            val minutes = ((seconds + 59) / 60).toInt()
            pluralStringResource(R.plurals.ai_tasks_reply_retry_minutes, minutes, minutes)
        }
        else -> {
            val hours = ((seconds + 3599) / 3600).toInt()
            pluralStringResource(R.plurals.ai_tasks_reply_retry_hours, hours, hours)
        }
    }
