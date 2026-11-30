package com.bissbilanz.android.ui.screens

import android.graphics.BitmapFactory
import android.net.Uri
import android.util.Base64
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowForward
import androidx.compose.material.icons.automirrored.filled.Undo
import androidx.compose.material.icons.filled.SwapHoriz
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.FileOpen
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material3.AssistChip
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.PrimaryTabRow
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Tab
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavController
import com.bissbilanz.android.R
import com.bissbilanz.android.bulk.BulkImportStatus
import com.bissbilanz.android.navigation.IncomingPackageFiles
import com.bissbilanz.android.navigation.PendingPackageImport
import com.bissbilanz.android.ui.components.AppCard
import com.bissbilanz.android.ui.components.AppSnackbarHost
import com.bissbilanz.android.ui.components.AppTopBar
import com.bissbilanz.android.ui.components.ChoiceDropdown
import com.bissbilanz.android.ui.components.FoodImage
import com.bissbilanz.android.ui.components.FoodPickerSheet
import com.bissbilanz.android.ui.components.PrimaryButton
import com.bissbilanz.android.ui.components.SecondaryButton
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.MacroColors
import com.bissbilanz.android.ui.viewmodels.FoodPackageViewModel
import com.bissbilanz.android.ui.viewmodels.UiMessageSnackbar
import com.bissbilanz.api.generated.model.FoodPackageAction
import com.bissbilanz.api.generated.model.FoodPackageConflictNote
import com.bissbilanz.api.generated.model.FoodPackageConflictReason
import com.bissbilanz.api.generated.model.FoodPackageFoodConflict
import com.bissbilanz.api.generated.model.FoodPackageFoodRole
import com.bissbilanz.api.generated.model.FoodPackageNewFoodItem
import com.bissbilanz.api.generated.model.FoodPackageRecipeConflict
import com.bissbilanz.foodpackage.FoodPackageMappingState
import com.bissbilanz.foodpackage.MappedFood
import com.bissbilanz.mode.AppModeManager
import com.bissbilanz.model.Food
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.koin.androidx.compose.koinViewModel
import org.koin.compose.koinInject

