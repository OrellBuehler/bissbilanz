package com.bissbilanz.android.ui.screens

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.CloudOff
import androidx.compose.material3.*
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavController
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.components.AppSnackbarHost
import com.bissbilanz.android.ui.components.AppTopBar
import com.bissbilanz.android.ui.components.DialogAction
import com.bissbilanz.android.ui.components.DialogActionTone
import com.bissbilanz.android.ui.components.EmptyState
import com.bissbilanz.android.ui.components.ErrorState
import com.bissbilanz.android.ui.components.HairlineRule
import com.bissbilanz.android.ui.components.LedgerAlertDialog
import com.bissbilanz.android.ui.components.LedgerRow
import com.bissbilanz.android.ui.components.LoadingScreen
import com.bissbilanz.android.ui.components.MergeConfirmDialog
import com.bissbilanz.android.ui.components.PullToRefreshWrapper
import com.bissbilanz.android.ui.components.SectionHeader
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.viewmodels.FoodDuplicatesViewModel
import com.bissbilanz.android.ui.viewmodels.UiMessageSnackbar
import com.bissbilanz.model.FoodDuplicateFood
import com.bissbilanz.model.FoodDuplicateGroup
import com.bissbilanz.model.FoodDuplicateReason
import org.koin.androidx.compose.koinViewModel

/**
 * Candidate duplicate groups across the user's whole food database, mirroring the
 * web's `/foods/duplicates` page. Modelled after [FavoritesScreen]/[RemindersScreen]
 * for the pushed-screen scaffold, loading and empty states.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun FoodDuplicatesScreen(navController: NavController) {
    val viewModel: FoodDuplicatesViewModel = koinViewModel()
    val groups by viewModel.groups.collectAsStateWithLifecycle()
    val isLoading by viewModel.isLoading.collectAsStateWithLifecycle()
    val isMerging by viewModel.isMerging.collectAsStateWithLifecycle()
    val loadFailed by viewModel.loadFailed.collectAsStateWithLifecycle()
    val snackbarMessage by viewModel.snackbarMessage.collectAsStateWithLifecycle()
    val snackbarHostState = remember { SnackbarHostState() }

    var resolvingGroup by remember { mutableStateOf<FoodDuplicateGroup?>(null) }
    var pendingMerge by remember { mutableStateOf<Pair<FoodDuplicateGroup, FoodDuplicateFood>?>(null) }

    UiMessageSnackbar(snackbarMessage, snackbarHostState, viewModel::clearSnackbar)

    resolvingGroup?.let { group ->
        GroupKeeperPickerDialog(
            group = group,
            onDismiss = { resolvingGroup = null },
            onSelected = { keeper ->
                resolvingGroup = null
                pendingMerge = group to keeper
            },
        )
    }

    pendingMerge?.let { (group, keeper) ->
        val sourceCount = group.foods.count { it.id != keeper.id }
        MergeConfirmDialog(
            message = stringResource(R.string.food_duplicates_merge_confirm_message, sourceCount, keeper.name),
            isSubmitting = isMerging,
            onConfirm = {
                viewModel.merge(group, keeper.id)
                pendingMerge = null
            },
            onDismiss = { pendingMerge = null },
        )
    }

    val scrollBehavior = TopAppBarDefaults.pinnedScrollBehavior()

    Scaffold(
        modifier = Modifier.nestedScroll(scrollBehavior.nestedScrollConnection),
        topBar = {
            AppTopBar(
                scrollBehavior = scrollBehavior,
                title = stringResource(R.string.food_duplicates_title),
                onBack = { navController.popBackStack() },
            )
        },
        snackbarHost = { AppSnackbarHost(snackbarHostState) },
    ) { padding ->
        Box(modifier = Modifier.fillMaxSize().padding(padding)) {
            when {
                viewModel.isLocalMode ->
                    EmptyState(
                        message = stringResource(R.string.food_merge_unavailable_offline),
                        icon = Icons.Outlined.CloudOff,
                    )
                isLoading -> LoadingScreen()
                loadFailed ->
                    ErrorState(
                        message = stringResource(R.string.food_duplicates_load_failed),
                        onRetry = { viewModel.load() },
                    )
                groups.isEmpty() ->
                    PullToRefreshWrapper(
                        onRefresh = { viewModel.load() },
                        modifier = Modifier.fillMaxSize(),
                    ) {
                        // Scrollable, or the pull gesture has nothing to grab.
                        LazyColumn(modifier = Modifier.fillMaxSize()) {
                            item {
                                Box(modifier = Modifier.fillParentMaxSize()) {
                                    EmptyState(
                                        message = stringResource(R.string.food_duplicates_empty),
                                        icon = Icons.Outlined.CheckCircle,
                                    )
                                }
                            }
                        }
                    }
                else ->
                    PullToRefreshWrapper(
                        onRefresh = { viewModel.load() },
                        modifier = Modifier.fillMaxSize(),
                    ) {
                        LazyColumn(
                            contentPadding =
                                PaddingValues(
                                    start = Dimens.ScreenPadding,
                                    end = Dimens.ScreenPadding,
                                    top = 8.dp,
                                    bottom = Dimens.ScreenPadding,
                                ),
                            verticalArrangement = Arrangement.spacedBy(Dimens.CardGap + 8.dp),
                        ) {
                            item {
                                Text(
                                    stringResource(R.string.food_duplicates_description),
                                    style = Ledger.type.bodyDense,
                                    color = Ledger.colors.secondary,
                                )
                            }
                            items(groups, key = { it.reason.name + ":" + it.key }) { group ->
                                DuplicateGroup(
                                    group = group,
                                    enabled = !isMerging,
                                    onResolve = { resolvingGroup = group },
                                )
                            }
                        }
                    }
            }
        }
    }
}

/** One group of likely duplicates: why they match as the section header, then the foods. */
@Composable
private fun DuplicateGroup(
    group: FoodDuplicateGroup,
    enabled: Boolean,
    onResolve: () -> Unit,
) {
    Column(modifier = Modifier.fillMaxWidth()) {
        SectionHeader(
            title = reasonLabel(group.reason),
            trailing = {
                Text(
                    stringResource(R.string.food_duplicates_resolve),
                    style = Ledger.type.labelStrong,
                    color = if (enabled) Ledger.colors.accent else Ledger.colors.tertiary,
                    maxLines = 1,
                    modifier = Modifier.clickable(enabled = enabled, role = Role.Button, onClick = onResolve),
                )
            },
        )
        group.foods.forEachIndexed { index, food ->
            LedgerRow(label = food.name, suffix = food.brand, divider = index != group.foods.lastIndex)
        }
    }
}

