package com.bissbilanz.android.ui.components

import android.content.ClipData
import androidx.annotation.StringRes
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.snap
import androidx.compose.animation.core.spring
import androidx.compose.animation.expandVertically
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowForward
import androidx.compose.material.icons.filled.Block
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.ExpandMore
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.Schedule
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material.icons.outlined.ContentCopy
import androidx.compose.material.icons.outlined.TextFields
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.ClipEntry
import androidx.compose.ui.platform.LocalClipboard
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.onLongClick
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import coil3.compose.AsyncImage
import com.bissbilanz.android.R
import com.bissbilanz.android.chat.OutgoingChatMessage
import com.bissbilanz.android.outbox.DevicePhoto
import com.bissbilanz.android.outbox.OutboxPhase
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.theme.Motion
import com.bissbilanz.android.ui.theme.rememberHaptic
import com.bissbilanz.android.ui.theme.rememberReduceMotion
import com.bissbilanz.android.ui.viewmodels.ChatViewModel
import com.bissbilanz.android.util.formatIsoDateTime
import com.bissbilanz.api.generated.model.ChatMessage
import com.bissbilanz.api.generated.model.ChatMessagePart
import com.bissbilanz.api.generated.model.ChatQueuedMessage
import com.bissbilanz.api.generated.model.ChatRun
import com.bissbilanz.chat.ChatBlock
import com.bissbilanz.chat.ChatHold
import com.bissbilanz.chat.ChatPartType
import com.bissbilanz.chat.ChatProblems
import com.bissbilanz.chat.ChatRole
import com.bissbilanz.chat.ChatRunEnd
import com.bissbilanz.chat.ChatRunOutcome
import com.bissbilanz.chat.ChatSendProblem
import com.bissbilanz.chat.ChatStatus
import com.bissbilanz.chat.ChatStepLine
import com.bissbilanz.chat.ChatStepState
import com.bissbilanz.chat.ChatTurn
import com.bissbilanz.chat.ChatTurnItem
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlin.math.roundToInt
import kotlin.time.Clock
import kotlin.time.Instant

/** One row of the conversation, newest first because the list is laid out from the bottom. */
sealed interface ChatRow {
    val key: String

    /** [unanswered] is how the run of a user message ended when it never got an answer. */
    data class Message(
        val message: ChatMessage,
        val unanswered: ChatRunEnd? = null,
    ) : ChatRow {
        override val key = "m-${message.id}"
    }

    data class Outgoing(
        val message: OutgoingChatMessage,
    ) : ChatRow {
        override val key = "o-${message.id}"
    }

    /** Waiting on the server for the assistant, or held there for the user. */
    data class Queued(
        val message: ChatQueuedMessage,
    ) : ChatRow {
        override val key = "q-${message.id}"
    }

    /** The run is working but its answer has no message yet. */
    data object Waiting : ChatRow {
        override val key = "waiting"
    }

    data object Intro : ChatRow {
        override val key = "intro"
    }
}

/**
 * What a conversation shows, newest first: the thread, then the queued messages, then the ones
 * still being sent; a message the server already has is left out of the later ones.
 */
fun chatRows(
    messages: List<ChatMessage>,
    outbox: List<OutgoingChatMessage>,
    activeRun: ChatRun?,
    unansweredRuns: Map<String, ChatRunEnd> = emptyMap(),
    queued: List<ChatQueuedMessage> = emptyList(),
): List<ChatRow> {
    val known = messages.mapTo(mutableSetOf()) { it.id }
    val rows = mutableListOf<ChatRow>()
    if (messages.isEmpty() && queued.isEmpty() && outbox.isEmpty()) rows += ChatRow.Intro
    messages.forEach { message ->
        val unanswered = if (message.role == ChatRole.USER) message.runId?.let { unansweredRuns[it] } else null
        rows += ChatRow.Message(message, unanswered)
    }
    val answering = messages.any { it.role != ChatRole.USER && it.status == ChatStatus.IN_PROGRESS }
    if (ChatStatus.isWorking(activeRun?.status) && !answering) rows += ChatRow.Waiting
    queued.filter { it.id !in known }.forEach {
        rows += ChatRow.Queued(it)
        known += it.id
    }
    outbox.filter { it.id !in known }.forEach { rows += ChatRow.Outgoing(it) }
    return rows.asReversed()
}

/**
 * The conversation as a typographic transcript: the user's messages as raised blocks on the
 * right, the assistant's answers as plain text on the ground, its tool calls folded into one
 * row per run of steps, its confirmation requests as ledger groups with a primary and a
 * secondary button. A finished answer has a copy button; a long-press on a message opens
 * "Copy" and "Select text". [onCopiedFromMenu] confirms a copy from that menu where the
 * system does not (before Android 13).
 */