/**
 * Review and import a food package someone shared — the Android counterpart of
 * the web's FoodPackageImportDialog. The same file is sent twice (preview, then
 * import with the chosen resolutions), so it is held in the view model.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun FoodPackageImportScreen(navController: NavController) {
    val viewModel: FoodPackageViewModel = koinViewModel()
    val state by viewModel.importState.collectAsStateWithLifecycle()
    val bulkStatus by viewModel.bulkStatus.collectAsStateWithLifecycle()
    val appModeManager: AppModeManager = koinInject()
    val snackbarMessage by viewModel.snackbarMessage.collectAsStateWithLifecycle()
    val snackbarHostState = remember { SnackbarHostState() }
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    UiMessageSnackbar(snackbarMessage, snackbarHostState, viewModel::clearSnackbar)

    val picker =
        rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri: Uri? ->
            if (uri == null) return@rememberLauncherForActivityResult
            scope.launch {
                // Copied into the app cache: the preview and the import both read the file.
                val picked = withContext(Dispatchers.IO) { IncomingPackageFiles.copyToCache(context, uri) }
                val path = picked.path
                if (path == null) {
                    viewModel.fileRejected(
                        when (picked.problem) {
                            PendingPackageImport.Problem.TOO_LARGE -> R.string.food_package_file_too_large
                            PendingPackageImport.Problem.NO_SPACE -> R.string.food_package_error_no_space
                            else -> R.string.food_package_error_unreadable
                        },
                    )
                } else {
                    viewModel.analyze(picked.fileName, path)
                }
            }
        }
    // A package opened from another app (a tapped .bissbilanz file, or shared to Bissbilanz) is
    // handed over through PendingPackageImport, possibly before this screen existed.
    val incoming by PendingPackageImport.request.collectAsStateWithLifecycle()
    LaunchedEffect(incoming) {
        incoming?.let {
            viewModel.openIncoming(it)
            PendingPackageImport.consume(it)
        }
    }
    // Messengers often hand zips over as octet-stream.
    val mimeTypes =
        arrayOf("application/zip", "application/x-zip-compressed", "application/octet-stream", "application/json")

    val scrollBehavior = TopAppBarDefaults.pinnedScrollBehavior()

    Scaffold(
        modifier = Modifier.nestedScroll(scrollBehavior.nestedScrollConnection),
        topBar = {
            AppTopBar(
                scrollBehavior = scrollBehavior,
                title = stringResource(R.string.food_package_import_title),
                onBack = { navController.popBackStack() },
            )
        },
        snackbarHost = { AppSnackbarHost(snackbarHostState) },
        bottomBar = {
            val preview = state.preview
            if (preview != null && state.result == null) {
                Box(Modifier.fillMaxWidth().navigationBarsPadding().padding(16.dp)) {
                    PrimaryButton(
                        onClick = { viewModel.commit() },
                        enabled = !state.importing && !state.analyzing,
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        if (state.importing) {
                            CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp)
                        } else {
                            Text(stringResource(R.string.food_package_import_button))
                        }
                    }
                }
            }
        },
    ) { padding ->
        Box(Modifier.fillMaxSize().padding(padding)) {
            val preview = state.preview
            val result = state.result
            val finishBulk: () -> Unit = {
                viewModel.finishBulkImport()
                navController.popBackStack()
            }
            val bulk = bulkStatus
            // An earlier run's outcome gives way to a package opened since.
            val bulkSuperseded =
                (bulk is BulkImportStatus.Finished || bulk is BulkImportStatus.Failed) && !state.showsBulkOutcome
            LaunchedEffect(bulkSuperseded) { if (bulkSuperseded) viewModel.bulkOutcomeSuperseded() }
            when {
                bulk is BulkImportStatus.Running -> BulkRunningView(bulk, onCancel = viewModel::cancelBulkImport)
                bulk is BulkImportStatus.Finished && state.showsBulkOutcome -> {
                    LaunchedEffect(bulk) { viewModel.bulkOutcomeShown() }
                    BulkFinishedView(bulk.summary, onDone = finishBulk)
                }
                bulk is BulkImportStatus.Failed && state.showsBulkOutcome -> {
                    LaunchedEffect(bulk) { viewModel.bulkOutcomeShown() }
                    BulkFailedView(viewModel.bulkErrorRes(bulk.kind), onDone = finishBulk)
                }
                state.bulk != null ->
                    BulkReadyView(viewModel, state, isLocalMode = appModeManager.isLocal, onPickAnother = { picker.launch(mimeTypes) })
                result != null ->
                    Column(
                        modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(Icons.Outlined.CheckCircle, null, tint = MacroColors.current.fiber)
                            Text(
                                stringResource(R.string.food_package_result_title),
                                style = MaterialTheme.typography.titleMedium,
                                modifier = Modifier.padding(start = 8.dp),
                            )
                        }
                        Text(
                            stringResource(
                                R.string.food_package_result_foods,
                                result.created.foods,
                                result.replaced.foods,
                                result.keptBoth.foods,
                                result.skipped.foods,
                            ),
                        )
                        Text(
                            stringResource(
                                R.string.food_package_result_recipes,
                                result.created.recipes,
                                result.replaced.recipes,
                                result.keptBoth.recipes,
                                result.skipped.recipes,
                            ),
                        )
                        result.issues.forEach {
                            Text(
                                it.message,
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                        PrimaryButton(onClick = { navController.popBackStack() }, modifier = Modifier.fillMaxWidth()) {
                            Text(stringResource(R.string.food_package_done))
                        }
                    }
                state.analyzing ->
                    Column(
                        modifier = Modifier.fillMaxSize(),
                        verticalArrangement = Arrangement.Center,
                        horizontalAlignment = Alignment.CenterHorizontally,
                    ) {
                        CircularProgressIndicator()
                        Text(stringResource(R.string.food_package_analyzing), modifier = Modifier.padding(top = 12.dp))
                    }
                preview == null ->
                    Column(
                        modifier = Modifier.fillMaxSize().padding(24.dp),
                        verticalArrangement = Arrangement.spacedBy(16.dp, Alignment.CenterVertically),
                        horizontalAlignment = Alignment.CenterHorizontally,
                    ) {
                        Text(
                            stringResource(R.string.food_package_import_description),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        if (state.error != null || state.errorRes != null) {
                            state.fileName?.let {
                                Text(it, style = MaterialTheme.typography.labelLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                        }
                        state.error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                        state.errorRes?.let { Text(stringResource(it), color = MaterialTheme.colorScheme.error) }
                        if (state.retryable && state.path != null) {
                            SecondaryButton(onClick = viewModel::retryPreview) {
                                Text(stringResource(R.string.action_retry), maxLines = 1)
                            }
                        }
                        PrimaryButton(onClick = { picker.launch(mimeTypes) }) {
                            Icon(Icons.Outlined.FileOpen, null, modifier = Modifier.size(18.dp))
                            Text(stringResource(R.string.food_package_choose_file), modifier = Modifier.padding(start = 8.dp))
                        }
                    }
                else -> ReviewList(viewModel, state, onPickAnother = { picker.launch(mimeTypes) })
            }
        }
    }
}

@Composable
private fun ReviewList(
    viewModel: FoodPackageViewModel,
    state: FoodPackageViewModel.ImportState,
    onPickAnother: () -> Unit,
) {
    val preview = state.preview ?: return
    val foods = preview.conflicts.foods
    val recipes = preview.conflicts.recipes
    var tab by rememberSaveable { mutableIntStateOf(if (foods.isEmpty() && recipes.isNotEmpty()) 1 else 0) }

    LazyColumn(
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item {
            AppCard(modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.padding(Dimens.CardPadding), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    state.fileName?.let {
                        Text(
                            it,
                            style = MaterialTheme.typography.labelMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                    Text(
                        stringResource(R.string.food_package_new_counts, preview.newFoods.count, preview.newRecipes.count),
                        fontWeight = FontWeight.Medium,
                    )
                    if (preview.newFoods.ingredientOnly > 0) {
                        SmallText(stringResource(R.string.food_package_ingredient_only, preview.newFoods.ingredientOnly))
                    }
                    SmallText(
                        if (foods.size + recipes.size > 0) {
                            stringResource(R.string.food_package_conflict_count, foods.size + recipes.size)
                        } else {
                            stringResource(R.string.food_package_no_conflicts)
                        },
                    )
                    preview.issues.forEach { SmallText(it.message) }
                    SecondaryButton(onClick = onPickAnother) {
                        Text(stringResource(R.string.food_package_choose_file))
                    }
                }
            }
        }
        if (preview.newFoods.items.isNotEmpty()) {
            item {
                NewFoodsSection(viewModel, preview.newFoods.items, state)
            }
        }
        if (foods.isNotEmpty() && recipes.isNotEmpty()) {
            item {
                PrimaryTabRow(selectedTabIndex = tab) {
                    Tab(
                        selected = tab == 0,
                        onClick = { tab = 0 },
                        text = { Text(stringResource(R.string.food_package_tab_foods, foods.size)) },
                    )
                    Tab(
                        selected = tab == 1,
                        onClick = { tab = 1 },
                        text = { Text(stringResource(R.string.food_package_tab_recipes, recipes.size)) },
                    )
                }
            }
        }
        val showFoods = tab == 0 && foods.isNotEmpty() || recipes.isEmpty()
        if (showFoods) {
            if (foods.size > 1) {
                item {
                    ApplyAllRow(
                        value = foods.map { state.foods[it.ref] ?: FoodPackageAction.skip }.toSet().singleOrNull(),
                        onChange = viewModel::applyToAllFoods,
                    )
                }
            }
            items(foods, key = { it.ref }) { conflict ->
                FoodConflictCard(
                    conflict = conflict,
                    value = state.foods[conflict.ref] ?: FoodPackageAction.skip,
                    onChange = { viewModel.setFoodAction(conflict.ref, it) },
                )
            }
        } else {
            if (recipes.size > 1) {
                item {
                    ApplyAllRow(
                        value = recipes.map { state.recipes[it.ref] ?: FoodPackageAction.skip }.toSet().singleOrNull(),
                        onChange = viewModel::applyToAllRecipes,
                    )
                }
            }
            items(recipes, key = { it.ref }) { conflict ->
                RecipeConflictCard(
                    conflict = conflict,
                    value = state.recipes[conflict.ref] ?: FoodPackageAction.skip,
                    onChange = { viewModel.setRecipeAction(conflict.ref, it) },
                )
            }
        }
    }
}

private const val NEW_FOODS_PAGE = 20

/**
 * Every food the import would create, each with the option to use one of the user's own foods
 * instead, so a shared "Milch" does not land next to the "Milch" they already keep under their
 * own name. The mappings are sent with the resolutions.
 */