/**
 * Lets the user pick which food in [group] to keep; the rest become merge sources.
 * The API supports any number of sources, so this works the same whether the group
 * has two foods or twenty — tapping a row immediately picks it as keeper and moves
 * to the confirmation step, the same one-tap-to-act pattern as the ingredient picker
 * in [com.bissbilanz.android.ui.components.RecipeEditSheet].
 */
@Composable
private fun GroupKeeperPickerDialog(
    group: FoodDuplicateGroup,
    onDismiss: () -> Unit,
    onSelected: (FoodDuplicateFood) -> Unit,
) {
    LedgerAlertDialog(
        onDismissRequest = onDismiss,
        title = stringResource(R.string.food_merge_pick_keeper),
        dismissButton = { DialogAction(stringResource(R.string.dialog_cancel), onDismiss, tone = DialogActionTone.Dismiss) },
    ) {
        Column {
            HairlineRule()
            group.foods.forEachIndexed { index, food ->
                LedgerRow(
                    label = food.name,
                    suffix = food.brand,
                    onClick = { onSelected(food) },
                    minHeight = Dimens.TouchTarget + 4.dp,
                    divider = index != group.foods.lastIndex,
                )
            }
        }
    }
}

@Composable
private fun reasonLabel(reason: FoodDuplicateReason): String =
    when (reason) {
        FoodDuplicateReason.barcode -> stringResource(R.string.food_duplicates_reason_barcode)
        FoodDuplicateReason.name_brand -> stringResource(R.string.food_duplicates_reason_name_brand)
        FoodDuplicateReason.similar -> stringResource(R.string.food_duplicates_reason_similar)
    }
