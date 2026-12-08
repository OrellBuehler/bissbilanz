package com.bissbilanz.android.ui.screens

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CloudOff
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.HourglassEmpty
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.repeatOnLifecycle
import androidx.navigation.NavController
import com.bissbilanz.android.R
import com.bissbilanz.android.bulk.formatCount
import com.bissbilanz.android.ui.components.AppSnackbarHost
import com.bissbilanz.android.ui.components.AppTopBar
import com.bissbilanz.android.ui.components.EmptyState
import com.bissbilanz.android.ui.components.ErrorState
import com.bissbilanz.android.ui.components.HairlineRule
import com.bissbilanz.android.ui.components.InlineSpinner
import com.bissbilanz.android.ui.components.LedgerNotice
import com.bissbilanz.android.ui.components.LedgerProgressBar
import com.bissbilanz.android.ui.components.LinkAction
import com.bissbilanz.android.ui.components.LoadingScreen
import com.bissbilanz.android.ui.components.NoticeTone
import com.bissbilanz.android.ui.components.PrimaryButton
import com.bissbilanz.android.ui.components.PullToRefreshWrapper
import com.bissbilanz.android.ui.components.SecondaryButton
import com.bissbilanz.android.ui.components.SettingsSection
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.viewmodels.EnhanceFoodsViewModel
import com.bissbilanz.android.ui.viewmodels.UiMessageSnackbar
import com.bissbilanz.android.util.formatIsoDateTime
import com.bissbilanz.api.generated.model.FoodEnrichmentJob
import com.bissbilanz.api.generated.model.FoodEnrichmentStatusResponse
import org.koin.androidx.compose.koinViewModel
import java.text.NumberFormat

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun EnhanceFoodsScreen(navController: NavController) {
    val viewModel: EnhanceFoodsViewModel = koinViewModel()
    val state by viewModel.state.collectAsStateWithLifecycle()
    val isOnline by viewModel.isOnline.collectAsStateWithLifecycle()
    val snackbarMessage by viewModel.snackbarMessage.collectAsStateWithLifecycle()
    val snackbarHostState = remember { SnackbarHostState() }

    UiMessageSnackbar(snackbarMessage, snackbarHostState, viewModel::clearSnackbar)

    val lifecycleOwner = LocalLifecycleOwner.current
    LaunchedEffect(lifecycleOwner) {
        lifecycleOwner.repeatOnLifecycle(Lifecycle.State.STARTED) { viewModel.pollWhileVisible() }
    }

    val scrollBehavior = TopAppBarDefaults.pinnedScrollBehavior()

    Scaffold(
        modifier = Modifier.nestedScroll(scrollBehavior.nestedScrollConnection),
        topBar = {
            AppTopBar(
                scrollBehavior = scrollBehavior,
                title = stringResource(R.string.enhance_foods_title),
                onBack = { navController.popBackStack() },
            )
        },
        snackbarHost = { AppSnackbarHost(snackbarHostState) },
    ) { padding ->
        Box(modifier = Modifier.fillMaxSize().padding(padding)) {
            val status = state.status
            when {
                viewModel.isLocalMode ->
                    EmptyState(message = stringResource(R.string.enhance_foods_needs_account), icon = Icons.Outlined.CloudOff)
                status == null && !isOnline ->
                    EmptyState(message = stringResource(R.string.enhance_foods_offline), icon = Icons.Outlined.CloudOff)
                status == null && state.loadStalled ->
                    ErrorState(message = stringResource(R.string.enhance_foods_load_failed), onRetry = viewModel::retry)
                status == null -> LoadingScreen()
                else ->
                    PullToRefreshWrapper(onRefresh = { viewModel.refresh() }, modifier = Modifier.fillMaxSize()) {
                        EnhanceFoodsContent(
                            status = status,
                            state = state,
                            isOnline = isOnline,
                            onStart = viewModel::start,
                            onStop = viewModel::stop,
                            onRetry = viewModel::retry,
                        )
                    }
            }
        }
    }
}