@Composable
private fun NewFoodsSection(
    viewModel: FoodPackageViewModel,
    items: List<FoodPackageNewFoodItem>,
    state: FoodPackageViewModel.ImportState,
) {
    val count = FoodPackageMappingState.foodsToCreate(items, state.mappings, state.recipes).size
    var limit by rememberSaveable { mutableIntStateOf(NEW_FOODS_PAGE) }
    var searching by rememberSaveable { mutableStateOf<String?>(null) }
    AppCard(modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(Dimens.CardPadding), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(
                    if (count == 1) {
                        stringResource(R.string.food_package_new_foods_title_one)
                    } else {
                        stringResource(R.string.food_package_new_foods_title, count)
                    },
                    style = MaterialTheme.typography.titleSmall,
                )
                SmallText(stringResource(R.string.food_package_new_foods_hint))
            }
            items.take(limit).forEach { item ->
                key(item.ref) {
                    NewFoodCard(
                        item = item,
                        mapped = state.mappings[item.ref],
                        searching = searching == item.ref,
                        onStartSearch = { searching = item.ref },
                        onCancelSearch = { searching = null },
                        onSelect = {
                            searching = null
                            viewModel.mapFood(item.ref, it)
                        },
                        onUndo = { viewModel.unmapFood(item.ref) },
                    )
                }
            }
            if (items.size > limit) {
                SecondaryButton(onClick = { limit += NEW_FOODS_PAGE }, modifier = Modifier.fillMaxWidth()) {
                    Text(stringResource(R.string.food_package_show_more))
                }
            }
        }
    }
}

