package com.bissbilanz.android.ui.screens

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Warning
import androidx.compose.material3.*
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavController
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.components.AppTopBar
import com.bissbilanz.android.ui.components.EmptyState
import com.bissbilanz.android.ui.components.HairlineRule
import com.bissbilanz.android.ui.components.HeaderIconAction
import com.bissbilanz.android.ui.components.LedgerNotice
import com.bissbilanz.android.ui.components.LedgerRow
import com.bissbilanz.android.ui.components.LinkAction
import com.bissbilanz.android.ui.components.LoadingScreen
import com.bissbilanz.android.ui.components.NoticeTone
import com.bissbilanz.android.ui.components.SectionHeader
import com.bissbilanz.android.ui.components.SettingCaption
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.sync.ParkReason
import com.bissbilanz.sync.QueuedRequest
import com.bissbilanz.sync.SyncManager
import com.bissbilanz.sync.SyncOperation
import com.bissbilanz.sync.SyncQueue
import com.bissbilanz.training.TrainingKind
import kotlinx.coroutines.launch
import org.koin.compose.koinInject

/**
 * The offline sync queue — every local change still waiting to upload, with its
 * kind, age and retry count, plus a manual retry. Mirrors the iOS PendingSyncView
 * reached from the "N changes waiting to sync" row in Settings.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PendingSyncScreen(navController: NavController) {
    val syncQueue: SyncQueue = koinInject()
    val syncManager: SyncManager = koinInject()
    val syncState by syncManager.state.collectAsStateWithLifecycle()
    val scope = rememberCoroutineScope()

    var pending by remember { mutableStateOf<List<QueuedRequest>?>(null) }

    // Re-read whenever the queue drains or something new is enqueued, so the
    // list tracks the same state the sync manager reports.
    LaunchedEffect(syncState.pendingCount, syncState.failedCount, syncState.isSyncing) {
        pending = syncQueue.all()
    }
    val parked = pending.orEmpty().filter { it.failedAt != null }
    val waiting = pending.orEmpty().filter { it.failedAt == null }

    val scrollBehavior = TopAppBarDefaults.pinnedScrollBehavior()

    Scaffold(
        modifier = Modifier.nestedScroll(scrollBehavior.nestedScrollConnection),
        topBar = {
            AppTopBar(
                scrollBehavior = scrollBehavior,
                title = stringResource(R.string.pending_sync_title),
                onBack = { navController.popBackStack() },
                actions = {
                    if (waiting.isNotEmpty()) {
                        HeaderIconAction(
                            icon = Icons.Default.Refresh,
                            contentDescription = stringResource(R.string.pending_sync_retry_now),
                            onClick = { scope.launch { syncManager.syncPendingQueue() } },
                            enabled = !syncState.isSyncing,
                        )
                    }
                },
            )
        },
    ) { padding ->
        if (pending == null) {
            Box(modifier = Modifier.fillMaxSize().padding(padding)) {
                LoadingScreen()
            }
        } else if (pending.isNullOrEmpty()) {
            Box(modifier = Modifier.fillMaxSize().padding(padding)) {
                EmptyState(
                    stringResource(R.string.pending_sync_empty) + "\n" + stringResource(R.string.pending_sync_empty_detail),
                    Icons.Default.CheckCircle,
                )
            }
        } else {
            LazyColumn(
                modifier = Modifier.fillMaxSize().padding(padding),
                contentPadding =
                    PaddingValues(
                        start = Dimens.ScreenPadding,
                        end = Dimens.ScreenPadding,
                        top = 8.dp,
                        bottom = Dimens.ScreenPadding,
                    ),
            ) {
                syncState.errors.lastOrNull()?.let { error ->
                    item(key = "error") {
                        LedgerNotice(
                            text = error,
                            icon = Icons.Default.Warning,
                            tone = NoticeTone.Problem,
                            modifier = Modifier.padding(bottom = Dimens.CardGap),
                        )
                    }
                }

                if (parked.isNotEmpty()) {
                    item(key = "parked-header") {
                        Column {
                            SectionHeader(stringResource(R.string.pending_sync_parked_title), value = parked.size.toString())
                            SettingCaption(
                                stringResource(R.string.pending_sync_parked_detail),
                                Modifier.padding(top = 10.dp, bottom = 4.dp),
                            )
                        }
                    }
                    itemsIndexed(parked, key = { _, request -> "parked-${request.id}" }) { index, request ->
                        Column(modifier = Modifier.fillMaxWidth().padding(top = 10.dp)) {
                            Text(
                                stringResource(labelFor(request.operation)),
                                style = Ledger.type.bodyDense,
                                color = Ledger.colors.ink,
                            )
                            request.failureReason?.let { reason ->
                                Text(
                                    stringResource(R.string.pending_sync_parked_reason, parkedReasonText(reason)),
                                    style = Ledger.type.label,
                                    color = Ledger.colors.destructive,
                                    modifier = Modifier.padding(top = 2.dp),
                                )
                            }
                            Row(horizontalArrangement = Arrangement.spacedBy(24.dp)) {
                                LinkAction(
                                    stringResource(R.string.pending_sync_retry),
                                    { scope.launch { syncManager.retryParked(request.id) } },
                                    enabled = !syncState.isSyncing,
                                )
                                LinkAction(
                                    stringResource(R.string.pending_sync_discard),
                                    { scope.launch { syncManager.discardParked(request.id) } },
                                    color = Ledger.colors.destructive,
                                )
                            }
                            if (index != parked.lastIndex) HairlineRule()
                        }
                    }
                    item(key = "parked-gap") { Spacer(modifier = Modifier.height(Dimens.CardGap + 8.dp)) }
                }

                if (waiting.isNotEmpty()) {
                    item(key = "waiting-header") {
                        SectionHeader(stringResource(R.string.pending_sync_waiting_title), value = waiting.size.toString())
                    }
                    itemsIndexed(waiting, key = { _, request -> request.id }) { index, request ->
                        LedgerRow(
                            label = stringResource(labelFor(request.operation)),
                            value =
                                if (request.retryCount > 0) {
                                    stringResource(R.string.pending_sync_retry_count, request.retryCount)
                                } else {
                                    null
                                },
                            valueStyle = Ledger.type.label,
                            valueColor = Ledger.colors.warning,
                            minHeight = Dimens.RowHeight + 4.dp,
                            divider = index != waiting.lastIndex,
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun parkedReasonText(reason: String): String =
    when {
        reason == ParkReason.BARCODE_IN_USE -> stringResource(R.string.pending_sync_barcode_in_use)
        reason.startsWith(ParkReason.BARCODE_IN_USE_BY_PREFIX) ->
            stringResource(R.string.pending_sync_barcode_in_use_by, reason.removePrefix(ParkReason.BARCODE_IN_USE_BY_PREFIX))
        reason == ParkReason.CONFLICT -> stringResource(R.string.pending_sync_conflict_generic)
        reason == ParkReason.NOT_SUPPORTED -> stringResource(R.string.pending_sync_not_supported)
        else -> reason
    }

private fun labelFor(op: SyncOperation): Int =
    when (op) {
        is SyncOperation.CreateEntry -> R.string.sync_create_entry
        is SyncOperation.UpdateEntry -> R.string.sync_update_entry
        is SyncOperation.DeleteEntry -> R.string.sync_delete_entry
        is SyncOperation.CreateFood -> R.string.sync_create_food
        is SyncOperation.UpdateFood -> R.string.sync_update_food
        is SyncOperation.PatchFood -> R.string.sync_update_food
        is SyncOperation.DeleteFood -> R.string.sync_delete_food
        is SyncOperation.ToggleFavorite -> R.string.sync_toggle_favorite
        is SyncOperation.CreateRecipe -> R.string.sync_create_recipe
        is SyncOperation.UpdateRecipe -> R.string.sync_update_recipe
        is SyncOperation.DeleteRecipe -> R.string.sync_delete_recipe
        is SyncOperation.CreateSleep -> R.string.sync_create_sleep
        is SyncOperation.UpdateSleep -> R.string.sync_update_sleep
        is SyncOperation.DeleteSleep -> R.string.sync_delete_sleep
        is SyncOperation.LogSupplement -> R.string.sync_log_supplement
        is SyncOperation.SetGoals -> R.string.sync_set_goals
        is SyncOperation.UpsertPlannedMeal,
        is SyncOperation.UpdatePlannedMeal,
        is SyncOperation.DeletePlannedMeal,
        -> R.string.sync_meal_plan
        is SyncOperation.UpsertShoppingItem,
        is SyncOperation.UpdateShoppingItem,
        is SyncOperation.DeleteShoppingItem,
        is SyncOperation.SetShoppingPref,
        -> R.string.sync_shopping_list
        is SyncOperation.UpsertTraining -> if (op.kind == TrainingKind.EXERCISE) R.string.sync_save_exercise else R.string.sync_save_workout
        is SyncOperation.DeleteTraining -> R.string.sync_delete_workout
        else -> R.string.sync_generic_change
    }
