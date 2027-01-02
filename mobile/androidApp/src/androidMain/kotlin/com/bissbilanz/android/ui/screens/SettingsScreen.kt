package com.bissbilanz.android.ui.screens

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavController
import com.bissbilanz.android.R
import com.bissbilanz.android.appfunctions.AppFunctionsAccess
import com.bissbilanz.android.bulk.formatCount
import com.bissbilanz.android.health.HealthConnectService
import com.bissbilanz.android.navigation.LocalBarRoutes
import com.bissbilanz.android.navigation.NavTabPrefs
import com.bissbilanz.android.navigation.NavTabs
import com.bissbilanz.android.outbox.Outbox
import com.bissbilanz.android.sync.AccountDowngradeController
import com.bissbilanz.android.tips.TipStore
import com.bissbilanz.android.ui.components.AppSnackbarHost
import com.bissbilanz.android.ui.components.AppTopBar
import com.bissbilanz.android.ui.components.ChatApprovalsSheet
import com.bissbilanz.android.ui.components.DialogAction
import com.bissbilanz.android.ui.components.DialogActionTone
import com.bissbilanz.android.ui.components.LedgerAlertDialog
import com.bissbilanz.android.ui.components.PullToRefreshWrapper
import com.bissbilanz.android.ui.components.ServerSheet
import com.bissbilanz.android.ui.components.SettingNavRow
import com.bissbilanz.android.ui.components.SettingsSection
import com.bissbilanz.android.ui.components.chatApprovalsStatus
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.rememberHaptic
import com.bissbilanz.android.ui.util.rememberPreference
import com.bissbilanz.android.ui.viewmodels.SettingsViewModel
import com.bissbilanz.android.ui.viewmodels.UiMessageSnackbar
import com.bissbilanz.auth.AuthManager
import com.bissbilanz.auth.AuthState
import com.bissbilanz.chat.ChatApprovals
import com.bissbilanz.foodpackage.BulkUploadCounts
import com.bissbilanz.foodpackage.BulkUploadStore
import com.bissbilanz.mode.AppMode
import com.bissbilanz.server.ServerConfig
import com.bissbilanz.server.ServerUrl
import com.bissbilanz.sync.SyncManager
import kotlinx.coroutines.launch
import org.koin.androidx.compose.koinViewModel
import org.koin.compose.koinInject

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SettingsScreen(navController: NavController) {
    val viewModel: SettingsViewModel = koinViewModel()
    val authManager: AuthManager = koinInject()
    val syncManager: SyncManager = koinInject()
    val healthConnect: HealthConnectService = koinInject()
    val healthAvailable = remember { healthConnect.isAvailable() }
    val appFunctionsAccess: AppFunctionsAccess = koinInject()
    val appFunctionsAvailable = remember { appFunctionsAccess.available }
    val syncState by syncManager.state.collectAsStateWithLifecycle()
    val bulkStore: BulkUploadStore = koinInject()
    val bulkCounts by remember(bulkStore) { bulkStore.countsFlow() }
        .collectAsStateWithLifecycle(initialValue = BulkUploadCounts(0, 0, 0, 0))
    var showUnsyncedSignOutDialog by rememberSaveable { mutableStateOf(false) }
    val pendingSyncCount = syncState.pendingCount + syncState.failedCount
    val outbox: Outbox = koinInject()
    val outboxItems by outbox.items.collectAsStateWithLifecycle()
    val unsentCount = pendingSyncCount.toInt() + outboxItems.size
    val mode by viewModel.mode.collectAsStateWithLifecycle()
    val isLocalMode = mode == AppMode.LOCAL
    val goals by viewModel.goals.collectAsStateWithLifecycle()
    val prefs by viewModel.prefs.collectAsStateWithLifecycle()
    val claudeCapability by viewModel.claudeCapability.collectAsStateWithLifecycle()
    val chatCapability by viewModel.chatCapability.collectAsStateWithLifecycle()
    val customMealTypes by viewModel.customMealTypes.collectAsStateWithLifecycle()
    val snackbarMessage by viewModel.snackbarMessage.collectAsStateWithLifecycle()
    val authState by authManager.authState.collectAsStateWithLifecycle()
    val snackbarHostState = remember { SnackbarHostState() }
    val haptic = rememberHaptic()
    var showMealTypeDialog by rememberSaveable { mutableStateOf(false) }
    var showChatApprovals by rememberSaveable { mutableStateOf(false) }
    var showDeleteAccountDialog by rememberSaveable { mutableStateOf(false) }
    var showDowngradeDialog by rememberSaveable { mutableStateOf(false) }
    var showSignInDialog by rememberSaveable { mutableStateOf(false) }
    var showMoveSheet by rememberSaveable { mutableStateOf(false) }
    var showServerSheet by rememberSaveable { mutableStateOf(false) }
    var showTrainingTabSheet by rememberSaveable { mutableStateOf(false) }
    val serverConfig: ServerConfig = koinInject()
    val serverUrl by serverConfig.flow.collectAsStateWithLifecycle()
    val serverHost = ServerUrl.hostOf(serverUrl)
    // Only fetched while a sign-in button is on screen.
    val needsSignIn = isLocalMode || (authState !is AuthState.Authenticated && authState !is AuthState.Refreshing)
    var providersRetry by remember { mutableIntStateOf(0) }
    val enabledProviders by produceState(
        if (serverConfig.isCustom) emptyList() else defaultEnabledProviders,
        needsSignIn,
        serverUrl,
        providersRetry,
    ) {
        value = if (serverConfig.isCustom) emptyList() else defaultEnabledProviders
        if (needsSignIn) {
            val fetched = authManager.fetchLoginProviders()
            if (serverConfig.isCustom) value = fetched.orEmpty() else fetched?.let { value = it }
        }
    }
    val downgradeState by viewModel.downgradeState.collectAsStateWithLifecycle()
    val runPurpose by viewModel.runPurpose.collectAsStateWithLifecycle()
    val downgradeRunning = downgradeState.isInProgress
    val signingOut by viewModel.signingOut.collectAsStateWithLifecycle()
    val unsentWorkout by viewModel.unsentWorkout.collectAsStateWithLifecycle()
    var editedNutrients by remember { mutableStateOf<Set<String>?>(null) }
    var nutrientsDirty by remember { mutableStateOf(false) }
    val context = LocalContext.current
    val tipStore: TipStore = koinInject()
    val scope = rememberCoroutineScope()
    val tipsResetMessage = stringResource(R.string.settings_tips_reset_message)
    val tabPrefs = remember(context) { NavTabPrefs(context) }
    val tabConfig by rememberPreference(tabPrefs.prefs) { tabPrefs.read() }
    val barRoutes = LocalBarRoutes.current
    UiMessageSnackbar(snackbarMessage, snackbarHostState, viewModel::clearSnackbar)

    val exportingData by viewModel.exportingData.collectAsStateWithLifecycle()
    val exportedFile by viewModel.exportedFile.collectAsStateWithLifecycle()
    LaunchedEffect(exportedFile) {
        exportedFile?.let { file ->
            com.bissbilanz.android.ui.util
                .shareFile(context, file, "application/zip")
            viewModel.clearExportedFile()
        }
    }

    LaunchedEffect(prefs) {
        if (editedNutrients == null && prefs != null) {
            editedNutrients = prefs!!.visibleNutrients.toSet()
        }
    }

    prefs?.takeIf { showChatApprovals }?.let { p ->
        ChatApprovalsSheet(p, onChange = viewModel::setChatApproval, onDismiss = { showChatApprovals = false })
    }

    if (showMealTypeDialog) {
        AddMealTypeDialog(
            onAdd = { viewModel.addMealType(it) },
            onDismiss = { showMealTypeDialog = false },
        )
    }

    if (showUnsyncedSignOutDialog) {
        LedgerAlertDialog(
            onDismissRequest = { showUnsyncedSignOutDialog = false },
            title = stringResource(if (bulkCounts.unsynced > 0) R.string.bulk_upload_sign_out_title else R.string.unsent_sign_out_title),
            text =
                listOfNotNull(
                    bulkCounts.unsynced
                        .takeIf { it > 0 }
                        ?.let { stringResource(R.string.bulk_upload_sign_out_message, formatCount(it)) },
                    unsentCount.takeIf { it > 0 }?.let { pluralStringResource(R.plurals.unsent_sign_out_message, it, formatCount(it)) },
                ).joinToString(" "),
            dismissButton = {
                DialogAction(
                    stringResource(R.string.dialog_cancel),
                    { showUnsyncedSignOutDialog = false },
                    tone = DialogActionTone.Dismiss,
                )
            },
            confirmButton = {
                DialogAction(
                    stringResource(R.string.bulk_upload_sign_out_confirm),
                    {
                        showUnsyncedSignOutDialog = false
                        viewModel.logout()
                    },
                    tone = DialogActionTone.Destructive,
                )
            },
        )
    }

    if (unsentWorkout) {
        LedgerAlertDialog(
            onDismissRequest = viewModel::keepWorkout,
            title = stringResource(R.string.training_sign_out_title),
            text = stringResource(R.string.training_sign_out_message),
            dismissButton = {
                DialogAction(stringResource(R.string.dialog_cancel), viewModel::keepWorkout, tone = DialogActionTone.Dismiss)
            },
            confirmButton = {
                DialogAction(
                    stringResource(R.string.bulk_upload_sign_out_confirm),
                    { viewModel.logout(discardWorkout = true) },
                    tone = DialogActionTone.Destructive,
                )
            },
        )
    }

    if (showDeleteAccountDialog) {
        DeleteAccountDialog(
            exportingData = exportingData,
            onDowngrade = {
                showDeleteAccountDialog = false
                showDowngradeDialog = true
            },
            onExportData = { viewModel.exportData(context.cacheDir) },
            onConfirmDelete = {
                showDeleteAccountDialog = false
                viewModel.deleteAccount()
            },
            onDismiss = { showDeleteAccountDialog = false },
        )
    }

    if (showSignInDialog) {
        SignInProviderDialog(
            enabledProviders = enabledProviders,
            onSelect = { provider ->
                showSignInDialog = false
                launchLoginFlow(context, authManager, provider)
            },
            onDismiss = { showSignInDialog = false },
        )
    }

    // Kept up while a downgrade runs or has just finished even if the flag was lost: the
    // controller outlives this screen, and Sign out must not be reachable mid-downgrade.
    val downgradeRun = runPurpose == AccountDowngradeController.Purpose.Downgrade
    val moveRun = runPurpose == AccountDowngradeController.Purpose.Move
    if (showDowngradeDialog || (downgradeRun && (downgradeRunning || downgradeState == AccountDowngradeController.State.Done))) {
        DowngradeDialog(
            downgradeState = downgradeState,
            onConfirm = { viewModel.downgradeToLocal() },
            onClose = {
                showDowngradeDialog = false
                viewModel.resetDowngrade()
            },
        )
    }

    if (showMoveSheet || (moveRun && (downgradeRunning || downgradeState == AccountDowngradeController.State.Done))) {
        MoveServerSheet(
            state = if (moveRun) downgradeState else AccountDowngradeController.State.Idle,
            serverHost = serverHost,
            onConfirm = { deleteOldAccount -> viewModel.moveToAnotherServer(deleteOldAccount) },
            onChooseServer = {
                showMoveSheet = false
                viewModel.resetDowngrade()
                showServerSheet = true
            },
            onClose = {
                showMoveSheet = false
                viewModel.resetDowngrade()
            },
        )
    }

    if (showServerSheet) {
        ServerSheet(onDismiss = { showServerSheet = false })
    }

    if (showTrainingTabSheet) {
        TrainingTabSheet(
            tabs = NavTabs.visible(tabConfig.tabs, signedIn = !isLocalMode),
            hasRoom = tabConfig.tabs.size < NavTabs.MAX,
            onAdd = {
                tabPrefs.addTraining()
                showTrainingTabSheet = false
            },
            onReplace = {
                tabPrefs.addTraining(replaced = it)
                showTrainingTabSheet = false
            },
            onDismiss = { showTrainingTabSheet = false },
        )
    }

    val scrollBehavior = TopAppBarDefaults.pinnedScrollBehavior()

    Scaffold(
        modifier = Modifier.nestedScroll(scrollBehavior.nestedScrollConnection),
        topBar = { AppTopBar(stringResource(R.string.settings_title), scrollBehavior) },
        snackbarHost = { AppSnackbarHost(snackbarHostState) },
    ) { padding ->
        PullToRefreshWrapper(
            onRefresh = { viewModel.refreshAll() },
            modifier = Modifier.fillMaxSize().padding(padding),
        ) {
            Column(
                modifier =
                    Modifier
                        .fillMaxSize()
                        .verticalScroll(rememberScrollState())
                        .padding(horizontal = Dimens.ScreenPadding)
                        .padding(top = 8.dp, bottom = Dimens.ScreenPadding),
                verticalArrangement = Arrangement.spacedBy(SettingsSectionGap),
            ) {
                SettingsDestinationSections(
                    navController,
                    barRoutes,
                    isLocalMode,
                    healthAvailable,
                    appFunctions = appFunctionsAccess.takeIf { appFunctionsAvailable },
                    training = prefs?.trainingEnabled == true,
                )

                SettingsSection(stringResource(R.string.settings_daily_goals)) {
                    DailyGoalRows(goals = goals, onSave = { viewModel.setGoals(it) })
                    WaterGoalRow(waterGoalMl = prefs?.waterGoalMl, onUpdate = { viewModel.updateWaterGoal(it) })
                    BiologicalSexRow(prefs = prefs, onSelect = { viewModel.updateBiologicalSex(it) })
                    NutrientReferenceRows(
                        prefs = prefs,
                        onSelectSet = { viewModel.updateNutrientReferenceSet(it) },
                        onPrepareEditor = { viewModel.awaitPreferencesRefresh() },
                        onSaveCustom = { viewModel.saveCustomNutrientReferences(it) },
                    )
                }

                ActivityGoalAdjustmentSection(
                    prefs = prefs,
                    onAdjustmentChange = { viewModel.updateActivityGoalAdjustment(it) },
                    onCreditPercentChange = { viewModel.updateActivityCreditPercent(it) },
                )

                // An older server does not know Training; without an account the phone keeps it.
                if (isLocalMode || prefs?.trainingEnabled != null) {
                    TrainingSettingsSection(
                        prefs = prefs,
                        onEnabledChange = { enabled ->
                            viewModel.updateTrainingEnabled(enabled)
                            when {
                                !enabled -> tabPrefs.removeTraining()
                                NavTabs.TRAINING !in tabPrefs.tabs() -> showTrainingTabSheet = true
                            }
                        },
                        onWidgetChange = { viewModel.updateTrainingWidget(it) },
                        onPromptChange = { viewModel.updateEffortPrompt(it) },
                        onScaleChange = { viewModel.updateEffortScale(it) },
                    )
                }

                if (!isLocalMode) {
                    AiTaskProcessorCard(
                        prefs = prefs,
                        onProcessorChange = { viewModel.updateAiTaskProcessor(it) },
                        onAutoLogChange = { viewModel.updateAiTaskAutoLog(it) },
                        claude = claudeCapability,
                    )
                    prefs?.takeIf { ChatApprovals.configurable(it, chatCapability) }?.let { p ->
                        SettingsSection(stringResource(R.string.chat_title)) {
                            SettingNavRow(
                                stringResource(R.string.chat_approvals_setting),
                                { showChatApprovals = true },
                                supportingText = chatApprovalsStatus(p),
                                divider = false,
                            )
                        }
                    }
                }

                SettingsSection(stringResource(R.string.settings_section_personalization)) {
                    SettingNavRow(stringResource(R.string.dashboard_layout_title), {
                        navController.navigate("dashboard-layout") { launchSingleTop = true }
                    })
                    LanguageRow()
                    AppearanceRow()
                    TodayFigureRow(
                        prefs = prefs,
                        onSelect = { viewModel.updateTodayHeroFigure(it) },
                        divider = prefs != null,
                    )
                    prefs?.let { p ->
                        FavoriteLoggingRow(
                            mode = p.favoriteMealAssignmentMode,
                            onModeChange = { viewModel.updateFavoriteMealAssignmentMode(it) },
                            divider = false,
                        )
                    }
                }

                NavigationTabsSection(
                    tabs = tabConfig.tabs,
                    landing = tabConfig.landing,
                    signedIn = !isLocalMode,
                    onTabsChange = tabPrefs::setTabs,
                    onLandingChange = tabPrefs::setLanding,
                    training = tabConfig.training,
                )

                // Custom meal types (server-only, hidden in Local mode)
                if (!isLocalMode) {
                    CustomMealTypesSection(
                        customMealTypes = customMealTypes,
                        onAddClick = { showMealTypeDialog = true },
                    )
                }

                if (prefs != null) {
                    VisibleNutrientsSection(
                        selected = editedNutrients,
                        dirty = nutrientsDirty,
                        onSelectionChange = {
                            editedNutrients = it
                            nutrientsDirty = true
                        },
                        onSave = {
                            viewModel.updateVisibleNutrients(editedNutrients?.toList() ?: emptyList())
                            nutrientsDirty = false
                        },
                    )
                }

                AccountSection(
                    navController = navController,
                    isLocalMode = isLocalMode,
                    authState = authState,
                    pendingSyncCount = pendingSyncCount,
                    exportingData = exportingData,
                    signOutEnabled = !downgradeRunning && !signingOut,
                    serverHost = serverHost,
                    serverEditable = isLocalMode && serverConfig.canChange,
                    onServer = { showServerSheet = true },
                    onMoveServer = { showMoveSheet = true },
                    onSignIn = {
                        val visible = visibleLoginProviders(enabledProviders)
                        if (visible.isEmpty() && serverConfig.isCustom) providersRetry++
                        if (visible.size == 1) {
                            launchLoginFlow(context, authManager, visible.single().first)
                        } else {
                            showSignInDialog = true
                        }
                    },
                    onExportData = { viewModel.exportData(context.cacheDir) },
                    onSignOut = {
                        // Signing out wipes the device, and imported foods that were never uploaded exist nowhere else.
                        if (bulkCounts.unsynced > 0 || unsentCount > 0) showUnsyncedSignOutDialog = true else viewModel.logout()
                    },
                    onDeleteAccount = { showDeleteAccountDialog = true },
                )

                HelpSection(
                    onShowTipsAgain = {
                        tipStore.resetAll()
                        scope.launch { snackbarHostState.showSnackbar(tipsResetMessage) }
                    },
                )
            }
        }
    }
}

/** The space between two settings groups: a little more than between blocks elsewhere. */
private val SettingsSectionGap = Dimens.CardGap + 8.dp