@Composable
private fun NewFoodCard(
    item: FoodPackageNewFoodItem,
    mapped: MappedFood?,
    searching: Boolean,
    onStartSearch: () -> Unit,
    onCancelSearch: () -> Unit,
    onSelect: (MappedFood) -> Unit,
    onUndo: () -> Unit,
) {
    val colors = MacroColors.current
    val unit = item.servingUnit.value.replace('_', ' ')
    val kcal = stringResource(R.string.format_kcal, fmt(item.calories))
    if (searching) {
        FoodPickerSheet(
            title = stringResource(R.string.food_package_use_own),
            hint = stringResource(R.string.food_package_search_own_hint, unit),
            initialQuery = FoodPackageMappingState.suggestedQuery(item.name),
            allowOpenFoodFacts = false,
            foodFilter = { FoodPackageMappingState.isCompatible(item, it.toMappedFood()) },
            onDismiss = onCancelSearch,
            onFoodSelected = { onSelect(it.toMappedFood()) },
        )
    }
    AppCard(modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(Dimens.CardPadding), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.Top) {
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(
                        item.name,
                        fontWeight = FontWeight.Medium,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                        textDecoration = if (mapped != null) TextDecoration.LineThrough else null,
                    )
                    Text(
                        buildAnnotatedString {
                            item.brand?.let { append("$it · ") }
                            append("${fmt(item.servingSize)} $unit · ")
                            withStyle(SpanStyle(color = colors.calories)) { append(kcal) }
                        },
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                Text(
                    if (item.role == FoodPackageFoodRole.selected) {
                        stringResource(R.string.food_package_role_selected)
                    } else {
                        stringResource(R.string.food_package_role_ingredient)
                    },
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier =
                        Modifier
                            .clip(RoundedCornerShape(50))
                            .background(MaterialTheme.colorScheme.surfaceVariant)
                            .padding(horizontal = 8.dp, vertical = 2.dp),
                )
            }
            if (item.recipes.isNotEmpty()) {
                SmallText(stringResource(R.string.food_package_used_in, item.recipes.joinToString { it.name }))
            }
            when {
                mapped != null ->
                    Row(
                        modifier =
                            Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(8.dp))
                                .background(MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.5f))
                                .padding(start = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Icon(
                            Icons.AutoMirrored.Filled.ArrowForward,
                            contentDescription = null,
                            modifier = Modifier.size(16.dp),
                            tint = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        Column(Modifier.weight(1f).padding(vertical = 6.dp)) {
                            Text(
                                stringResource(
                                    R.string.food_package_using,
                                    mapped.brand?.let { "${mapped.name} ($it)" } ?: mapped.name,
                                ),
                                fontWeight = FontWeight.Medium,
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis,
                            )
                            SmallText(stringResource(R.string.food_package_using_note))
                        }
                        TextButton(onClick = onUndo) {
                            Icon(Icons.AutoMirrored.Filled.Undo, contentDescription = null, modifier = Modifier.size(18.dp))
                            Text(stringResource(R.string.food_package_undo_mapping), modifier = Modifier.padding(start = 4.dp))
                        }
                    }
                else ->
                    SecondaryButton(onClick = onStartSearch, modifier = Modifier.fillMaxWidth()) {
                        Icon(Icons.Filled.SwapHoriz, contentDescription = null, modifier = Modifier.size(18.dp))
                        Text(stringResource(R.string.food_package_use_own), modifier = Modifier.padding(start = 8.dp))
                    }
            }
        }
    }
}