@Composable
internal fun EnhanceFoodsContent(
    status: FoodEnrichmentStatusResponse,
    state: EnhanceFoodsViewModel.UiState,
    isOnline: Boolean,
    onStart: () -> Unit,
    onStop: () -> Unit,
    onRetry: () -> Unit,
) {
    Column(
        modifier =
            Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = Dimens.ScreenPadding)
                .padding(top = 8.dp, bottom = Dimens.ScreenPadding),
        verticalArrangement = Arrangement.spacedBy(Dimens.CardGap),
    ) {
        val checksSwiss = status.barcodeCandidates != null || status.swissCandidates != null
        Text(
            stringResource(if (checksSwiss) R.string.enhance_foods_description_swiss else R.string.enhance_foods_description),
            style = Ledger.type.bodyDense,
            color = Ledger.colors.secondary,
        )
        when {
            !isOnline ->
                LedgerNotice(
                    text = stringResource(R.string.enhance_foods_offline),
                    icon = Icons.Outlined.CloudOff,
                    tone = NoticeTone.Warning,
                )
            state.loadStalled ->
                LedgerNotice(
                    text = stringResource(R.string.enhance_foods_load_failed),
                    icon = Icons.Outlined.ErrorOutline,
                    tone = NoticeTone.Problem,
                ) {
                    LinkAction(stringResource(R.string.action_retry), onRetry)
                }
        }
        if (state.rateLimited) {
            LedgerNotice(
                text = stringResource(R.string.enhance_foods_rate_limited),
                icon = Icons.Outlined.HourglassEmpty,
                tone = NoticeTone.Warning,
            )
        }

        val job = state.job
        SettingsSection(stringResource(R.string.ledger_status_title)) {
            if (job != null && state.isActive) {
                ActiveRun(job)
            } else {
                Text(
                    when {
                        status.candidates > 0 -> stringResource(R.string.enhance_foods_candidates, formatCount(status.candidates))
                        checksSwiss -> stringResource(R.string.enhance_foods_all_checked)
                        state.hasBarcodeFoods -> stringResource(R.string.enhance_foods_none)
                        else -> stringResource(R.string.enhance_foods_no_barcodes)
                    },
                    style = Ledger.type.bodyStrong,
                    color = Ledger.colors.ink,
                    modifier = Modifier.padding(vertical = 12.dp),
                )
                job?.let {
                    HairlineRule()
                    LastRun(it)
                }
            }
        }

        if (job != null && state.isActive) {
            SecondaryButton(
                text = stringResource(R.string.enhance_foods_stop),
                onClick = onStop,
                enabled = isOnline && state.canStop,
                large = true,
                modifier = Modifier.fillMaxWidth(),
            )
        } else {
            PrimaryButton(
                onClick = onStart,
                enabled = isOnline && state.canStart,
                large = true,
                modifier = Modifier.fillMaxWidth(),
            ) {
                if (state.busy) {
                    InlineSpinner()
                    Spacer(modifier = Modifier.width(10.dp))
                }
                Text(stringResource(R.string.enhance_foods_start), maxLines = 1)
            }
        }
    }
}

/** The running (or queued) job: progress in words and as a mono percentage over a thin bar. */
@Composable
private fun ActiveRun(job: FoodEnrichmentJob) {
    val progress = if (job.total > 0) (job.processed.toFloat() / job.total).coerceIn(0f, 1f) else 0f
    val queued = job.state == "queued"
    Column(modifier = Modifier.padding(vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Text(
                if (queued) {
                    stringResource(R.string.enhance_foods_queued)
                } else {
                    stringResource(R.string.enhance_foods_progress, formatCount(job.processed), formatCount(job.total))
                },
                style = Ledger.type.bodyStrong,
                color = Ledger.colors.ink,
                modifier = Modifier.weight(1f),
            )
            if (!queued) {
                Text(
                    NumberFormat.getPercentInstance().format(progress),
                    style = Ledger.type.rowValueLarge,
                    color = Ledger.colors.ink,
                    maxLines = 1,
                )
            }
        }
        LedgerProgressBar(progress = if (queued || job.total == 0) null else progress, modifier = Modifier.fillMaxWidth())
        CountsText(job)
        Text(
            stringResource(R.string.enhance_foods_background),
            style = Ledger.type.label,
            color = Ledger.colors.secondary,
        )
    }
}

@Composable
private fun LastRun(job: FoodEnrichmentJob) {
    val date = (job.finishedAt ?: job.startedAt)?.let { formatIsoDateTime(it) }
    val processed = formatCount(job.processed)
    val total = formatCount(job.total)
    Column(modifier = Modifier.padding(vertical = 12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        if (date != null) {
            Text(
                when (job.state) {
                    "cancelled" -> stringResource(R.string.enhance_foods_last_cancelled, date, processed, total)
                    "failed" -> stringResource(R.string.enhance_foods_last_failed, date, processed, total)
                    else -> stringResource(R.string.enhance_foods_last_completed, date, processed)
                },
                style = Ledger.type.bodyDense,
                color = if (job.state == "failed") Ledger.colors.destructive else Ledger.colors.ink,
            )
        }
        CountsText(job)
    }
}

@Composable
private fun CountsText(job: FoodEnrichmentJob) {
    Text(
        stringResource(R.string.enhance_foods_counts, formatCount(job.updated), formatCount(job.notFound), formatCount(job.failed)),
        style = Ledger.type.meta,
        color = Ledger.colors.secondary,
    )
}
