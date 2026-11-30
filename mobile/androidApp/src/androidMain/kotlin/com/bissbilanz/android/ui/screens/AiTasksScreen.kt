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
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.MaterialTheme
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
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle
import androidx.navigation.NavController
import coil3.compose.AsyncImage
import com.bissbilanz.android.R
import com.bissbilanz.android.aitasks.AiTaskNotifier
import com.bissbilanz.android.aitasks.AiTaskUploadStatus
import com.bissbilanz.android.aitasks.AiTaskUploadWorker
import com.bissbilanz.android.aitasks.QueuedAiTaskUpload
import com.bissbilanz.android.ui.components.AiMealSheet
import com.bissbilanz.android.ui.components.AiTaskImageViewer
import com.bissbilanz.android.ui.components.AiTaskThread
import com.bissbilanz.android.ui.components.AppCard
import com.bissbilanz.android.ui.components.AppCardDefaults
import com.bissbilanz.android.ui.components.AppSnackbarHost
import com.bissbilanz.android.ui.components.AppTopBar
import com.bissbilanz.android.ui.components.ClaudeProposalCard
import com.bissbilanz.android.ui.components.EmptyState
import com.bissbilanz.android.ui.components.FoodImage
import com.bissbilanz.android.ui.components.LedgerSegmentedButton
import com.bissbilanz.android.ui.components.LoadingScreen
import com.bissbilanz.android.ui.components.PullToRefreshWrapper
import com.bissbilanz.android.ui.components.formatTimeOfDay
import com.bissbilanz.android.ui.components.mealTypeDisplayName
import com.bissbilanz.android.ui.theme.Dimens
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
import java.io.File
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
    val queuedUploads by viewModel.queuedUploads.collectAsStateWithLifecycle()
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
        AlertDialog(
            onDismissRequest = { taskToDelete = null },
            title = { Text(stringResource(R.string.ai_tasks_delete)) },
            text = { Text(stringResource(R.string.ai_tasks_delete_confirm)) },
            confirmButton = {
                TextButton(
                    onClick = {
                        viewModel.delete(task.id)
                        taskToDelete = null
                    },
                    colors = ButtonDefaults.textButtonColors(contentColor = MaterialTheme.colorScheme.error),
                ) { Text(stringResource(R.string.action_delete)) }
            },
            dismissButton = {
                TextButton(onClick = { taskToDelete = null }) {
                    Text(stringResource(R.string.dialog_cancel))
                }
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
            SingleChoiceSegmentedButtonRow(
                modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
            ) {
                filters.forEachIndexed { index, (filter, label) ->
                    LedgerSegmentedButton(
                        selected = selectedFilter == filter,
                        onClick = { viewModel.selectFilter(filter) },
                        index = index,
                        count = filters.size,
                    ) {
                        Text(label, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                }
            }

            PullToRefreshWrapper(
                onRefresh = { viewModel.refresh() },
                modifier = Modifier.fillMaxSize(),
            ) {
                Crossfade(targetState = isLoading, label = "ai-tasks") { loading ->
                    if (loading) {
                        LoadingScreen()
                    } else if (tasks.isEmpty() && queuedUploads.isEmpty()) {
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
                            verticalArrangement = Arrangement.spacedBy(8.dp),
                            contentPadding =
                                PaddingValues(
                                    start = Dimens.ScreenPadding,
                                    top = Dimens.ListGap,
                                    end = Dimens.ScreenPadding,
                                    bottom = Dimens.ScreenPadding,
                                ),
                        ) {
                            items(queuedUploads, key = { "upload-${it.id}" }) { upload ->
                                QueuedUploadCard(
                                    upload = upload,
                                    onRetry = { AiTaskUploadWorker.retry(context, upload.id) },
                                    onDiscard = { AiTaskUploadWorker.discard(context, upload.id) },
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
            onSaved = {
                taskToEdit = null
                scope.launch { snackbarHostState.showSnackbar(taskUpdatedMessage) }
            },
        )
    }
}

/**
 * A meal still on its way to the server, or one that ran out of retries and can
 * be sent again without re-entering anything — WorkManager keeps the photos and
 * description in [AiTaskUploadQueue] rather than deleting them. Mirrors iOS's
 * PendingUploadRow.
 */
@Composable
private fun QueuedUploadCard(
    upload: QueuedAiTaskUpload,
    onRetry: () -> Unit,
    onDiscard: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val failed = upload.status == AiTaskUploadStatus.FAILED
    AppCard(modifier = modifier.fillMaxWidth()) {
        Column(modifier = Modifier.fillMaxWidth().padding(16.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                upload.photoPaths.firstOrNull()?.let { path ->
                    AsyncImage(
                        model = File(path),
                        contentDescription = null,
                        modifier = Modifier.size(Dimens.ThumbCard).clip(MaterialTheme.shapes.small),
                        contentScale = ContentScale.Crop,
                    )
                    Spacer(modifier = Modifier.width(12.dp))
                }
                Column(modifier = Modifier.weight(1f)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        if (failed) {
                            Icon(
                                Icons.Default.Warning,
                                contentDescription = null,
                                tint = MaterialTheme.colorScheme.error,
                                modifier = Modifier.size(16.dp),
                            )
                            Text(
                                stringResource(R.string.ai_tasks_upload_failed_title),
                                style = MaterialTheme.typography.labelMedium,
                                color = MaterialTheme.colorScheme.error,
                            )
                        } else {
                            CircularProgressIndicator(modifier = Modifier.size(14.dp), strokeWidth = 2.dp)
                            Text(
                                stringResource(R.string.ai_task_upload_sending),
                                style = MaterialTheme.typography.labelMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    }
                    val description = upload.description
                    Text(
                        if (!description.isNullOrBlank()) {
                            description
                        } else if (upload.photoPaths.size > 1) {
                            stringResource(R.string.ai_tasks_photos_only, upload.photoPaths.size)
                        } else {
                            stringResource(R.string.ai_tasks_photo_only)
                        },
                        style = MaterialTheme.typography.bodyMedium,
                    )
                    if (failed) {
                        upload.lastError?.let {
                            Text(
                                it,
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    }
                }
            }
            Row(
                modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
                horizontalArrangement = Arrangement.End,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (failed && upload.retryable) {
                    TextButton(onClick = onRetry) { Text(stringResource(R.string.action_retry)) }
                }
                TextButton(onClick = onDiscard) { Text(stringResource(R.string.action_discard)) }
            }
        }
    }
}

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
    AppCard(
        modifier = modifier.fillMaxWidth(),
        colors =
            if (isUnread) {
                AppCardDefaults.colors(containerColor = MaterialTheme.colorScheme.secondaryContainer)
            } else {
                AppCardDefaults.colors()
            },
    ) {
        Column(modifier = Modifier.fillMaxWidth().padding(16.dp)) {
            // Every photo of the meal, in a row — not just the first with a "+N"
            // badge — so the user can check any of them against what the
            // assistant read without leaving the list. Tapping one opens it
            // full screen.
            if (task.photoUrls.isNotEmpty()) {
                LazyRow(
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    modifier = Modifier.padding(bottom = 8.dp),
                ) {
                    items(task.photoUrls.size) { index ->
                        FoodImage(
                            imageUrl = task.photoUrls[index],
                            contentDescription =
                                stringResource(R.string.ai_tasks_photo_index, index + 1, task.photoUrls.size),
                            modifier =
                                Modifier
                                    .size(64.dp)
                                    .clip(RoundedCornerShape(8.dp))
                                    .clickable { onOpenPhoto(index) },
                            contentScale = ContentScale.Crop,
                        )
                    }
                }
            }

            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(modifier = Modifier.weight(1f)) {
                    val mealLabel = task.mealType?.let { mealTypeDisplayName(it) }
                    Text(
                        buildString {
                            append(formatIsoDate(task.date))
                            task.eatenAt?.let { append(" · ").append(formatEatenTime(it)) }
                            mealLabel?.let { append(" · ").append(it) }
                        },
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    val description = task.description
                    if (description.isNullOrBlank()) {
                        if (task.photoUrls.isNotEmpty()) {
                            Text(
                                if (task.photoUrls.size > 1) {
                                    stringResource(R.string.ai_tasks_photos_only, task.photoUrls.size)
                                } else {
                                    stringResource(R.string.ai_tasks_photo_only)
                                },
                                style = MaterialTheme.typography.bodyMedium,
                                fontStyle = FontStyle.Italic,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    } else {
                        Text(description, style = MaterialTheme.typography.bodyMedium)
                    }
                }
                if (isUnread) {
                    Badge { Text(stringResource(R.string.ai_tasks_unread)) }
                    Spacer(modifier = Modifier.width(4.dp))
                }
                // Only a task still awaiting the assistant can be edited — one it has
                // already resolved is a record of what happened, not a draft.
                if (task.status == AiTask.Status.pending) {
                    IconButton(onClick = onEdit) {
                        Icon(
                            Icons.Default.Edit,
                            stringResource(R.string.ai_tasks_edit),
                            tint = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
                IconButton(onClick = onDelete) {
                    Icon(
                        Icons.Default.Delete,
                        stringResource(R.string.ai_tasks_delete),
                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }

            // The assistant's own words. On a dismissal this is the whole point of the
            // screen — it says why the meal was not logged — so it gets a real surface
            // rather than a muted caption.
            task.resultSummary?.takeIf { it.isNotBlank() }?.let { summary ->
                Spacer(modifier = Modifier.height(8.dp))
                Surface(
                    color = MaterialTheme.colorScheme.surfaceVariant,
                    shape = MaterialTheme.shapes.small,
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Column(modifier = Modifier.padding(12.dp)) {
                        Text(
                            stringResource(R.string.ai_tasks_agent_comment),
                            style = MaterialTheme.typography.labelSmall,
                            fontWeight = FontWeight.Medium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        Spacer(modifier = Modifier.height(4.dp))
                        Text(summary, style = MaterialTheme.typography.bodySmall)
                    }
                }
            }

            // Pending tasks handed to Claude show where its run stands; a ready suggestion
            // opens as a review card instead of waiting for the assistant.
            val claudeState = task.claudeTaskState()
            if (claudeState != null) {
                Spacer(modifier = Modifier.height(8.dp))
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    Icon(
                        Icons.Default.AutoAwesome,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.primary,
                        modifier = Modifier.size(16.dp),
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
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                val proposal = task.claudeProcessing?.proposal
                if (claudeState == ClaudeTaskState.PROPOSED && proposal != null) {
                    Spacer(modifier = Modifier.height(8.dp))
                    ClaudeProposalCard(
                        proposal = proposal,
                        busy = proposalBusy,
                        onLog = onAcceptProposal,
                        onDiscard = onDiscardProposal,
                    )
                }
            }

            // Who resolved this. The kind can still be set on a task that was reopened to
            // pending (it names the last resolver), so only a task that has left pending
            // gets the line, alongside the assistant's comment above, never before it.
            // Mirrors the web AiTaskCard's own label.
            if (task.status != AiTask.Status.pending) {
                task.resolver()?.let { resolver ->
                    Spacer(modifier = Modifier.height(4.dp))
                    Text(
                        stringResource(
                            when (resolver) {
                                TaskResolver.CLAUDE -> R.string.ai_tasks_processed_by_claude
                                TaskResolver.ASSISTANT -> R.string.ai_tasks_processed_by_assistant
                                TaskResolver.ON_DEVICE -> R.string.ai_tasks_processed_by_on_device
                                TaskResolver.PRIVATE_CLOUD -> R.string.ai_tasks_processed_by_private_cloud
                            },
                        ),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }

            if (thread != null) {
                Spacer(modifier = Modifier.height(8.dp))
                AiTaskThread(
                    thread = thread,
                    draft = replyDraft,
                    newReplyIds = newReplyIds,
                    onTextChange = onReplyTextChange,
                    onSend = onSendReply,
                    onAnswerVisible = onAnswerVisible,
                    viewportHeight = viewportHeight,
                )
            }
        }
    }
}

/** The task's eaten instant as a local short time-of-day, e.g. "12:30". */
private fun formatEatenTime(iso: String): String {
    val local =
        runCatching { Instant.parse(iso).toLocalDateTime(TimeZone.currentSystemDefault()) }.getOrNull()
            ?: return ""
    return formatTimeOfDay(local.hour, local.minute)
}