private fun Food.toMappedFood() = MappedFood(id, name, brand, servingSize, servingUnit.value, imageUrl)

@Composable
internal fun SmallText(text: String) {
    Text(text, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
}

@Composable
private fun ApplyAllRow(
    value: FoodPackageAction?,
    onChange: (FoodPackageAction) -> Unit,
) {
    ResolutionButtons(
        value = value,
        allowed = FoodPackageAction.entries,
        onChange = onChange,
        label = stringResource(R.string.food_package_apply_all),
    )
}

@Composable
private fun ResolutionButtons(
    value: FoodPackageAction?,
    allowed: List<FoodPackageAction>,
    onChange: (FoodPackageAction) -> Unit,
    label: String? = null,
) {
    val options =
        FoodPackageAction.entries.map { action ->
            when (action) {
                FoodPackageAction.skip -> stringResource(R.string.food_package_skip)
                FoodPackageAction.replace -> stringResource(R.string.food_package_replace)
                FoodPackageAction.keep_both -> stringResource(R.string.food_package_keep_both)
            } to action
        }
    // Mixed choices (apply-all over differing items) show no value, only the label.
    ChoiceDropdown(
        selectedLabel = options.firstOrNull { it.second == value }?.first.orEmpty(),
        options = options,
        onSelect = onChange,
        label = label,
        enabledOf = { it in allowed },
    )
}

@Composable
private fun FoodConflictCard(
    conflict: FoodPackageFoodConflict,
    value: FoodPackageAction,
    onChange: (FoodPackageAction) -> Unit,
) {
    AppCard(modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(Dimens.CardPadding), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                AssistChip(
                    onClick = {},
                    label = {
                        Text(
                            when (conflict.reason) {
                                FoodPackageConflictReason.barcode -> stringResource(R.string.food_package_reason_barcode)
                                FoodPackageConflictReason.name_brand -> stringResource(R.string.food_package_reason_name)
                                FoodPackageConflictReason.barcode_and_name ->
                                    stringResource(R.string.food_package_reason_barcode_and_name)
                            },
                        )
                    },
                )
            }
            if (conflict.alsoMatches.isNotEmpty()) {
                SmallText(stringResource(R.string.food_package_also_matches, conflict.alsoMatches.joinToString { it.name }))
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FoodSide(
                    title = stringResource(R.string.food_package_incoming),
                    name = conflict.incoming.name,
                    brand = conflict.incoming.brand,
                    serving = "${fmt(conflict.incoming.servingSize)} ${conflict.incoming.servingUnit.value.replace('_', ' ')}",
                    macros =
                        listOf(
                            conflict.incoming.calories,
                            conflict.incoming.protein,
                            conflict.incoming.carbs,
                            conflict.incoming.fat,
                        ),
                    barcode = conflict.incoming.barcode,
                    imageUrl = conflict.incoming.imageUrl,
                    modifier = Modifier.weight(1f),
                )
                FoodSide(
                    title = stringResource(R.string.food_package_existing),
                    name = conflict.existing.name,
                    brand = conflict.existing.brand,
                    serving = "${fmt(conflict.existing.servingSize)} ${conflict.existing.servingUnit.value.replace('_', ' ')}",
                    macros =
                        listOf(
                            conflict.existing.calories,
                            conflict.existing.protein,
                            conflict.existing.carbs,
                            conflict.existing.fat,
                        ),
                    barcode = conflict.existing.barcode,
                    imageUrl = conflict.existing.imageUrl,
                    modifier = Modifier.weight(1f),
                )
            }
            ResolutionButtons(value = value, allowed = conflict.allowed, onChange = onChange)
            conflict.notes.forEach { note ->
                val text =
                    when (note) {
                        FoodPackageConflictNote.replace_changes_history ->
                            stringResource(
                                R.string.food_package_note_history,
                                pluralStringResource(
                                    R.plurals.usage_entries_count,
                                    conflict.existing.entryCount,
                                    conflict.existing.entryCount,
                                ),
                                pluralStringResource(
                                    R.plurals.usage_recipes_count,
                                    conflict.existing.recipeCount,
                                    conflict.existing.recipeCount,
                                ),
                            )
                        FoodPackageConflictNote.replace_unit_blocked -> stringResource(R.string.food_package_note_unit_blocked)
                        FoodPackageConflictNote.barcode_dropped_on_keep_both ->
                            if (value == FoodPackageAction.keep_both) {
                                stringResource(R.string.food_package_note_barcode_dropped)
                            } else {
                                null
                            }
                        FoodPackageConflictNote.skip_may_copy_for_recipe ->
                            if (value == FoodPackageAction.skip) stringResource(R.string.food_package_note_skip_copy) else null
                        FoodPackageConflictNote.shared_target -> stringResource(R.string.food_package_note_shared_target)
                    }
                if (text != null) {
                    NoteText(text, warn = note == FoodPackageConflictNote.replace_changes_history && value == FoodPackageAction.replace)
                }
            }
        }
    }
}

