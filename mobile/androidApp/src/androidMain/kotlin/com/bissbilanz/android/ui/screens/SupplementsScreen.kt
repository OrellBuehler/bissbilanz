package com.bissbilanz.android.ui.screens

import androidx.compose.animation.Crossfade
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.DateRange
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material3.*
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavController
import androidx.navigation.compose.currentBackStackEntryAsState
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.R
import com.bissbilanz.android.navigation.NAV_KEY_EDIT_SUPPLEMENT_ID
import com.bissbilanz.android.sync.RefreshManager
import com.bissbilanz.android.ui.components.AppCard
import com.bissbilanz.android.ui.components.AppCardDefaults
import com.bissbilanz.android.ui.components.AppProgressBar
import com.bissbilanz.android.ui.components.AppSnackbarHost
import com.bissbilanz.android.ui.components.AppTopBar
import com.bissbilanz.android.ui.components.EmptyState
import com.bissbilanz.android.ui.components.LedgerFab
import com.bissbilanz.android.ui.components.LoadingScreen
import com.bissbilanz.android.ui.components.PullToRefreshWrapper
import com.bissbilanz.android.ui.components.SupplementEditSheet
import com.bissbilanz.android.ui.components.scheduleDisplayName
import com.bissbilanz.android.ui.components.timeOfDayDisplayName
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.GentleSpring
import com.bissbilanz.android.ui.theme.Motion
import com.bissbilanz.android.ui.theme.rememberHaptic
import com.bissbilanz.model.Supplement
import com.bissbilanz.repository.SupplementRepository
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.datetime.TimeZone
import kotlinx.datetime.todayIn
import org.koin.compose.koinInject
import kotlin.time.Clock