@Composable
fun ChatMessageList(
    rows: List<ChatRow>,
    listState: LazyListState,
    activeRun: ChatRun?,
    deciding: Set<String>,
    onApprove: (String) -> Unit,
    onReject: (String) -> Unit,
    onRetry: (String) -> Unit,
    onDiscard: (String) -> Unit,
    onNewChatFromRun: (String?) -> Unit,
    onNewChatWith: (String) -> Unit,
    onOpenPhoto: (List<String>, Int) -> Unit,
    onSuggestion: (String) -> Unit,
    modifier: Modifier = Modifier,
    onCopiedFromMenu: () -> Unit = {},
    retryMessageId: String? = null,
    onRetryTurn: () -> Unit = {},
    resending: Set<String> = emptySet(),
    onResendQueued: (String) -> Unit = {},
    onRemoveQueued: (String) -> Unit = {},
    onNewChatFromQueued: (String) -> Unit = {},
    onEditWaiting: (String) -> Unit = {},
    onRemoveWaiting: (String) -> Unit = {},
) {
    val newestWaiting = rows.firstOrNull { it is ChatRow.Outgoing && it.message.waiting }?.key
    // Ticks so a confirmation card turns to "expired" while it is on screen.
    val now by produceState(Clock.System.now()) {
        while (true) {
            delay(15_000)
            value = Clock.System.now()
        }
    }
    val clipboard = LocalClipboard.current
    val scope = rememberCoroutineScope()
    val currentOnCopiedFromMenu by rememberUpdatedState(onCopiedFromMenu)
    val copy: (String, Boolean) -> Unit =
        remember(clipboard, scope) {
            { text, fromMenu ->
                scope.launch {
                    clipboard.setClipEntry(ClipEntry(ClipData.newPlainText("", text)))
                    if (fromMenu) currentOnCopiedFromMenu()
                }
            }
        }
    LazyColumn(
        state = listState,
        reverseLayout = true,
        modifier = modifier.fillMaxSize(),
        verticalArrangement = Arrangement.spacedBy(18.dp, Alignment.Bottom),
        contentPadding = PaddingValues(horizontal = Dimens.ScreenPadding, vertical = 16.dp),
    ) {
        items(rows, key = { it.key }) { row ->
            when (row) {
                is ChatRow.Message -> {
                    val retryTurn = onRetryTurn.takeIf { row.message.id == retryMessageId }
                    if (row.message.role == ChatRole.USER) {
                        UserMessage(row.message, row.unanswered, copy, onOpenPhoto, retryTurn) {
                            onNewChatFromRun(row.message.runId)
                        }
                    } else {
                        AssistantMessage(
                            message = row.message,
                            activeRun = activeRun,
                            deciding = deciding,
                            now = now,
                            copy = copy,
                            onApprove = onApprove,
                            onReject = onReject,
                            onNewChat = { onNewChatFromRun(row.message.runId) },
                            onRetryTurn = retryTurn,
                        )
                    }
                }
                is ChatRow.Outgoing ->
                    if (row.message.waiting) {
                        WaitingMessage(row.message, copy, onEditWaiting, onRemoveWaiting, explain = row.key == newestWaiting)
                    } else {
                        OutgoingMessage(row.message, copy, onRetry, onDiscard) { onNewChatWith(row.message.id) }
                    }
                is ChatRow.Queued ->
                    QueuedMessage(row.message, row.message.id in resending, copy, onOpenPhoto, onResendQueued, onRemoveQueued) {
                        onNewChatFromQueued(row.message.id)
                    }
                ChatRow.Waiting -> AssistantBlock { ThinkingRow() }
                ChatRow.Intro -> ChatIntro(onSuggestion)
            }
        }
    }
}

/** An assistant answer: plain text on the ground, full width, no bubble. */
@Composable
private fun AssistantBlock(content: @Composable () -> Unit) {
    Column(modifier = Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        CompositionLocalProvider(LocalContentColor provides Ledger.colors.ink) { content() }
    }
}

/**
 * A message the user wrote: a raised block (radius 12) on the right, at most most of the width.
 * A long-press on it opens its [MessageMenu].
 */
@Composable
private fun UserBlock(
    copyText: (() -> String)?,
    copy: (String, Boolean) -> Unit,
    selectable: Boolean = false,
    onSelectText: (() -> Unit)? = null,
    content: @Composable () -> Unit,
) {
    Box(modifier = Modifier.fillMaxWidth().padding(start = 48.dp), contentAlignment = Alignment.CenterEnd) {
        MessageMenu(copyText, copy, selectable = selectable, onSelectText = onSelectText) { Bubble(content) }
    }
}