@Composable
private fun RecipeConflictCard(
    conflict: FoodPackageRecipeConflict,
    value: FoodPackageAction,
    onChange: (FoodPackageAction) -> Unit,
) {
    AppCard(modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(Dimens.CardPadding), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                RecipeSide(
                    stringResource(R.string.food_package_incoming),
                    conflict.incoming.name,
                    conflict.incoming.ingredients,
                    conflict.incoming.imageUrl,
                    Modifier.weight(1f),
                )
                RecipeSide(
                    stringResource(R.string.food_package_existing),
                    conflict.existing.name,
                    conflict.existing.ingredients,
                    conflict.existing.imageUrl,
                    Modifier.weight(1f),
                )
            }
            ResolutionButtons(value = value, allowed = conflict.allowed, onChange = onChange)
            if (FoodPackageConflictNote.replace_changes_history in conflict.notes) {
                NoteText(
                    stringResource(R.string.food_package_note_recipe_history, conflict.existing.entryCount),
                    warn = value == FoodPackageAction.replace,
                )
            }
            if (FoodPackageConflictNote.shared_target in conflict.notes) {
                NoteText(stringResource(R.string.food_package_note_shared_target), warn = false)
            }
        }
    }
}

@Composable
private fun NoteText(
    text: String,
    warn: Boolean,
) {
    Row(verticalAlignment = Alignment.Top) {
        Icon(
            Icons.Outlined.Info,
            contentDescription = null,
            modifier = Modifier.size(16.dp).padding(top = 2.dp),
            tint = if (warn) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Text(
            text,
            style = MaterialTheme.typography.bodySmall,
            color = if (warn) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.padding(start = 6.dp),
        )
    }
}

@Composable
private fun SideBox(
    title: String,
    modifier: Modifier,
    content: @Composable () -> Unit,
) {
    Column(
        modifier =
            modifier
                .clip(RoundedCornerShape(8.dp))
                .background(MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.5f))
                .padding(8.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Text(title.uppercase(), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        content()
    }
}

@Composable
private fun FoodSide(
    title: String,
    name: String,
    brand: String?,
    serving: String,
    macros: List<Double>,
    barcode: String?,
    imageUrl: String?,
    modifier: Modifier,
) {
    SideBox(title, modifier) {
        PackageThumbnail(imageUrl, name)
        Text(name, fontWeight = FontWeight.Medium, maxLines = 2, overflow = TextOverflow.Ellipsis)
        brand?.let { SmallText(it) }
        SmallText(serving)
        val colors = MacroColors.current
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(stringResource(R.string.format_kcal, fmt(macros[0])), color = colors.calories, style = MaterialTheme.typography.labelSmall)
            Text(
                "${fmt(macros[1])}${stringResource(R.string.macro_chip_protein)}",
                color = colors.protein,
                style = MaterialTheme.typography.labelSmall,
            )
            Text(
                "${fmt(macros[2])}${stringResource(R.string.macro_chip_carbs)}",
                color = colors.carbs,
                style = MaterialTheme.typography.labelSmall,
            )
            Text(
                "${fmt(macros[3])}${stringResource(R.string.macro_chip_fat)}",
                color = colors.fat,
                style = MaterialTheme.typography.labelSmall,
            )
        }
        barcode?.let { SmallText(it) }
    }
}

@Composable
private fun RecipeSide(
    title: String,
    name: String,
    ingredients: List<String>,
    imageUrl: String?,
    modifier: Modifier,
) {
    SideBox(title, modifier) {
        PackageThumbnail(imageUrl, name)
        Text(name, fontWeight = FontWeight.Medium, maxLines = 2, overflow = TextOverflow.Ellipsis)
        SmallText(stringResource(R.string.food_package_ingredients, ingredients.size))
        Text(
            ingredients.joinToString(),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            maxLines = 3,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

/** The preview's incoming thumbnails are small inline `data:` URLs; existing images go through [FoodImage]. */
@Composable
private fun PackageThumbnail(
    imageUrl: String?,
    name: String,
) {
    if (imageUrl == null) return
    val modifier = Modifier.size(Dimens.ThumbList).clip(MaterialTheme.shapes.small)
    if (imageUrl.startsWith("data:")) {
        val bitmap =
            remember(imageUrl) {
                val bytes = Base64.decode(imageUrl.substringAfter(","), Base64.DEFAULT)
                BitmapFactory.decodeByteArray(bytes, 0, bytes.size)?.asImageBitmap()
            }
        bitmap?.let { Image(it, contentDescription = name, modifier = modifier, contentScale = ContentScale.Crop) }
    } else {
        FoodImage(imageUrl = imageUrl, contentDescription = name, modifier = modifier)
    }
}

private fun fmt(value: Double): String = if (value % 1.0 == 0.0) value.toLong().toString() else "%.1f".format(value)
