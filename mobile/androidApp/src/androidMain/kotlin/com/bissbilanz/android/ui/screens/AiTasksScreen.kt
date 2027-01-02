package com.bissbilanz.android.ui.screens

import android.Manifest
import android.os.Build
import androidx.activity.compose.LocalActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.Crossfade
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AutoAwesome
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.*
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle
import androidx.navigation.NavController
import com.bissbilanz.android.R
import com.bissbilanz.android.aitasks.AiTaskNotifier
import com.bissbilanz.android.aitasks.WaitingMeal
import com.bissbilanz.android.aitasks.WaitingReply
import com.bissbilanz.android.outbox.OutboxPhase
import com.bissbilanz.android.ui.components.AiMealSheet
import com.bissbilanz.android.ui.components.AiTaskImageViewer
import com.bissbilanz.android.ui.components.AiTaskThread
import com.bissbilanz.android.ui.components.AppSnackbarHost
import com.bissbilanz.android.ui.components.AppTopBar
import com.bissbilanz.android.ui.components.ClaudeProposalCard
import com.bissbilanz.android.ui.components.DialogAction
import com.bissbilanz.android.ui.components.DialogActionTone
import com.bissbilanz.android.ui.components.EmptyState
import com.bissbilanz.android.ui.components.Eyebrow
import com.bissbilanz.android.ui.components.FoodImage
import com.bissbilanz.android.ui.components.HairlineRule
import com.bissbilanz.android.ui.components.HeaderIconAction
import com.bissbilanz.android.ui.components.LedgerAlertDialog
import com.bissbilanz.android.ui.components.LoadingScreen
import com.bissbilanz.android.ui.components.LocalPhotoThumb
import com.bissbilanz.android.ui.components.PullToRefreshWrapper
import com.bissbilanz.android.ui.components.TertiaryButton
import com.bissbilanz.android.ui.components.UnderlineTabs
import com.bissbilanz.android.ui.components.WaitingLine
import com.bissbilanz.android.ui.components.formatTimeOfDay
import com.bissbilanz.android.ui.components.mealTypeDisplayName
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.viewmodels.AiTasksViewModel
import com.bissbilanz.android.ui.viewmodels.ReplyDraft
import com.bissbilanz.android.util.formatIsoDate
import com.bissbilanz.api.generated.model.AiTask
import com.bissbilanz.repository.isUnreadDismissal
import com.bissbilanz.util.ClaudeTaskState
import com.bissbilanz.util.TaskResolver
import com.bissbilanz.util.claudeTaskState
import com.bissbilanz.util.hasUnreadReply
import com.bissbilanz.util.resolver
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.launch
import kotlinx.datetime.TimeZone
import kotlinx.datetime.toLocalDateTime
import org.koin.compose.viewmodel.koinViewModel
import kotlin.time.Instant

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AiTasksScreen(
    navController: NavController,
    showBack: Boolean = false,
) {
    val viewModel: AiTasksViewModel = koinViewModel()
    val context = LocalContext.current
    val tasks by viewModel.visibleTasks.collectAsStateWithLifecycle()
    val waitingMeals by viewModel.waitingMeals.collectAsStateWithLifecycle()
    val waitingReplies by viewModel.waitingReplies.collectAsStateWithLifecycle()
    val changedTaskIds by viewModel.changedTaskIds.collectAsStateWithLifecycle()
    val showsCopy by viewModel.showsCopy.collectAsStateWithLifecycle()
    val selectedFilter by viewModel.filter.collectAsStateWithLifecycle()
    val isLoading by viewModel.isLoading.collectAsStateWithLifecycle()
    val loadFailed by viewModel.loadFailed.collectAsStateWithLifecycle()
    val busyTaskId by viewModel.busyTaskId.collectAsStateWithLifecycle()
    val replyDrafts by viewModel.replyDrafts.collectAsStateWithLifecycle()
    val newReplyIds by viewModel.newReplyIds.collectAsStateWithLifecycle()
    val scope = rememberCoroutineScope()
    val snackbarHostState = remember { SnackbarHostState() }
    val loadFailedMessage = stringResource(R.string.ai_tasks_load_failed)
    val taskUpdatedMessage = stringResource(R.string.ai_tasks_updated)
    val taskUpdateKeptMessage = stringResource(R.string.outbox_change_kept)
    var taskToDelete by remember { mutableStateOf<AiTask?>(null) }
    var taskToEdit by remember { mutableStateOf<AiTask?>(null) }
    var gallery by remember { mutableStateOf<Pair<List<String>, Int>?>(null) }
    var permissionAsked by rememberSaveable { mutableStateOf(false) }
    val visibleAnswers = remember { mutableStateMapOf<String, Boolean>() }

    val filters =
        listOf(
            AiTasksViewModel.Filter.OPEN to stringResource(R.string.ai_tasks_filter_open),
            AiTasksViewModel.Filter.COMPLETED to stringResource(R.string.ai_tasks_filter_completed),
            AiTasksViewModel.Filter.DISMISSED to stringResource(R.string.ai_tasks_filter_dismissed),
        )

    // Asked at the moment of intent, matching how supplement reminders do it: the
    // unread state still shows in this list without the permission, only the
    // out-of-app notification is missing.
    val permissionLauncher =
        rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { }
    LaunchedEffect(loadFailed) {
        if (loadFailed) snackbarHostState.showSnackbar(loadFailedMessage)
    }
    val resources = LocalContext.current.resources
    LaunchedEffect(Unit) {
        viewModel.messages.collect { snackbarHostState.showSnackbar(resources.getString(it)) }
    }

    val lifecycleOwner = LocalLifecycleOwner.current
    LaunchedEffect(lifecycleOwner) {
        lifecycleOwner.repeatOnLifecycle(Lifecycle.State.STARTED) { viewModel.whileScreenVisible() }
    }

    // Opening the list is what marks the outcomes as read — posting a notification does
    // not, so the user's other devices still get to tell them. Every visit counts: as a
    // tab the screen comes back to the same view model. A rotation is not a new visit.
    val activity = LocalActivity.current
    LaunchedEffect(lifecycleOwner) {
        lifecycleOwner.repeatOnLifecycle(Lifecycle.State.STARTED) {
            viewModel.onShown()
            try {
                awaitCancellation()
            } finally {
                if (activity?.isChangingConfigurations != true) viewModel.onHidden()
            }
        }
    }

    LaunchedEffect(Unit) {
        if (!permissionAsked &&
            Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            !AiTaskNotifier.hasPermission(context)
        ) {
            permissionAsked = true
            permissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
    }

    taskToDelete?.let { task ->
        LedgerAlertDialog(
            onDismissRequest = { taskToDelete = null },
            title = stringResource(R.string.ai_tasks_delete),
            text = stringResource(R.string.ai_tasks_delete_confirm),
            confirmButton = {
                DialogAction(
                    stringResource(R.string.action_delete),
                    onClick = {
                        viewModel.delete(task.id)
                        taskToDelete = null
                    },
                    tone = DialogActionTone.Destructive,
                )
            },
            dismissButton = {
                DialogAction(stringResource(R.string.dialog_cancel), { taskToDelete = null }, tone = DialogActionTone.Dismiss)
            },
        )
    }

    val scrollBehavior = TopAppBarDefaults.pinnedScrollBehavior()

    Scaffold(
        modifier = Modifier.nestedScroll(scrollBehavior.nestedScrollConnection),
        topBar = {
            AppTopBar(
                scrollBehavior = scrollBehavior,
                title = stringResource(R.string.ai_tasks_title),
                onBack = if (showBack) ({ navController.popBackStack() }) else null,
            )
        },
        snackbarHost = { AppSnackbarHost(snackbarHostState) },
    ) { padding ->
        Column(modifier = Modifier.fillMaxSize().padding(padding)) {
            UnderlineTabs(
                tabs = filters.map { it.second },
                selectedIndex = filters.indexOfFirst { it.first == selectedFilter }.coerceAtLeast(0),
                onSelect = { viewModel.selectFilter(filters[it].first) },
                modifier = Modifier.padding(horizontal = Dimens.ScreenPadding).padding(top = 4.dp),
            )

            PullToRefreshWrapper(
                onRefresh = { viewModel.refresh() },
                modifier = Modifier.fillMaxSize(),
            ) {
                Crossfade(targetState = isLoading, label = "ai-tasks") { loading ->
                    if (loading) {
                        LoadingScreen()
                    } else if (tasks.isEmpty() && waitingMeals.isEmpty()) {
                        EmptyState(stringResource(selectedFilter.emptyMessage), Icons.Default.AutoAwesome)
                    } else {
                        val listState = rememberLazyListState()
                        LaunchedEffect(lifecycleOwner) {
                            lifecycleOwner.repeatOnLifecycle(Lifecycle.State.RESUMED) {
                                viewModel.markDisplayedRepliesRead(
                                    snapshotFlow {
                                        val covered = taskToDelete != null || taskToEdit != null || gallery != null
                                        if (covered) emptySet() else visibleAnswers.filterValues { it }.keys.toSet()
                                    },
                                )
                            }
                        }
                        LazyColumn(
                            state = listState,
                            modifier = Modifier.fillMaxSize(),
                            contentPadding =
                                PaddingValues(
                                    start = Dimens.ScreenPadding,
                                    top = 4.dp,
                                    end = Dimens.ScreenPadding,
                                    bottom = Dimens.ScreenPadding,
                                ),
                        ) {
                            if (showsCopy) {
                                item(key = "copy") {
                                    Text(
                                        stringResource(R.string.outbox_saved_copy),
                                        style = Ledger.type.label,
                                        color = Ledger.colors.secondary,
                                        modifier = Modifier.padding(top = 12.dp).animateItem(),
                                    )
                                }
                            }
                            items(waitingMeals, key = { "waiting-${it.id}" }) { meal ->
                                WaitingMealRow(
                                    meal = meal,
                                    onRetry = { viewModel.retryMeal(meal.id) },
                                    onDiscard = { viewModel.discardMeal(meal.id) },
                                    modifier = Modifier.animateItem(),
                                )
                            }
                            items(tasks, key = { it.id }) { task ->
                                AiTaskListItem(
                                    task = task,
                                    onDelete = { taskToDelete = task },
                                    onEdit = { taskToEdit = task },
                                    proposalBusy = busyTaskId == task.id,
                                    onAcceptProposal = { viewModel.acceptProposal(task.id, it) },
                                    onDiscardProposal = { viewModel.discardProposal(task.id) },
                                    replyDraft = replyDrafts[task.id] ?: ReplyDraft(),
                                    newReplyIds = newReplyIds,
                                    waitingReply = waitingReplies[task.id],
                                    onEditReply = { viewModel.editReply(task.id) },
                                    changeWaits = task.id in changedTaskIds,
                                    onReplyTextChange = { viewModel.updateReplyText(task.id, it) },
                                    onSendReply = { viewModel.sendReply(task.id) },
                                    onAnswerVisible = { id, visible ->
                                        if (visibleAnswers[id] != visible) visibleAnswers[id] = visible
                                    },
                                    onOpenPhoto = { gallery = task.photoUrls to it },
                                    viewportHeight = { listState.layoutInfo.viewportSize.height },
                                    modifier = Modifier.animateItem(),
                                )
                            }
                        }
                    }
                }
            }
        }
    }

    gallery?.let { (urls, index) ->
        AiTaskImageViewer(
            imageUrls = urls,
            initialIndex = index,
            onDismiss = { gallery = null },
        )
    }

    taskToEdit?.let { task ->
        AiMealSheet(
            date = task.date,
            task = task,
            onDismiss = { taskToEdit = null },
            onSaved = { sent ->
                taskToEdit = null
                scope.launch { snackbarHostState.showSnackbar(if (sent) taskUpdatedMessage else taskUpdateKeptMessage) }
            },
        )
    }
}

/**
 * A meal the server does not have yet: on its way, waiting until the server can be reached, or
 * refused and the user's to send again. The photos and the description stay on the device until
 * then. Mirrors iOS's PendingUploadRow. A ledger row: photo, state, description, then the actions.
 */
@Composable
internal fun WaitingMealRow(
    meal: WaitingMeal,
    onRetry: () -> Unit,
    onDiscard: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val refused = meal.phase == OutboxPhase.REFUSED
    Column(modifier = modifier.fillMaxWidth()) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(top = 16.dp),
            verticalAlignment = Alignment.Top,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            meal.photos.firstOrNull()?.let { LocalPhotoThumb(it, size = Dimens.ThumbCard.value.toInt()) }
            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                when (meal.phase) {
                    OutboxPhase.REFUSED ->
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            Icon(
                                Icons.Default.Warning,
                                contentDescription = null,
                                tint = Ledger.colors.destructive,
                                modifier = Modifier.size(14.dp),
                            )
                            Text(
                                stringResource(R.string.ai_tasks_upload_failed_title),
                                style = Ledger.type.labelMedium,
                                color = Ledger.colors.destructive,
                            )
                        }
                    OutboxPhase.SENDING ->
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            CircularProgressIndicator(
                                modifier = Modifier.size(12.dp),
                                strokeWidth = 1.5.dp,
                                color = Ledger.colors.secondary,
                            )
                            Text(
                                stringResource(R.string.ai_task_upload_sending),
                                style = Ledger.type.labelMedium,
                                color = Ledger.colors.secondary,
                            )
                        }
                    OutboxPhase.WAITING -> WaitingLine()
                }
                val description = meal.description
                Text(
                    if (!description.isNullOrBlank()) {
                        description
                    } else if (meal.photos.size > 1) {
                        stringResource(R.string.ai_tasks_photos_only, meal.photos.size)
                    } else {
                        stringResource(R.string.ai_tasks_photo_only)
                    },
                    style = Ledger.type.body,
                    color = if (description.isNullOrBlank()) Ledger.colors.secondary else Ledger.colors.ink,
                )
                if (meal.phase != OutboxPhase.SENDING) {
                    Text(
                        stringResource(if (refused) R.string.ai_task_refused_hint else R.string.outbox_waiting_hint),
                        style = Ledger.type.label,
                        color = Ledger.colors.secondary,
                    )
                }
            }
        }
        Row(
            modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp),
            horizontalArrangement = Arrangement.End,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (refused) {
                TertiaryButton(stringResource(R.string.action_retry), onClick = onRetry)
            }
            TertiaryButton(stringResource(R.string.action_discard), onClick = onDiscard, color = Ledger.colors.secondary)
        }
        HairlineRule()
    }
}