@Composable
private fun Bubble(content: @Composable () -> Unit) {
    Column(
        modifier =
            Modifier
                .background(Ledger.colors.raised, RoundedCornerShape(Dimens.LargeRadius))
                .padding(horizontal = 14.dp, vertical = 10.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        CompositionLocalProvider(LocalContentColor provides Ledger.colors.ink) { content() }
    }
}

@Composable
private fun UserMessage(
    message: ChatMessage,
    unanswered: ChatRunEnd?,
    copy: (String, Boolean) -> Unit,
    onOpenPhoto: (List<String>, Int) -> Unit,
    onRetryTurn: (() -> Unit)?,
    onNewChat: () -> Unit,
) {
    val photos = message.parts.filter { it.type == ChatPartType.IMAGE }.mapNotNull { it.url }
    val outcome = unanswered?.let { ChatProblems.runOutcome(it.status, it.reason) }
    Column(modifier = Modifier.fillMaxWidth(), horizontalAlignment = Alignment.End) {
        UserMessageBlock(message, photos, copy, onOpenPhoto)
        if (outcome != null) {
            Box(modifier = Modifier.padding(start = 48.dp, top = 6.dp)) { OutcomeHint(outcome, onNewChat, onRetryTurn) }
        }
    }
}

@Composable
private fun UserMessageBlock(
    message: ChatMessage,
    photos: List<String>,
    copy: (String, Boolean) -> Unit,
    onOpenPhoto: (List<String>, Int) -> Unit,
) {
    var selectable by rememberSaveable { mutableStateOf(false) }
    val copyText = if (remember(message) { ChatCopyText.canCopy(message) }) ({ ChatCopyText.of(message) }) else null
    UserBlock(copyText, copy, selectable, onSelectText = { selectable = true }) {
        SentPhotos(photos, onOpenPhoto)
        val text =
            message.parts
                .filter { it.type == ChatPartType.TEXT }
                .mapNotNull { it.text }
                .joinToString("\n\n")
        if (text.isNotBlank()) {
            Selectable(selectable) { Text(text, style = Ledger.type.bodyDense, color = Ledger.colors.ink) }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun SentPhotos(
    photos: List<String>,
    onOpenPhoto: (List<String>, Int) -> Unit,
) {
    if (photos.isEmpty()) return
    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        photos.forEachIndexed { index, url ->
            FoodImage(
                imageUrl = url,
                contentDescription = stringResource(R.string.ai_tasks_photo_index, index + 1, photos.size),
                modifier =
                    Modifier
                        .size(72.dp)
                        .clip(RoundedCornerShape(Dimens.ControlRadius))
                        .clickable { onOpenPhoto(photos, index) },
                contentScale = ContentScale.Crop,
            )
        }
    }
}

/**
 * A message waiting on the server: the user's block with "Queued", or why it waits for the
 * user. The line is inside the message menu's node, so a screen reader reads it with the text.
 */
@Composable
private fun QueuedMessage(
    message: ChatQueuedMessage,
    resending: Boolean,
    copy: (String, Boolean) -> Unit,
    onOpenPhoto: (List<String>, Int) -> Unit,
    onResend: (String) -> Unit,
    onRemove: (String) -> Unit,
    onNewChat: () -> Unit,
) {
    val hold = ChatProblems.hold(message.holdReason)
    Column(modifier = Modifier.fillMaxWidth().padding(start = 48.dp), horizontalAlignment = Alignment.End) {
        MessageMenu({ message.text }, copy) {
            Column(horizontalAlignment = Alignment.End) {
                Bubble {
                    SentPhotos(message.imageUrls, onOpenPhoto)
                    Text(message.text, style = Ledger.type.bodyDense, color = Ledger.colors.ink)
                }
                Text(
                    stringResource(hold?.message() ?: R.string.chat_queued),
                    style = Ledger.type.label,
                    color = if (hold == null || hold == ChatHold.STOPPED) Ledger.colors.secondary else Ledger.colors.destructive,
                    textAlign = TextAlign.End,
                    modifier = Modifier.padding(top = 6.dp).semantics { liveRegion = LiveRegionMode.Polite },
                )
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            if (hold == ChatHold.CONVERSATION_TOO_LONG) {
                NewChatButton(onNewChat, Modifier.heightIn(min = RetryTouchTarget).widthIn(min = RetryTouchTarget))
            }
            TertiaryButton(
                stringResource(R.string.chat_queue_remove),
                onClick = { onRemove(message.id) },
                modifier = Modifier.heightIn(min = RetryTouchTarget),
                color = Ledger.colors.secondary,
            )
            if (hold != null && hold != ChatHold.CONVERSATION_TOO_LONG) {
                TertiaryButton(
                    stringResource(R.string.chat_send_again),
                    onClick = { onResend(message.id) },
                    modifier = Modifier.heightIn(min = RetryTouchTarget),
                    enabled = !resending,
                )
            }
        }
    }
}

/** Text that can be selected once the user chose "Select text"; until then a long-press opens the message's menu. */
@Composable
private fun Selectable(
    selectable: Boolean,
    content: @Composable () -> Unit,
) {
    if (selectable) SelectionContainer { content() } else content()
}

/**
 * A long-press on [content] opens a menu at the finger: "Copy" puts [copyText] (built on the tap)
 * on the clipboard, "Select text" (with [onSelectText]) makes the text [selectable], after which
 * a long-press selects a word instead. Nothing to copy, no menu; [content] stays where it is
 * either way, so a text that becomes copyable keeps its scroll and focus.
 */
@Composable
private fun MessageMenu(
    copyText: (() -> String)?,
    copy: (String, Boolean) -> Unit,
    modifier: Modifier = Modifier,
    selectable: Boolean = false,
    onSelectText: (() -> Unit)? = null,
    content: @Composable () -> Unit,
) {
    var menuOpen by remember { mutableStateOf(false) }
    var menuAt by remember { mutableStateOf(Offset.Zero) }
    val haptic = rememberHaptic()
    val actionsLabel = stringResource(R.string.chat_more_actions)
    val canCopy = copyText != null
    LaunchedEffect(canCopy) { if (!canCopy) menuOpen = false }
    Box(
        modifier =
            modifier.then(
                if (canCopy) {
                    Modifier
                        .pointerInput(selectable) {
                            if (!selectable) {
                                detectTapGestures(onLongPress = {
                                    haptic(HapticFeedbackType.LongPress)
                                    menuAt = it
                                    menuOpen = true
                                })
                            }
                        }.semantics(mergeDescendants = true) {
                            onLongClick(actionsLabel) {
                                menuAt = Offset.Zero
                                menuOpen = true
                                true
                            }
                        }
                } else {
                    Modifier
                },
            ),
    ) {
        content()
        Box(modifier = Modifier.offset { IntOffset(menuAt.x.roundToInt(), menuAt.y.roundToInt()) }) {
            LedgerDropdownMenu(expanded = menuOpen && copyText != null, onDismissRequest = { menuOpen = false }) {
                DropdownMenuItem(
                    text = { Text(stringResource(R.string.chat_copy)) },
                    leadingIcon = { Icon(Icons.Outlined.ContentCopy, null) },
                    onClick = {
                        menuOpen = false
                        copyText?.let { copy(it(), true) }
                    },
                    colors = ledgerMenuItemColors(),
                )
                if (onSelectText != null && !selectable) {
                    DropdownMenuItem(
                        text = { Text(stringResource(R.string.chat_select_text)) },
                        leadingIcon = { Icon(Icons.Outlined.TextFields, null) },
                        onClick = {
                            menuOpen = false
                            onSelectText()
                        },
                        colors = ledgerMenuItemColors(),
                    )
                }
            }
        }
    }
}

@Composable
private fun AssistantMessage(
    message: ChatMessage,
    activeRun: ChatRun?,
    deciding: Set<String>,
    now: Instant,
    copy: (String, Boolean) -> Unit,
    onApprove: (String) -> Unit,
    onReject: (String) -> Unit,
    onNewChat: () -> Unit,
    onRetryTurn: (() -> Unit)?,
) {
    val runActive = activeRun != null && activeRun.id == message.runId
    val inProgress = message.status == ChatStatus.IN_PROGRESS
    val working = runActive && ChatStatus.isWorking(activeRun.status)
    val items = remember(message, working) { ChatTurn.items(message, working) }
    // Not while the run is still writing it; an answer waiting for a confirmation can be copied.
    val canCopy = remember(message, working) { !(inProgress && working) && ChatCopyText.canCopy(message) }
    val copyText = if (canCopy) ({ ChatCopyText.of(message) }) else null
    var selectable by rememberSaveable { mutableStateOf(false) }
    AssistantBlock {
        items.forEach { item ->
            key(item.key) {
                when (item) {
                    is ChatTurnItem.Text ->
                        MessageMenu(copyText, copy, selectable = selectable, onSelectText = { selectable = true }) {
                            Selectable(selectable) { MarkdownText(item.text) }
                        }
                    is ChatTurnItem.Steps -> StepGroup(item)
                    is ChatTurnItem.Action ->
                        ActionCard(
                            part = item.part,
                            awaitingThisRun = runActive && activeRun.status == ChatStatus.AWAITING_CONFIRMATION,
                            messageFinal = !inProgress,
                            busy = item.part.actionId in deciding,
                            now = now,
                            onApprove = onApprove,
                            onReject = onReject,
                        )
                    is ChatTurnItem.Image -> FoodImage(item.url, null, Modifier.size(72.dp).clip(RoundedCornerShape(Dimens.ControlRadius)))
                    is ChatTurnItem.Notice -> OutcomeHint(item.outcome, onNewChat, onRetryTurn)
                }
            }
        }
        // Steps at the end run until the next part arrives (ChatTurn), so they need no second indicator.
        if (inProgress && working && items.lastOrNull() !is ChatTurnItem.Steps) ThinkingRow()
        if (copyText != null) CopyMessageButton { copy(copyText(), false) }
    }
}

/**
 * The quiet copy button under an answer the run is not writing (48dp, the icon on the text's
 * edge). After a tap it shows a check for a moment (a second tap starts the moment again);
 * TalkBack reads the focused button's new state, "Copied". From Android 13 the system confirms
 * the copy itself, so there is no snackbar.
 */
@Composable
private fun CopyMessageButton(onCopy: () -> Unit) {
    var copies by remember { mutableIntStateOf(0) }
    LaunchedEffect(copies) {
        if (copies > 0) {
            delay(COPIED_MILLIS)
            copies = 0
        }
    }
    val haptic = rememberHaptic()
    val copiedLabel = stringResource(R.string.chat_copied)
    IconButton(
        onClick = {
            haptic(HapticFeedbackType.LongPress)
            onCopy()
            copies++
        },
        modifier =
            Modifier
                .offset(x = -((CopyButtonSize - CopyIconSize) / 2))
                .size(CopyButtonSize)
                .semantics { if (copies > 0) stateDescription = copiedLabel },
        colors = IconButtonDefaults.iconButtonColors(contentColor = Ledger.colors.secondary),
    ) {
        Icon(
            if (copies > 0) Icons.Default.Check else Icons.Outlined.ContentCopy,
            contentDescription = stringResource(R.string.chat_copy_message),
            modifier = Modifier.size(CopyIconSize),
        )
    }
}

private const val COPIED_MILLIS = 1_500L
private val CopyButtonSize = 48.dp
private val CopyIconSize = 18.dp

/** A small working indicator: a 12dp spinner in the secondary tone. */
@Composable
private fun SmallSpinner(color: Color = Ledger.colors.secondary) {
    CircularProgressIndicator(modifier = Modifier.size(12.dp), strokeWidth = 1.5.dp, color = color)
}

/** As tall as a step row, the spinner where a step's icon sits, so the first step takes its place without a jump. */
@Composable
private fun ThinkingRow() {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        modifier = Modifier.heightIn(min = StepRowHeight).semantics(mergeDescendants = true) { liveRegion = LiveRegionMode.Polite },
    ) {
        StepIcon(ChatStepState.RUNNING)
        Text(stringResource(R.string.chat_thinking), style = Ledger.type.label, color = Ledger.colors.secondary)
    }
}

/**
 * The tool calls between two pieces of an answer as one 48dp row: the state, the label of the
 * step it is about ([ChatTurnItem.Steps.headline]) and, for more than one step, the mono count
 * and a chevron. A tap folds out the steps, identical neighbours as one line with "×8". The row
 * keeps its height while steps arrive; a failure's message shows under it while it is folded.
 */
@Composable
private fun StepGroup(group: ChatTurnItem.Steps) {
    val expandable = group.steps.size > 1
    var expanded by rememberSaveable { mutableStateOf(false) }
    val open = expandable && expanded
    val reduceMotion = rememberReduceMotion()
    val chevron by animateFloatAsState(
        targetValue = if (open) 180f else 0f,
        animationSpec = if (reduceMotion) snap() else spring(DAMPING, STIFFNESS),
        label = "steps-chevron",
    )
    val count = pluralStringResource(R.plurals.chat_steps, group.steps.size, group.steps.size)
    val state =
        listOfNotNull(
            if (expandable) stringResource(if (open) R.string.ledger_expanded else R.string.ledger_collapsed) else null,
            stepStateLabel(group.state, if (expandable) group.failed else 0),
        ).joinToString(", ")
    val toggleLabel = stringResource(if (open) R.string.chat_steps_hide else R.string.chat_steps_show)
    Column(modifier = Modifier.fillMaxWidth()) {
        Row(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = StepRowHeight)
                    .then(
                        if (expandable) {
                            Modifier.clickable(role = Role.Button, onClickLabel = toggleLabel) { expanded = !expanded }
                        } else {
                            Modifier
                        },
                    ).semantics(mergeDescendants = true) { stateDescription = state },
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            StepIcon(group.state)
            StepLabel(group.headline.label, Modifier.weight(1f))
            if (expandable) {
                Text(count, style = Ledger.type.meta, color = Ledger.colors.secondary, maxLines = 1)
                Icon(
                    Icons.Default.ExpandMore,
                    contentDescription = null,
                    tint = Ledger.colors.secondary,
                    modifier = Modifier.size(18.dp).rotate(chevron),
                )
            }
        }
        group.failure?.let { failure ->
            AnimatedVisibility(visible = !open, enter = foldOut(reduceMotion), exit = foldIn(reduceMotion)) {
                StepFailure(failure, Modifier.padding(bottom = 6.dp))
            }
        }
        if (expandable) {
            AnimatedVisibility(visible = open, enter = foldOut(reduceMotion), exit = foldIn(reduceMotion)) {
                Column(
                    modifier = Modifier.fillMaxWidth().padding(start = StepIndent, bottom = 8.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    group.lines.forEach { StepLine(it) }
                }
            }
        }
    }
}

/** One line of an unfolded group: a step, or identical steps in a row with how often they ran. */
@Composable
private fun StepLine(line: ChatStepLine) {
    val step = line.step
    val state = stepStateLabel(step.state, 0)
    val repeats = pluralStringResource(R.plurals.chat_step_repeats, line.count, line.count)
    Column(
        modifier = Modifier.fillMaxWidth().semantics(mergeDescendants = true) { stateDescription = state },
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            StepIcon(step.state)
            StepLabel(step.label, Modifier.weight(1f))
            if (line.count > 1) {
                Text(
                    "×${line.count}",
                    style = Ledger.type.meta,
                    color = Ledger.colors.secondary,
                    modifier = Modifier.semantics { contentDescription = repeats },
                )
            }
        }
        step.summary?.let { StepFailure(it) }
    }
}

@Composable
private fun StepIcon(state: ChatStepState) {
    Box(modifier = Modifier.size(14.dp), contentAlignment = Alignment.Center) {
        when (state) {
            ChatStepState.RUNNING -> SmallSpinner()
            ChatStepState.FAILED -> Icon(Icons.Default.Warning, null, tint = Ledger.colors.destructive, modifier = Modifier.size(14.dp))
            ChatStepState.DONE -> Icon(Icons.Default.CheckCircle, null, tint = Ledger.colors.positive, modifier = Modifier.size(14.dp))
        }
    }
}

@Composable
private fun StepLabel(
    label: String?,
    modifier: Modifier = Modifier,
) {
    Text(
        label ?: stringResource(R.string.chat_tool_working),
        style = Ledger.type.label,
        color = Ledger.colors.secondary,
        maxLines = 2,
        overflow = TextOverflow.Ellipsis,
        modifier = modifier,
    )
}

@Composable
private fun StepFailure(
    message: String,
    modifier: Modifier = Modifier,
) {
    Text(message, style = Ledger.type.label, color = Ledger.colors.destructive, modifier = modifier.padding(start = StepIndent))
}

/** How a step or group stands for TalkBack; a group of several says how many of them [failed]. */
@Composable
private fun stepStateLabel(
    state: ChatStepState,
    failed: Int,
): String =
    listOfNotNull(
        when (state) {
            ChatStepState.RUNNING -> stringResource(R.string.chat_tool_running)
            ChatStepState.FAILED -> if (failed > 0) null else stringResource(R.string.chat_tool_failed)
            ChatStepState.DONE -> stringResource(R.string.chat_tool_done)
        },
        if (failed > 0) pluralStringResource(R.plurals.chat_steps_failed, failed, failed) else null,
    ).joinToString(", ")

private fun foldOut(reduceMotion: Boolean): EnterTransition =
    if (reduceMotion) EnterTransition.None else expandVertically(spring(DAMPING, STIFFNESS)) + fadeIn(spring(DAMPING, STIFFNESS))

private fun foldIn(reduceMotion: Boolean): ExitTransition =
    if (reduceMotion) ExitTransition.None else shrinkVertically(spring(DAMPING, STIFFNESS)) + fadeOut(spring(DAMPING, STIFFNESS))

private const val DAMPING = Motion.DEFAULT_DAMPING
private const val STIFFNESS = Motion.DEFAULT_STIFFNESS

private val StepRowHeight = 48.dp
private val StepIndent = 22.dp

/** Whether [expiresAt] has passed; an unreadable time never expires a card on its own. */
fun isExpired(
    expiresAt: String?,
    now: Instant,
): Boolean = expiresAt?.let { Instant.parseOrNull(it) }?.let { now >= it } == true

/**
 * Something the assistant wants to do and needs a yes for, as a ledger group: what it is as
 * the section header, the summary and its details as rows, then Reject and Approve (or how
 * it ended).
 */
@Composable
private fun ActionCard(
    part: ChatMessagePart,
    awaitingThisRun: Boolean,
    messageFinal: Boolean,
    busy: Boolean,
    now: Instant,
    onApprove: (String) -> Unit,
    onReject: (String) -> Unit,
) {
    val actionId = part.actionId
    val pending = part.status == ChatStatus.ACTION_PENDING
    val expired = part.status == ChatStatus.ACTION_EXPIRED || (pending && isExpired(part.expiresAt, now))
    val actionable = pending && !expired && awaitingThisRun && actionId != null
    Column(modifier = Modifier.fillMaxWidth().padding(top = 4.dp)) {
        SectionHeader(title = part.label ?: stringResource(R.string.chat_action_needs_confirmation))
        part.preview?.let { preview ->
            Text(
                preview.summary,
                style = Ledger.type.bodyStrong,
                color = Ledger.colors.ink,
                modifier = Modifier.padding(top = 10.dp, bottom = 2.dp).semantics { heading() },
            )
            preview.details.forEach { detail -> LedgerRow(label = detail, minHeight = Dimens.RowHeightCompact) }
        }
        when {
            actionable || (pending && !expired && !messageFinal) -> {
                part.expiresAt?.takeIf { Instant.parseOrNull(it) != null }?.let { expires ->
                    Text(
                        stringResource(R.string.chat_action_expires, formatIsoDateTime(expires)),
                        style = Ledger.type.label,
                        color = Ledger.colors.secondary,
                        modifier = Modifier.padding(top = 8.dp),
                    )
                }
                SheetActionRow(modifier = Modifier.padding(top = 12.dp)) {
                    SecondaryButton(
                        onClick = { actionId?.let(onReject) },
                        enabled = actionable && !busy,
                        modifier = Modifier.weight(1f).fillMaxHeight(),
                    ) { Text(stringResource(R.string.chat_action_reject), maxLines = 1, overflow = TextOverflow.Ellipsis) }
                    PrimaryButton(
                        onClick = { actionId?.let(onApprove) },
                        enabled = actionable && !busy,
                        modifier = Modifier.weight(1f).fillMaxHeight(),
                    ) {
                        if (busy) {
                            CircularProgressIndicator(
                                modifier = Modifier.size(16.dp),
                                strokeWidth = 2.dp,
                                color = LocalContentColor.current,
                            )
                            Spacer(modifier = Modifier.width(8.dp))
                        }
                        Text(stringResource(R.string.chat_action_approve), maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                }
            }
            else -> Box(modifier = Modifier.padding(top = 10.dp)) { ActionState(part.status, expired) }
        }
    }
}

@Composable
private fun ActionState(
    status: String?,
    expired: Boolean,
) {
    val secondary = Ledger.colors.secondary
    val (icon, label, tint) =
        when {
            status == ChatStatus.ACTION_APPROVED -> Triple(Icons.Default.CheckCircle, R.string.chat_action_approved, Ledger.colors.positive)
            status == ChatStatus.ACTION_REJECTED -> Triple(Icons.Default.Block, R.string.chat_action_rejected, secondary)
            expired -> Triple(Icons.Default.Schedule, R.string.chat_action_expired_state, secondary)
            status == ChatStatus.ACTION_CANCELLED || status == ChatStatus.ACTION_PENDING ->
                Triple(Icons.Default.Block, R.string.chat_action_not_done, secondary)
            else -> Triple(Icons.Default.Info, R.string.chat_action_closed, secondary)
        }
    StatusLine(icon, stringResource(label), tint)
}

/** A short state line: a 14dp icon and 13sp text in [tint] (positive, destructive or secondary). */
@Composable
private fun StatusLine(
    icon: ImageVector,
    text: String,
    tint: Color,
) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        modifier = Modifier.semantics(mergeDescendants = true) {},
    ) {
        Icon(icon, contentDescription = null, tint = tint, modifier = Modifier.size(14.dp))
        Text(text, style = Ledger.type.labelMedium, color = tint, modifier = Modifier.weight(1f, fill = false))
    }
}

@Composable
private fun OutcomeHint(
    outcome: ChatRunOutcome,
    onNewChat: () -> Unit,
    onRetryTurn: (() -> Unit)? = null,
) {
    val calm = outcome == ChatRunOutcome.STOPPED || outcome == ChatRunOutcome.CUT_OFF || outcome == ChatRunOutcome.STEP_LIMIT
    Column {
        StatusLine(
            if (calm) Icons.Default.Info else Icons.Default.Warning,
            stringResource(
                if (onRetryTurn != null &&
                    outcome == ChatRunOutcome.ERROR
                ) {
                    R.string.chat_outcome_error_retry
                } else {
                    outcome.message()
                },
            ),
            if (calm) Ledger.colors.secondary else Ledger.colors.destructive,
        )
        if (outcome == ChatRunOutcome.CONVERSATION_TOO_LONG) NewChatButton(onNewChat)
        if (onRetryTurn != null) {
            LinkAction(
                stringResource(R.string.chat_try_again),
                onRetryTurn,
                modifier = Modifier.heightIn(min = RetryTouchTarget).widthIn(min = RetryTouchTarget),
                onClickLabel = stringResource(R.string.chat_try_again_action),
            )
        }
    }
}

private val RetryTouchTarget = 48.dp

@Composable
private fun NewChatButton(
    onNewChat: () -> Unit,
    modifier: Modifier = Modifier,
) {
    LinkAction(stringResource(R.string.chat_new), onNewChat, modifier = modifier)
}

private val OutgoingChatMessage.waiting: Boolean get() = phase == OutboxPhase.WAITING && accepted == null

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun OutgoingBlock(
    message: OutgoingChatMessage,
    copy: (String, Boolean) -> Unit,
) {
    UserBlock(message.text.takeIf { it.isNotBlank() }?.let { text -> { text } }, copy) {
        if (message.photos.isNotEmpty()) {
            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                message.photos.forEach { LocalPhotoThumb(it, size = 72) }
            }
        }
        Text(message.text, style = Ledger.type.bodyDense, color = Ledger.colors.ink)
    }
}

/** A message on this device that goes out by itself once the server can be reached; the newest one says so. */
@Composable
private fun WaitingMessage(
    message: OutgoingChatMessage,
    copy: (String, Boolean) -> Unit,
    onEdit: (String) -> Unit,
    onRemove: (String) -> Unit,
    explain: Boolean,
) {
    Column(modifier = Modifier.fillMaxWidth(), horizontalAlignment = Alignment.End) {
        OutgoingBlock(message, copy)
        WaitingLine(Modifier.padding(top = 6.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            TertiaryButton(
                stringResource(R.string.chat_queue_remove),
                onClick = { onRemove(message.id) },
                modifier = Modifier.heightIn(min = RetryTouchTarget),
                color = Ledger.colors.secondary,
            )
            TertiaryButton(
                stringResource(R.string.action_edit),
                onClick = { onEdit(message.id) },
                modifier = Modifier.heightIn(min = RetryTouchTarget),
            )
        }
        if (explain) {
            Text(
                stringResource(R.string.outbox_waiting_hint),
                style = Ledger.type.label,
                color = Ledger.colors.secondary,
                textAlign = TextAlign.End,
                modifier = Modifier.padding(start = 48.dp, top = 2.dp),
            )
        }
    }
}

/** "Waiting to be sent", for anything of the user's the server does not have yet. */
@Composable
fun WaitingLine(modifier: Modifier = Modifier) {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        modifier = modifier.semantics(mergeDescendants = true) { liveRegion = LiveRegionMode.Polite },
    ) {
        Icon(Icons.Default.Schedule, contentDescription = null, tint = Ledger.colors.secondary, modifier = Modifier.size(14.dp))
        Text(stringResource(R.string.outbox_waiting), style = Ledger.type.label, color = Ledger.colors.secondary)
    }
}

@Composable
private fun OutgoingMessage(
    message: OutgoingChatMessage,
    copy: (String, Boolean) -> Unit,
    onRetry: (String) -> Unit,
    onDiscard: (String) -> Unit,
    onNewChat: () -> Unit,
) {
    Column(modifier = Modifier.fillMaxWidth(), horizontalAlignment = Alignment.End) {
        OutgoingBlock(message, copy)
        val problem = message.problem
        if (message.sending || problem == null) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                modifier = Modifier.padding(top = 6.dp).semantics(mergeDescendants = true) { liveRegion = LiveRegionMode.Polite },
            ) {
                SmallSpinner()
                Text(stringResource(R.string.chat_sending), style = Ledger.type.caption, color = Ledger.colors.secondary)
            }
        } else {
            Column(
                horizontalAlignment = Alignment.End,
                modifier =
                    Modifier.padding(start = 48.dp, top = 6.dp).semantics(mergeDescendants = true) {
                        liveRegion =
                            LiveRegionMode.Polite
                    },
            ) {
                Text(
                    if (problem == ChatSendProblem.QUEUE_FULL) {
                        stringResource(problem.message(), ChatViewModel.MAX_QUEUED_MESSAGES)
                    } else {
                        stringResource(problem.message())
                    },
                    style = Ledger.type.label,
                    color = Ledger.colors.destructive,
                    textAlign = TextAlign.End,
                )
                message.retryAfterSeconds?.let { seconds ->
                    if (problem == ChatSendProblem.DAILY_LIMIT || problem == ChatSendProblem.RATE_LIMITED) {
                        Text(
                            retryAfterText(seconds),
                            style = Ledger.type.label,
                            color = Ledger.colors.secondary,
                            textAlign = TextAlign.End,
                        )
                    }
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                if (problem == ChatSendProblem.CONVERSATION_TOO_LONG) NewChatButton(onNewChat)
                TertiaryButton(
                    stringResource(R.string.action_discard),
                    onClick = { onDiscard(message.id) },
                    color = Ledger.colors.secondary,
                )
                if (problem.retryable()) {
                    TertiaryButton(stringResource(R.string.action_retry), onClick = { onRetry(message.id) })
                }
            }
        }
    }
}

