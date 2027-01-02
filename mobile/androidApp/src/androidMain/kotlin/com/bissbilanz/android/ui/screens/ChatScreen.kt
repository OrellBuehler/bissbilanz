package com.bissbilanz.android.ui.screens

import android.os.Build
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.Chat
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.outlined.AddComment
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle
import androidx.navigation.NavController
import com.bissbilanz.android.R
import com.bissbilanz.android.chat.ChatPreferences
import com.bissbilanz.android.navigation.PendingChatDraft
import com.bissbilanz.android.navigation.PendingChatShare
import com.bissbilanz.android.tips.HelpSlugs
import com.bissbilanz.android.tips.openHelp
import com.bissbilanz.android.ui.components.AiTaskImageViewer
import com.bissbilanz.android.ui.components.AppSnackbarHost
import com.bissbilanz.android.ui.components.AppTopBar
import com.bissbilanz.android.ui.components.BackGestureHandler
import com.bissbilanz.android.ui.components.BackGesturePane
import com.bissbilanz.android.ui.components.ChatApprovalsSheet
import com.bissbilanz.android.ui.components.ChatComposer
import com.bissbilanz.android.ui.components.ChatMessageList
import com.bissbilanz.android.ui.components.ChatPrivacyNotice
import com.bissbilanz.android.ui.components.ChatRow
import com.bissbilanz.android.ui.components.ChatSharePickerSheet
import com.bissbilanz.android.ui.components.DialogAction
import com.bissbilanz.android.ui.components.DialogActionTone
import com.bissbilanz.android.ui.components.EmptyState
import com.bissbilanz.android.ui.components.HairlineRule
import com.bissbilanz.android.ui.components.HeaderIconAction
import com.bissbilanz.android.ui.components.LedgerAlertDialog
import com.bissbilanz.android.ui.components.LedgerDropdownMenu
import com.bissbilanz.android.ui.components.LedgerFab
import com.bissbilanz.android.ui.components.LedgerTextField
import com.bissbilanz.android.ui.components.LinkAction
import com.bissbilanz.android.ui.components.LoadingScreen
import com.bissbilanz.android.ui.components.PullToRefreshWrapper
import com.bissbilanz.android.ui.components.SecondaryButton
import com.bissbilanz.android.ui.components.WaitingLine
import com.bissbilanz.android.ui.components.chatRows
import com.bissbilanz.android.ui.components.ledgerMenuItemColors
import com.bissbilanz.android.ui.components.message
import com.bissbilanz.android.ui.components.rememberBackGesture
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.viewmodels.ChatViewModel
import com.bissbilanz.android.ui.viewmodels.SharedChatPhotos
import com.bissbilanz.android.ui.viewmodels.StaleThread
import com.bissbilanz.android.util.formatIsoDateTime
import com.bissbilanz.api.generated.model.ChatConversationListItem
import com.bissbilanz.api.generated.model.ChatRun
import com.bissbilanz.chat.ChatApprovals
import com.bissbilanz.chat.ChatConnection
import com.bissbilanz.chat.ChatFolder
import com.bissbilanz.chat.ChatProblems
import com.bissbilanz.chat.ChatRetry
import com.bissbilanz.chat.ChatStatus
import com.bissbilanz.mode.AppMode
import com.bissbilanz.mode.AppModeManager
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.emptyFlow
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.launch
import org.koin.compose.koinInject
import org.koin.compose.viewmodel.koinViewModel

private const val PRIVACY_URL = "https://bissbilanz.orellbuehler.ch/privacy"