/**
 * One AI task as a ledger group: an eyebrow with its day, time and meal (and "New" in the
 * accent colour when there is something unread), the description, the photos, what the
 * assistant said, Claude's state or suggestion, who resolved it, then the reply thread.
 */
@Composable
private fun AiTaskListItem(
    task: AiTask,
    onDelete: () -> Unit,
    onEdit: () -> Unit,
    proposalBusy: Boolean,
    onAcceptProposal: (itemIds: List<String>) -> Unit,
    onDiscardProposal: () -> Unit,
    replyDraft: ReplyDraft,
    newReplyIds: Set<String>,
    waitingReply: WaitingReply?,
    onEditReply: () -> Unit,
    changeWaits: Boolean,
    onReplyTextChange: (String) -> Unit,
    onSendReply: () -> Unit,
    onAnswerVisible: (messageId: String, visible: Boolean) -> Unit,
    onOpenPhoto: (index: Int) -> Unit,
    viewportHeight: () -> Int,
    modifier: Modifier = Modifier,
) {
    val thread = task.claudeThread
    val isUnread =
        task.isUnreadDismissal() ||
            task.hasUnreadReply() ||
            thread?.messages.orEmpty().any { it.id in newReplyIds }
    Column(modifier = modifier.fillMaxWidth()) {
        Row(modifier = Modifier.fillMaxWidth().padding(top = 12.dp), verticalAlignment = Alignment.Top) {
            Column(modifier = Modifier.weight(1f).padding(top = 10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    val mealLabel = task.mealType?.let { mealTypeDisplayName(it) }
                    Eyebrow(
                        buildString {
                            append(formatIsoDate(task.date))
                            task.eatenAt?.let { append(" · ").append(formatEatenTime(it)) }
                            mealLabel?.let { append(" · ").append(it) }
                        },
                        modifier = Modifier.weight(1f, fill = false),
                    )
                    if (isUnread) {
                        Text(stringResource(R.string.ai_tasks_unread), style = Ledger.type.labelStrong, color = Ledger.colors.accent)
                    }
                }
                val description = task.description
                if (description.isNullOrBlank()) {
                    if (task.photoUrls.isNotEmpty()) {
                        Text(
                            if (task.photoUrls.size > 1) {
                                stringResource(R.string.ai_tasks_photos_only, task.photoUrls.size)
                            } else {
                                stringResource(R.string.ai_tasks_photo_only)
                            },
                            style = Ledger.type.body,
                            color = Ledger.colors.secondary,
                        )
                    }
                } else {
                    Text(description, style = Ledger.type.body, color = Ledger.colors.ink)
                }
            }
            // Only a task still awaiting the assistant can be edited — one it has
            // already resolved is a record of what happened, not a draft.
            if (task.status == AiTask.Status.pending) {
                HeaderIconAction(Icons.Default.Edit, stringResource(R.string.ai_tasks_edit), onEdit, tint = Ledger.colors.secondary)
            }
            HeaderIconAction(Icons.Default.Delete, stringResource(R.string.ai_tasks_delete), onDelete, tint = Ledger.colors.secondary)
        }

        if (changeWaits) WaitingLine(Modifier.padding(top = 10.dp))

        // Every photo of the meal, in a row — not just the first with a "+N"
        // badge — so the user can check any of them against what the
        // assistant read without leaving the list. Tapping one opens it
        // full screen.
        if (task.photoUrls.isNotEmpty()) {
            LazyRow(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier.padding(top = 10.dp),
            ) {
                items(task.photoUrls.size) { index ->
                    FoodImage(
                        imageUrl = task.photoUrls[index],
                        contentDescription =
                            stringResource(R.string.ai_tasks_photo_index, index + 1, task.photoUrls.size),
                        modifier =
                            Modifier
                                .size(64.dp)
                                .clip(RoundedCornerShape(Dimens.ControlRadius))
                                .clickable { onOpenPhoto(index) },
                        contentScale = ContentScale.Crop,
                    )
                }
            }
        }

        // The assistant's own words. On a dismissal this is the whole point of the
        // screen — it says why the meal was not logged — so it is set in ink like an
        // answer in the chat, under its own eyebrow, not as a muted caption.
        task.resultSummary?.takeIf { it.isNotBlank() }?.let { summary ->
            Column(modifier = Modifier.padding(top = 14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Eyebrow(stringResource(R.string.ai_tasks_agent_comment))
                Text(summary, style = Ledger.type.bodyDense, color = Ledger.colors.ink)
            }
        }

        // Pending tasks handed to Claude show where its run stands; a ready suggestion
        // opens as a review group instead of waiting for the assistant.
        val claudeState = task.claudeTaskState()
        if (claudeState != null) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                modifier = Modifier.padding(top = 12.dp),
            ) {
                Icon(
                    Icons.Default.AutoAwesome,
                    contentDescription = null,
                    tint = Ledger.colors.secondary,
                    modifier = Modifier.size(14.dp),
                )
                Text(
                    stringResource(
                        when (claudeState) {
                            ClaudeTaskState.QUEUED -> R.string.ai_tasks_claude_state_queued
                            ClaudeTaskState.RUNNING -> R.string.ai_tasks_claude_state_running
                            ClaudeTaskState.RETRYING -> R.string.ai_tasks_claude_state_retrying
                            ClaudeTaskState.PROPOSED -> R.string.ai_tasks_claude_state_proposed
                            ClaudeTaskState.BLOCKED -> R.string.ai_tasks_claude_state_blocked
                        },
                    ),
                    style = Ledger.type.labelMedium,
                    color = Ledger.colors.secondary,
                )
            }
            val proposal = task.claudeProcessing?.proposal
            if (claudeState == ClaudeTaskState.PROPOSED && proposal != null) {
                ClaudeProposalCard(
                    proposal = proposal,
                    busy = proposalBusy,
                    onLog = onAcceptProposal,
                    onDiscard = onDiscardProposal,
                    modifier = Modifier.padding(top = 14.dp),
                )
            }
        }

        // Who resolved this. The kind can still be set on a task that was reopened to
        // pending (it names the last resolver), so only a task that has left pending
        // gets the line, alongside the assistant's comment above, never before it.
        // Mirrors the web AiTaskCard's own label.
        if (task.status != AiTask.Status.pending) {
            task.resolver()?.let { resolver ->
                Text(
                    stringResource(
                        when (resolver) {
                            TaskResolver.CLAUDE -> R.string.ai_tasks_processed_by_claude
                            TaskResolver.ASSISTANT -> R.string.ai_tasks_processed_by_assistant
                            TaskResolver.ON_DEVICE -> R.string.ai_tasks_processed_by_on_device
                            TaskResolver.PRIVATE_CLOUD -> R.string.ai_tasks_processed_by_private_cloud
                        },
                    ),
                    style = Ledger.type.label,
                    color = Ledger.colors.secondary,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(top = 10.dp),
                )
            }
        }

        if (thread != null) {
            AiTaskThread(
                thread = thread,
                draft = replyDraft,
                newReplyIds = newReplyIds,
                onTextChange = onReplyTextChange,
                onSend = onSendReply,
                onAnswerVisible = onAnswerVisible,
                viewportHeight = viewportHeight,
                waiting = waitingReply,
                onEditWaiting = onEditReply,
                modifier = Modifier.padding(top = 14.dp),
            )
        }
        Spacer(modifier = Modifier.height(16.dp))
        HairlineRule()
    }
}

/** The task's eaten instant as a local short time-of-day, e.g. "12:30". */
private fun formatEatenTime(iso: String): String {
    val local =
        runCatching { Instant.parse(iso).toLocalDateTime(TimeZone.currentSystemDefault()) }.getOrNull()
            ?: return ""
    return formatTimeOfDay(local.hour, local.minute)
}