@Composable
fun LocalPhotoThumb(
    photo: DevicePhoto,
    size: Int,
    modifier: Modifier = Modifier,
) {
    AsyncImage(
        model = photo.model,
        contentDescription = null,
        contentScale = ContentScale.Crop,
        modifier = modifier.size(size.dp).clip(RoundedCornerShape(Dimens.ControlRadius)),
    )
}

/**
 * A new conversation: the question as a title, what the assistant can do, and a ledger of
 * example questions that fill the composer when tapped.
 */
@Composable
private fun ChatIntro(onSuggestion: (String) -> Unit) {
    val suggestions =
        listOf(
            stringResource(R.string.chat_suggestion_today),
            stringResource(R.string.chat_suggestion_protein),
            stringResource(R.string.chat_suggestion_dinner),
            stringResource(R.string.chat_suggestion_log),
        )
    Column(modifier = Modifier.fillMaxWidth().padding(top = 8.dp, bottom = 8.dp)) {
        Text(
            stringResource(R.string.chat_empty_title),
            style = Ledger.type.title,
            color = Ledger.colors.ink,
            modifier = Modifier.semantics { heading() },
        )
        Spacer(Modifier.height(6.dp))
        Text(stringResource(R.string.chat_empty_text), style = Ledger.type.bodyDense, color = Ledger.colors.secondary)
        Spacer(Modifier.height(Dimens.CardGap))
        SectionHeader(title = stringResource(R.string.chat_suggestions_title))
        suggestions.forEach { suggestion ->
            LedgerRow(
                label = suggestion,
                onClick = { onSuggestion(suggestion) },
                minHeight = Dimens.TouchTarget,
                trailing = {
                    Icon(
                        Icons.AutoMirrored.Filled.ArrowForward,
                        contentDescription = null,
                        tint = Ledger.colors.tertiary,
                        modifier = Modifier.size(16.dp),
                    )
                },
            )
        }
    }
}