// Single-ingredient supplements show the backing food's dosage label
// (e.g. "1000 IU"); multi-ingredient show an ingredient count summary.
@Composable
private fun dosageSummary(supplement: Supplement): String {
    val ings = supplement.ingredients
    return when {
        ings.isEmpty() -> ""
        ings.size == 1 -> ings[0].food.ingredientsText ?: ""
        else -> stringResource(R.string.supplements_ingredient_count, ings.size)
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SupplementsScreen(
    navController: NavController,
    showBack: Boolean = false,
) {
    val supplementRepo: SupplementRepository = koinInject()
    val refreshManager: RefreshManager = koinInject()
    val errorReporter: ErrorReporter = koinInject()
    val supplementsFlow = remember(supplementRepo) { supplementRepo.supplements() }
    // Null until the local list has been read, so "not loaded yet" is not mistaken for "none".
    val loadedSupplements by supplementsFlow.collectAsStateWithLifecycle<List<Supplement>?>(null)
    val supplements = loadedSupplements.orEmpty()
    var isLoading by remember { mutableStateOf(true) }
    val scope = rememberCoroutineScope()
    val snackbarHostState = remember { SnackbarHostState() }
    val haptic = rememberHaptic()
    val today = Clock.System.todayIn(TimeZone.currentSystemDefault()).toString()
    var takenIds by remember { mutableStateOf(setOf<String>()) }
    var pendingIds by remember { mutableStateOf(setOf<String>()) }
    var showCreateSheet by rememberSaveable { mutableStateOf(false) }
    var editingSupplementId by rememberSaveable { mutableStateOf<String?>(null) }
    val loadFailedMessage = stringResource(R.string.supplements_load_failed)
    val updateFailedMessage = stringResource(R.string.supplements_update_failed)

    // The Reminders screen deep-links here to edit a specific supplement's reminder
    // times, the same savedStateHandle relay the barcode scanner uses for its own
    // "create food from this barcode" handoff.
    val navBackStackEntry by navController.currentBackStackEntryAsState()
    LaunchedEffect(navBackStackEntry) {
        val id = navBackStackEntry?.savedStateHandle?.remove<String>(NAV_KEY_EDIT_SUPPLEMENT_ID)
        if (id != null) editingSupplementId = id
    }

    LaunchedEffect(Unit) {
        // The local checklist first, so a revisit shows the ticks at once instead of
        // all supplements as untaken until the server answers.
        try {
            takenIds = withContext(Dispatchers.IO) { supplementRepo.cachedChecklist(today) }.map { it.supplementId }.toSet()
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            errorReporter.captureException(e)
        }
        val refreshFailed =
            try {
                supplementRepo.refresh()
                false
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                errorReporter.captureException(e)
                true
            }
        // The checklist must still come from the local logs when offline, otherwise every
        // supplement shows as untaken and ticking it logs a duplicate.
        try {
            val logs =
                if (refreshFailed) {
                    withContext(Dispatchers.IO) { supplementRepo.cachedChecklist(today) }
                } else {
                    supplementRepo.getChecklist(today)
                }
            takenIds = logs.map { it.supplementId }.toSet()
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            errorReporter.captureException(e)
        }
        isLoading = false
        if (refreshFailed) snackbarHostState.showSnackbar(loadFailedMessage)
    }

    val scrollBehavior = TopAppBarDefaults.pinnedScrollBehavior()

    Scaffold(
        modifier = Modifier.nestedScroll(scrollBehavior.nestedScrollConnection),
        topBar = {
            AppTopBar(
                scrollBehavior = scrollBehavior,
                title = stringResource(R.string.chart_supplements),
                onBack = if (showBack) ({ navController.popBackStack() }) else null,
                actions = {
                    IconButton(onClick = { navController.navigate("supplement-history") }) {
                        Icon(Icons.Default.DateRange, stringResource(R.string.calendar_title))
                    }
                },
            )
        },
        floatingActionButton = {
            LedgerFab(onClick = {
                haptic(HapticFeedbackType.LongPress)
                showCreateSheet = true
            }) {
                Icon(Icons.Default.Add, stringResource(R.string.supplements_add))
            }
        },
        snackbarHost = { AppSnackbarHost(snackbarHostState) },
    ) { padding ->
        if (showCreateSheet) {
            SupplementEditSheet(
                supplementId = null,
                onDismiss = { showCreateSheet = false },
                onSaved = { showCreateSheet = false },
            )
        }

        if (editingSupplementId != null) {
            SupplementEditSheet(
                supplementId = editingSupplementId,
                onDismiss = { editingSupplementId = null },
                onSaved = { editingSupplementId = null },
            )
        }

        PullToRefreshWrapper(
            onRefresh = {
                refreshManager.refreshAll()
                try {
                    takenIds = supplementRepo.getChecklist(today).map { it.supplementId }.toSet()
                } catch (e: Exception) {
                    if (e is kotlinx.coroutines.CancellationException) throw e
                    errorReporter.captureException(e)
                }
            },
            modifier = Modifier.fillMaxSize().padding(padding),
        ) {
            val showSpinner = loadedSupplements == null || (supplements.isEmpty() && isLoading)
            Crossfade(targetState = showSpinner, label = "supplements") { loading ->
                if (loading) {
                    LoadingScreen()
                } else if (supplements.isEmpty()) {
                    EmptyState(stringResource(R.string.supplements_empty))
                } else {
                    val activeSupplements = supplements.filter { it.isActive }

                    LazyColumn(
                        modifier = Modifier.fillMaxSize(),
                        verticalArrangement = Arrangement.spacedBy(8.dp),
                        contentPadding =
                            PaddingValues(
                                start = Dimens.ScreenPadding,
                                top = Dimens.ListGap,
                                end = Dimens.ScreenPadding,
                                bottom = Dimens.FabClearance,
                            ),
                    ) {
                        item {
                            Text(
                                stringResource(R.string.supplements_today_checklist),
                                style = MaterialTheme.typography.titleMedium,
                                fontWeight = FontWeight.SemiBold,
                            )
                            Text(
                                stringResource(R.string.supplements_taken_count, takenIds.size, activeSupplements.size),
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                            Spacer(modifier = Modifier.height(4.dp))
                            if (activeSupplements.isNotEmpty()) {
                                val animatedProgress by animateFloatAsState(
                                    targetValue = takenIds.size.toFloat() / activeSupplements.size.toFloat(),
                                    animationSpec = GentleSpring,
                                    label = "supp-progress",
                                )
                                AppProgressBar(
                                    progress = animatedProgress,
                                    color = MaterialTheme.colorScheme.tertiary,
                                )
                            }
                            Spacer(modifier = Modifier.height(8.dp))
                        }

                        items(activeSupplements, key = { it.id }) { supplement ->
                            val isTaken = takenIds.contains(supplement.id)
                            SupplementChecklistItem(
                                supplement = supplement,
                                isTaken = isTaken,
                                onEdit = { editingSupplementId = supplement.id },
                                modifier = Modifier.animateItem(),
                                onToggle = toggle@{
                                    if (supplement.id in pendingIds) return@toggle
                                    pendingIds = pendingIds + supplement.id
                                    haptic(HapticFeedbackType.LongPress)
                                    takenIds =
                                        if (isTaken) takenIds - supplement.id else takenIds + supplement.id
                                    scope.launch {
                                        try {
                                            if (isTaken) {
                                                supplementRepo.unlogSupplement(supplement.id, today)
                                            } else {
                                                supplementRepo.logSupplement(supplement.id, today)
                                            }
                                        } catch (e: Exception) {
                                            if (e is kotlinx.coroutines.CancellationException) throw e
                                            takenIds =
                                                if (isTaken) takenIds + supplement.id else takenIds - supplement.id
                                            errorReporter.captureException(e)
                                            pendingIds = pendingIds - supplement.id
                                            snackbarHostState.showSnackbar(updateFailedMessage)
                                        }
                                        pendingIds = pendingIds - supplement.id
                                    }
                                },
                            )
                        }

                        val inactiveSupplements = supplements.filter { !it.isActive }
                        if (inactiveSupplements.isNotEmpty()) {
                            item {
                                Spacer(modifier = Modifier.height(16.dp))
                                Text(
                                    stringResource(R.string.supplements_inactive),
                                    style = MaterialTheme.typography.titleSmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                            items(inactiveSupplements, key = { it.id }) { supplement ->
                                AppCard(
                                    modifier = Modifier.fillMaxWidth().animateItem(),
                                    colors =
                                        AppCardDefaults.colors(
                                            containerColor =
                                                MaterialTheme.colorScheme.surfaceVariant
                                                    .copy(alpha = 0.5f),
                                        ),
                                ) {
                                    ListItem(
                                        colors = ListItemDefaults.colors(containerColor = Color.Transparent),
                                        headlineContent = {
                                            Text(supplement.name, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                        },
                                        supportingContent = {
                                            Text(
                                                dosageSummary(supplement),
                                                color = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.6f),
                                            )
                                        },
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun SupplementChecklistItem(
    supplement: Supplement,
    isTaken: Boolean,
    onToggle: () -> Unit,
    onEdit: (() -> Unit)? = null,
    modifier: Modifier = Modifier,
) {
    val defaultCardColor = AppCardDefaults.colors().containerColor
    val cardColor by animateColorAsState(
        targetValue = if (isTaken) MaterialTheme.colorScheme.tertiary.copy(alpha = 0.15f) else defaultCardColor,
        animationSpec = spring(dampingRatio = Motion.SNAP_DAMPING, stiffness = Motion.SNAP_STIFFNESS),
        label = "supp-card",
    )
    AppCard(
        modifier = modifier.fillMaxWidth(),
        onClick = onToggle,
        colors = AppCardDefaults.colors(containerColor = cardColor),
    ) {
        ListItem(
            colors = ListItemDefaults.colors(containerColor = Color.Transparent),
            headlineContent = {
                Text(
                    supplement.name,
                    fontWeight = FontWeight.Medium,
                    textDecoration = if (isTaken) TextDecoration.LineThrough else TextDecoration.None,
                )
            },
            supportingContent = {
                Column {
                    Text(dosageSummary(supplement))
                    Text(
                        listOfNotNull(
                            scheduleDisplayName(supplement.scheduleType, supplement.scheduleDays),
                            supplement.timeOfDay?.let { timeOfDayDisplayName(it.value) },
                        ).joinToString(" · "),
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    val ings = supplement.ingredients
                    if (ings.size > 1) {
                        Text(
                            ings.joinToString(", ") { ing ->
                                val label = ing.food.ingredientsText
                                if (label.isNullOrBlank()) ing.food.name else "${ing.food.name} $label"
                            },
                            style = MaterialTheme.typography.labelSmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            },
            leadingContent = {
                Checkbox(checked = isTaken, onCheckedChange = { onToggle() })
            },
            trailingContent = {
                Row {
                    onEdit?.let {
                        IconButton(onClick = it) {
                            Icon(
                                Icons.Default.Edit,
                                stringResource(R.string.supplements_edit),
                                modifier =
                                    androidx.compose.ui.Modifier
                                        .size(20.dp),
                            )
                        }
                    }
                    // The slot stays when untaken, so ticking a row does not change its width.
                    Box(modifier = Modifier.size(24.dp).align(Alignment.CenterVertically)) {
                        if (isTaken) {
                            Icon(
                                Icons.Default.Check,
                                stringResource(R.string.supplements_taken),
                                tint = MaterialTheme.colorScheme.tertiary,
                            )
                        }
                    }
                }
            },
        )
    }
}