/**
 * The assistant chat: the list of conversations, or the one that is open. Needs an account;
 * in Local mode it only says so, even when reached through a stale link or tab. On the bar, a
 * tap on its own tab ([tabReselections]) goes back to the list as back does.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ChatScreen(
    navController: NavController,
    showBack: Boolean = false,
    tabReselections: Flow<Unit> = emptyFlow(),
) {
    val appModeManager: AppModeManager = koinInject()
    val mode by appModeManager.mode.collectAsStateWithLifecycle()
    if (mode == AppMode.LOCAL) {
        Scaffold(
            topBar = {
                AppTopBar(title = stringResource(R.string.chat_title), onBack = if (showBack) ({ navController.popBackStack() }) else null)
            },
        ) { padding ->
            Box(modifier = Modifier.padding(padding)) {
                EmptyState(stringResource(R.string.chat_requires_account), Icons.AutoMirrored.Filled.Chat)
            }
        }
        return
    }

    val viewModel: ChatViewModel = koinViewModel()
    val chatPrefs: ChatPreferences = koinInject()
    val state by viewModel.state.collectAsStateWithLifecycle()
    val conversations by viewModel.conversations.collectAsStateWithLifecycle()
    val capability by viewModel.capability.collectAsStateWithLifecycle()
    val prefs by viewModel.prefs.collectAsStateWithLifecycle()
    val pending by viewModel.pending.collectAsStateWithLifecycle()
    val draftRevision by viewModel.draftRevision.collectAsStateWithLifecycle()
    val attachments by viewModel.attachments.collectAsStateWithLifecycle()
    val photoRoom by viewModel.photoRoom.collectAsStateWithLifecycle()
    val sharedPhotos by viewModel.sharedPhotos.collectAsStateWithLifecycle()
    val noticeSeen by chatPrefs.noticeSeen.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val uriHandler = LocalUriHandler.current
    val snackbarHostState = remember { SnackbarHostState() }
    val scope = rememberCoroutineScope()
    val copiedMessage = stringResource(R.string.chat_copied)
    val focusRequester = remember { FocusRequester() }
    var showAbout by rememberSaveable { mutableStateOf(false) }
    var showApprovals by rememberSaveable { mutableStateOf(false) }
    var renaming by rememberSaveable { mutableStateOf<String?>(null) }
    var deleting by rememberSaveable { mutableStateOf<String?>(null) }
    var gallery by remember { mutableStateOf<Pair<List<String>, Int>?>(null) }

    val locale = LocalConfiguration.current.locales[0].toLanguageTag()
    SideEffect { viewModel.clientLocale = locale }

    val lifecycleOwner = LocalLifecycleOwner.current
    LaunchedEffect(lifecycleOwner) {
        lifecycleOwner.repeatOnLifecycle(Lifecycle.State.STARTED) { viewModel.whileVisible() }
    }
    val resources = context.resources
    LaunchedEffect(Unit) {
        viewModel.messages.collect { snackbarHostState.showSnackbar(resources.getString(it)) }
    }

    LaunchedEffect(viewModel) {
        PendingChatDraft.text.filterNotNull().collect { text ->
            PendingChatDraft.consume(text)
            viewModel.startNew(text)
        }
    }

    LaunchedEffect(viewModel) {
        PendingChatShare.request.filterNotNull().collect { share ->
            PendingChatShare.consume(share)
            viewModel.receiveSharedPhotos(SharedChatPhotos(share.photos, share.unreadable, share.leftOut))
        }
    }

    val openId = state.openId
    // The field owns its text while the user types (a round trip through a flow drops keys
    // and moves the cursor); it is only re-read when the view model sets the draft itself.
    var draft by remember(openId, draftRevision) {
        val text = viewModel.draftFor(openId)
        mutableStateOf(TextFieldValue(text, TextRange(text.length)))
    }
    val openItem = conversations.orEmpty().firstOrNull { it.id == openId }
    val hasList = conversations.orEmpty().any { it.id != openId || !state.isNew }
    val backToList = rememberBackGesture()
    val canGoBackToList = openId != null && hasList
    BackGestureHandler(backToList, enabled = canGoBackToList, finishBeforeBack = true) { viewModel.close() }
    val currentCanGoBackToList by rememberUpdatedState(canGoBackToList)
    LaunchedEffect(tabReselections) {
        tabReselections.collect { if (currentCanGoBackToList) viewModel.close() }
    }

    Scaffold(
        topBar = {
            AppTopBar(
                title = {
                    Text(
                        if (openId == null) stringResource(R.string.chat_title) else openItem?.title ?: stringResource(R.string.chat_new),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                },
                eyebrow = if (openId != null) stringResource(R.string.chat_title) else null,
                navigationIcon =
                    when {
                        openId != null && hasList -> {
                            {
                                IconButton(onClick = { viewModel.close() }) {
                                    Icon(Icons.AutoMirrored.Filled.ArrowBack, stringResource(R.string.chat_all_chats))
                                }
                            }
                        }
                        showBack -> {
                            {
                                IconButton(onClick = { navController.popBackStack() }) {
                                    Icon(Icons.AutoMirrored.Filled.ArrowBack, stringResource(R.string.action_back))
                                }
                            }
                        }
                        else -> null
                    },
                actions = {
                    val freshChat = state.isNew && pending.none { it.conversationId == openId }
                    // New chat lives in the header: the tab bar's centre "+" already means "log food".
                    if (openId == null || !freshChat) {
                        HeaderIconAction(Icons.Outlined.AddComment, stringResource(R.string.chat_new), { viewModel.startNew() })
                    }
                    ChatOverflowMenu(
                        canEdit = openId != null && !state.isNew,
                        onRename = { renaming = openId },
                        onDelete = { deleting = openId },
                        onApprovals = if (ChatApprovals.configurable(prefs, capability)) ({ showApprovals = true }) else null,
                        onAbout = { showAbout = true },
                    )
                },
            )
        },
        snackbarHost = { AppSnackbarHost(snackbarHostState) },
    ) { padding ->
        Box(modifier = Modifier.fillMaxSize().padding(padding)) {
            val list: @Composable () -> Unit = {
                ConversationList(
                    conversations = conversations,
                    failed = state.listFailed,
                    onOpen = viewModel::open,
                    onRename = { renaming = it },
                    onDelete = { deleting = it },
                    onRefresh = { viewModel.refreshConversations() },
                    unsent = pending.filter { it.accepted == null && !it.sending }.groupBy({ it.conversationId }, { it.problem != null }),
                )
            }
            if (openId == null) {
                list()
            } else {
                val thread = state.thread
                BackGesturePane(backToList, behind = list, modifier = Modifier.fillMaxSize()) {
                    Column(modifier = Modifier.fillMaxSize()) {
                        val block = ChatProblems.block(capability)
                        if (block != null) Banner(stringResource(block.message()), stringResource(R.string.chat_blocked_hint))
                        if (!noticeSeen) {
                            ChatPrivacyNotice(
                                onSeen = chatPrefs::markNoticeSeen,
                                onPrivacyPolicy = { uriHandler.openUri(PRIVACY_URL) },
                                modifier = Modifier.padding(horizontal = Dimens.ScreenPadding, vertical = Dimens.ListGap),
                            )
                        }
                        if (thread != null && state.stale == null && ChatFolder.isFollowed(thread)) {
                            when {
                                state.followFailed ->
                                    Banner(
                                        stringResource(R.string.chat_connection_lost),
                                        null,
                                        actionLabel = stringResource(R.string.action_retry),
                                    ) {
                                        viewModel.retryLoad()
                                    }
                                state.connection == ChatConnection.RECONNECTING -> Banner(stringResource(R.string.chat_reconnecting), null)
                            }
                        }
                        when (state.stale) {
                            StaleThread.COPY -> Banner(stringResource(R.string.outbox_saved_copy), null)
                            StaleThread.NO_COPY -> Banner(stringResource(R.string.chat_no_copy), null)
                            null -> {}
                        }
                        Box(modifier = Modifier.weight(1f)) {
                            when {
                                thread == null && state.threadFailed ->
                                    EmptyState(stringResource(R.string.chat_thread_load_failed), Icons.AutoMirrored.Filled.Chat) {
                                        SecondaryButton(
                                            onClick = { viewModel.retryLoad() },
                                        ) { Text(stringResource(R.string.action_retry), maxLines = 1) }
                                    }
                                thread == null -> LoadingScreen()
                                else -> {
                                    val outbox = pending.filter { it.conversationId == openId && it.accepted == null }
                                    val rows =
                                        remember(thread, outbox) {
                                            chatRows(thread.messages, outbox, thread.activeRun, thread.unansweredRuns, thread.queued)
                                        }
                                    val retryMessageId =
                                        remember(thread, pending, block) {
                                            ChatRetry.target(thread, pending.any { it.conversationId == openId }, block != null)
                                        }
                                    // Keyed so another conversation starts with its own scroll position.
                                    key(openId) {
                                        ConversationView(
                                            rows = rows,
                                            viewModel = viewModel,
                                            stateDeciding = state.deciding,
                                            resending = state.resending,
                                            activeRun = thread.activeRun,
                                            retryMessageId = retryMessageId,
                                            onSuggestion = { suggestion ->
                                                viewModel.setDraft(suggestion)
                                                focusRequester.requestFocus()
                                            },
                                            onOpenPhoto = { urls, index -> gallery = urls to index },
                                            onCopiedFromMenu = {
                                                // From Android 13 the system shows its own confirmation.
                                                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
                                                    scope.launch { snackbarHostState.showSnackbar(copiedMessage) }
                                                }
                                            },
                                        )
                                    }
                                }
                            }
                        }
                        ChatComposer(
                            text = draft,
                            onTextChange = {
                                draft = it
                                viewModel.updateDraft(it.text)
                            },
                            attachments = attachments,
                            photoRoom = photoRoom,
                            onAttach = viewModel::attach,
                            onRemoveAttachment = viewModel::removeAttachment,
                            canSend = viewModel.canSend(draft.text) && thread != null,
                            working = state.activeRunWorking,
                            stopping = state.stopping,
                            enabled = block == null && thread != null,
                            onSend = viewModel::send,
                            onStop = viewModel::stop,
                            focusRequester = focusRequester,
                            queueable = capability?.queue == true,
                            queueFull =
                                block == null &&
                                    thread?.queued.orEmpty().size + pending.count { it.conversationId == openId && it.accepted == null } >=
                                    ChatViewModel.MAX_QUEUED_MESSAGES,
                        )
                    }
                }
            }
        }
    }

    // An empty list never asks: the view model starts a new chat with the photos itself.
    if (sharedPhotos != null && conversations?.isEmpty() != true) {
        ChatSharePickerSheet(
            conversations = conversations,
            failed = state.listFailed,
            onPick = viewModel::addSharedPhotosTo,
            onDismiss = viewModel::dismissSharedPhotos,
        )
    }

    prefs?.takeIf { showApprovals }?.let { p ->
        ChatApprovalsSheet(p, onChange = viewModel::setApproval, onDismiss = { showApprovals = false })
    }

    if (showAbout) {
        LedgerAlertDialog(
            onDismissRequest = { showAbout = false },
            title = stringResource(R.string.chat_privacy_title),
            text = stringResource(R.string.chat_privacy_text),
            body = {
                Column {
                    LinkAction(stringResource(R.string.settings_privacy_policy), { uriHandler.openUri(PRIVACY_URL) })
                    LinkAction(stringResource(R.string.chat_help), { openHelp(context, HelpSlugs.AI_ASSISTANT) })
                }
            },
            confirmButton = {
                DialogAction(stringResource(R.string.chat_privacy_ok), {
                    showAbout = false
                    chatPrefs.markNoticeSeen()
                })
            },
        )
    }

    renaming?.let { id ->
        val current =
            conversations
                .orEmpty()
                .firstOrNull { it.id == id }
                ?.title
                .orEmpty()
        RenameDialog(
            initial = current,
            onDismiss = { renaming = null },
            onSave = { title ->
                viewModel.rename(id, title)
                renaming = null
            },
        )
    }

    deleting?.let { id ->
        LedgerAlertDialog(
            onDismissRequest = { deleting = null },
            title = stringResource(R.string.chat_delete),
            text = stringResource(R.string.chat_delete_confirm),
            confirmButton = {
                DialogAction(
                    stringResource(R.string.action_delete),
                    onClick = {
                        viewModel.delete(id)
                        deleting = null
                    },
                    tone = DialogActionTone.Destructive,
                )
            },
            dismissButton = {
                DialogAction(stringResource(R.string.dialog_cancel), { deleting = null }, tone = DialogActionTone.Dismiss)
            },
        )
    }

    gallery?.let { (urls, index) ->
        AiTaskImageViewer(imageUrls = urls, initialIndex = index, onDismiss = { gallery = null })
    }
}

@Composable
private fun ConversationView(
    rows: List<ChatRow>,
    viewModel: ChatViewModel,
    stateDeciding: Set<String>,
    resending: Set<String>,
    activeRun: ChatRun?,
    retryMessageId: String?,
    onSuggestion: (String) -> Unit,
    onOpenPhoto: (List<String>, Int) -> Unit,
    onCopiedFromMenu: () -> Unit,
) {
    val listState = rememberLazyListState()
    val scope = rememberCoroutineScope()
    val retryPrompt = stringResource(R.string.chat_retry_prompt)
    // Follows new content while the user is at the newest message; scrolling up to read
    // earlier messages stops that until they come back down.
    var stickToNewest by remember { mutableStateOf(true) }
    LaunchedEffect(listState) {
        snapshotFlow { listState.firstVisibleItemIndex == 0 && listState.firstVisibleItemScrollOffset < 48 }
            .collect { atNewest -> if (listState.isScrollInProgress) stickToNewest = atNewest }
    }
    val newestKey = rows.firstOrNull()?.key
    LaunchedEffect(newestKey) {
        if (stickToNewest && rows.isNotEmpty()) listState.animateScrollToItem(0)
    }
    Box(modifier = Modifier.fillMaxSize()) {
        ChatMessageList(
            rows = rows,
            listState = listState,
            activeRun = activeRun,
            deciding = stateDeciding,
            onApprove = viewModel::approve,
            onReject = viewModel::reject,
            onRetry = viewModel::retry,
            onDiscard = viewModel::discard,
            onNewChatFromRun = viewModel::startNewFromRun,
            onNewChatWith = viewModel::startNewWith,
            onOpenPhoto = onOpenPhoto,
            onSuggestion = onSuggestion,
            onCopiedFromMenu = onCopiedFromMenu,
            retryMessageId = retryMessageId,
            onRetryTurn = { viewModel.retryFailedTurn(retryPrompt) },
            resending = resending,
            onResendQueued = viewModel::resendQueued,
            onRemoveQueued = viewModel::removeQueued,
            onNewChatFromQueued = viewModel::startNewFromQueued,
            onEditWaiting = viewModel::editWaiting,
            onRemoveWaiting = viewModel::removeWaiting,
        )
        if (!stickToNewest) {
            LedgerFab(
                onClick = {
                    stickToNewest = true
                    scope.launch { listState.animateScrollToItem(0) }
                },
                modifier = Modifier.align(Alignment.BottomEnd).padding(Dimens.ScreenPadding).size(Dimens.TouchTarget),
            ) {
                Icon(Icons.Default.KeyboardArrowDown, stringResource(R.string.chat_scroll_to_newest), modifier = Modifier.size(22.dp))
            }
        }
    }
}

@Composable
private fun Banner(
    text: String,
    detail: String?,
    actionLabel: String? = null,
    onAction: () -> Unit = {},
) {
    Column(modifier = Modifier.fillMaxWidth()) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            modifier =
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = Dimens.TouchTarget)
                    .padding(start = Dimens.ScreenPadding, end = if (actionLabel != null) 12.dp else Dimens.ScreenPadding)
                    .padding(vertical = 8.dp)
                    .semantics(mergeDescendants = true) { liveRegion = LiveRegionMode.Polite },
        ) {
            Icon(Icons.Default.Info, contentDescription = null, tint = Ledger.colors.secondary, modifier = Modifier.size(16.dp))
            Column(modifier = Modifier.weight(1f).padding(start = 10.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(text, style = Ledger.type.bodyDense, color = Ledger.colors.ink)
                detail?.let { Text(it, style = Ledger.type.label, color = Ledger.colors.secondary) }
            }
            if (actionLabel != null) {
                LinkAction(actionLabel, onAction)
            }
        }
        HairlineRule()
    }
}

@Composable
private fun ChatOverflowMenu(
    canEdit: Boolean,
    onRename: () -> Unit,
    onDelete: () -> Unit,
    onApprovals: (() -> Unit)?,
    onAbout: () -> Unit,
) {
    var open by remember { mutableStateOf(false) }
    Box {
        HeaderIconAction(Icons.Default.MoreVert, stringResource(R.string.chat_more_actions), { open = true })
        LedgerDropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            if (canEdit) {
                DropdownMenuItem(text = { Text(stringResource(R.string.chat_rename)) }, colors = ledgerMenuItemColors(), onClick = {
                    open = false
                    onRename()
                })
                DropdownMenuItem(
                    text = { Text(stringResource(R.string.chat_delete)) },
                    colors = ledgerMenuItemColors().copy(textColor = Ledger.colors.destructive),
                    onClick = {
                        open = false
                        onDelete()
                    },
                )
            }
            onApprovals?.let {
                DropdownMenuItem(text = { Text(stringResource(R.string.chat_approvals)) }, colors = ledgerMenuItemColors(), onClick = {
                    open = false
                    it()
                })
            }
            DropdownMenuItem(text = { Text(stringResource(R.string.chat_about)) }, colors = ledgerMenuItemColors(), onClick = {
                open = false
                onAbout()
            })
        }
    }
}

@Composable
private fun ConversationList(
    conversations: List<ChatConversationListItem>?,
    failed: Boolean,
    onOpen: (String) -> Unit,
    onRename: (String) -> Unit,
    onDelete: (String) -> Unit,
    onRefresh: suspend () -> Unit,
    unsent: Map<String, List<Boolean>>,
) {
    PullToRefreshWrapper(onRefresh = onRefresh, modifier = Modifier.fillMaxSize()) {
        when {
            conversations == null && failed -> EmptyState(stringResource(R.string.chat_list_load_failed), Icons.AutoMirrored.Filled.Chat)
            conversations == null -> LoadingScreen()
            conversations.isEmpty() -> EmptyState(stringResource(R.string.chat_list_empty), Icons.AutoMirrored.Filled.Chat)
            else ->
                LazyColumn(
                    modifier = Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(top = 4.dp, bottom = Dimens.ScreenPadding),
                ) {
                    items(conversations, key = { it.id }) { conversation ->
                        ConversationRow(conversation, onOpen, onRename, onDelete, refused = unsent[conversation.id]?.any { it })
                    }
                }
        }
    }
}

@Composable
private fun ConversationRow(
    conversation: ChatConversationListItem,
    onOpen: (String) -> Unit,
    onRename: (String) -> Unit,
    onDelete: (String) -> Unit,
    /** Whether the server refused a message that is still here; null when none waits. */
    refused: Boolean?,
) {
    val title = conversation.title ?: stringResource(R.string.chat_new)
    val answering = ChatStatus.isActiveRun(conversation.activeRun?.status)
    var open by remember { mutableStateOf(false) }
    Column(modifier = Modifier.fillMaxWidth()) {
        Row(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .clickable { onOpen(conversation.id) }
                    .heightIn(min = Dimens.PickerRowHeight)
                    .padding(start = Dimens.ScreenPadding, end = 12.dp, top = 8.dp, bottom = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text(title, style = Ledger.type.body, color = Ledger.colors.ink, maxLines = 1, overflow = TextOverflow.Ellipsis)
                if (refused == true) {
                    Text(
                        stringResource(R.string.outbox_not_sent),
                        style = Ledger.type.label,
                        color = Ledger.colors.destructive,
                        maxLines = 1,
                    )
                } else if (refused == false) {
                    WaitingLine()
                } else if (answering) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        CircularProgressIndicator(modifier = Modifier.size(10.dp), strokeWidth = 1.5.dp, color = Ledger.colors.accent)
                        Text(
                            stringResource(
                                if (conversation.activeRun?.status == ChatStatus.AWAITING_CONFIRMATION) {
                                    R.string.chat_list_waiting
                                } else {
                                    R.string.chat_list_answering
                                },
                            ),
                            style = Ledger.type.label,
                            color = Ledger.colors.accent,
                            maxLines = 1,
                        )
                    }
                } else {
                    Text(
                        formatIsoDateTime(conversation.lastMessageAt),
                        style = Ledger.type.meta,
                        color = Ledger.colors.secondary,
                        maxLines = 1,
                    )
                }
            }
            Box {
                HeaderIconAction(
                    Icons.Default.MoreVert,
                    stringResource(R.string.chat_actions_for, title),
                    { open = true },
                    tint = Ledger.colors.secondary,
                )
                LedgerDropdownMenu(expanded = open, onDismissRequest = { open = false }) {
                    DropdownMenuItem(text = { Text(stringResource(R.string.chat_rename)) }, colors = ledgerMenuItemColors(), onClick = {
                        open = false
                        onRename(conversation.id)
                    })
                    DropdownMenuItem(
                        text = { Text(stringResource(R.string.chat_delete)) },
                        colors = ledgerMenuItemColors().copy(textColor = Ledger.colors.destructive),
                        onClick = {
                            open = false
                            onDelete(conversation.id)
                        },
                    )
                }
            }
        }
        HairlineRule(modifier = Modifier.padding(horizontal = Dimens.ScreenPadding))
    }
}

@Composable
private fun RenameDialog(
    initial: String,
    onDismiss: () -> Unit,
    onSave: (String) -> Unit,
) {
    var title by rememberSaveable { mutableStateOf(initial) }
    LedgerAlertDialog(
        onDismissRequest = onDismiss,
        title = stringResource(R.string.chat_rename_title),
        body = {
            LedgerTextField(
                value = title,
                onValueChange = { title = it.take(ChatViewModel.MAX_TITLE_CHARS) },
                label = stringResource(R.string.chat_rename_label),
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
                modifier = Modifier.fillMaxWidth(),
            )
        },
        confirmButton = { DialogAction(stringResource(R.string.action_save), { onSave(title) }) },
        dismissButton = { DialogAction(stringResource(R.string.dialog_cancel), onDismiss, tone = DialogActionTone.Dismiss) },
    )
}