/**
 * What the assistant sends where, shown until the user has seen it: a raised block with the
 * policy link and an acknowledgement.
 */
@Composable
fun ChatPrivacyNotice(
    onSeen: () -> Unit,
    onPrivacyPolicy: () -> Unit,
    modifier: Modifier = Modifier,
) {
    LedgerNotice(
        title = stringResource(R.string.chat_privacy_title),
        text = stringResource(R.string.chat_privacy_text),
        modifier = modifier,
    ) {
        LinkAction(stringResource(R.string.settings_privacy_policy), onPrivacyPolicy, modifier = Modifier.weight(1f))
        PrimaryButton(onClick = onSeen) { Text(stringResource(R.string.chat_privacy_ok), maxLines = 1) }
    }
}

/** Problems a resend with the same id can fix; the others need a new chat or a changed message. */
fun ChatSendProblem.retryable(): Boolean =
    this != ChatSendProblem.CONVERSATION_TOO_LONG &&
        this != ChatSendProblem.CONVERSATION_GONE &&
        this != ChatSendProblem.INVALID &&
        this != ChatSendProblem.INVALID_IMAGE &&
        this != ChatSendProblem.UPLOAD_QUOTA

@StringRes
fun ChatSendProblem.message(): Int =
    when (this) {
        ChatSendProblem.OFFLINE -> R.string.chat_problem_offline
        ChatSendProblem.NETWORK -> R.string.chat_problem_network
        ChatSendProblem.SIGNED_OUT -> R.string.chat_problem_signed_out
        ChatSendProblem.UNAVAILABLE -> R.string.chat_problem_unavailable
        ChatSendProblem.BUDGET_EXHAUSTED -> R.string.chat_problem_budget
        ChatSendProblem.DAILY_LIMIT -> R.string.chat_problem_daily_limit
        ChatSendProblem.RATE_LIMITED -> R.string.chat_problem_rate_limited
        ChatSendProblem.CONVERSATION_TOO_LONG -> R.string.chat_problem_too_long
        ChatSendProblem.RUN_ACTIVE -> R.string.chat_problem_run_active
        ChatSendProblem.QUEUE_FULL -> R.string.chat_problem_queue_full
        ChatSendProblem.MESSAGE_ID_CONFLICT -> R.string.chat_problem_unknown
        ChatSendProblem.UPLOAD_QUOTA -> R.string.chat_problem_upload_quota
        ChatSendProblem.INVALID_IMAGE -> R.string.chat_problem_invalid_image
        ChatSendProblem.INVALID -> R.string.chat_problem_invalid
        ChatSendProblem.CONVERSATION_GONE -> R.string.chat_problem_gone
        ChatSendProblem.UNKNOWN -> R.string.chat_problem_unknown
    }

@StringRes
fun ChatHold.message(): Int =
    when (this) {
        ChatHold.STOPPED -> R.string.chat_held_stopped
        ChatHold.UNAVAILABLE -> R.string.chat_problem_unavailable
        ChatHold.BUDGET_EXHAUSTED -> R.string.chat_problem_budget
        ChatHold.CONVERSATION_TOO_LONG -> R.string.chat_problem_too_long
        ChatHold.OTHER -> R.string.chat_not_sent
    }

@StringRes
fun ChatBlock.message(): Int =
    when (this) {
        ChatBlock.NOT_CONFIGURED -> R.string.chat_blocked_not_configured
        ChatBlock.DISABLED -> R.string.chat_blocked_disabled
        ChatBlock.NO_ACCESS -> R.string.chat_blocked_no_access
        ChatBlock.USER_BUDGET -> R.string.chat_blocked_user_budget
        ChatBlock.GLOBAL_BUDGET -> R.string.chat_blocked_global_budget
        ChatBlock.OTHER -> R.string.chat_blocked_other
    }

@StringRes
fun ChatRunOutcome.message(): Int =
    when (this) {
        ChatRunOutcome.CUT_OFF -> R.string.chat_outcome_cut_off
        ChatRunOutcome.STEP_LIMIT -> R.string.chat_outcome_step_limit
        ChatRunOutcome.INCOMPLETE -> R.string.chat_outcome_incomplete
        ChatRunOutcome.UNAVAILABLE -> R.string.chat_outcome_unavailable
        ChatRunOutcome.BUDGET_EXHAUSTED -> R.string.chat_outcome_budget
        ChatRunOutcome.REFUSAL -> R.string.chat_outcome_refusal
        ChatRunOutcome.CONVERSATION_TOO_LONG -> R.string.chat_outcome_too_long
        ChatRunOutcome.ERROR -> R.string.chat_outcome_error
        ChatRunOutcome.STOPPED -> R.string.chat_outcome_stopped
        ChatRunOutcome.CONFIRMATION_EXPIRED -> R.string.chat_outcome_expired
        ChatRunOutcome.INTERRUPTED -> R.string.chat_outcome_interrupted
    }
