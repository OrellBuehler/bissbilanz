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
import androidx.compose.foundation.layout.IntrinsicSize
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowForward
import androidx.compose.material.icons.outlined.CheckCircle
import androidx.compose.material.icons.outlined.ErrorOutline
import androidx.compose.material.icons.outlined.Info
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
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
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavController
import com.bissbilanz.android.R
import com.bissbilanz.android.bulk.BulkImportStatus
import com.bissbilanz.android.navigation.IncomingPackageFiles
import com.bissbilanz.android.navigation.PendingPackageImport
import com.bissbilanz.android.ui.components.AppSnackbarHost
import com.bissbilanz.android.ui.components.AppTopBar
import com.bissbilanz.android.ui.components.BottomActionBar
import com.bissbilanz.android.ui.components.ChoiceRow
import com.bissbilanz.android.ui.components.Eyebrow
import com.bissbilanz.android.ui.components.FoodImage
import com.bissbilanz.android.ui.components.FoodPickerSheet
import com.bissbilanz.android.ui.components.HairlineRule
import com.bissbilanz.android.ui.components.InlineSpinner
import com.bissbilanz.android.ui.components.LedgerNotice
import com.bissbilanz.android.ui.components.LinkAction
import com.bissbilanz.android.ui.components.NoticeTone
import com.bissbilanz.android.ui.components.PrimaryButton
import com.bissbilanz.android.ui.components.SectionHeader
import com.bissbilanz.android.ui.components.SettingCaption
import com.bissbilanz.android.ui.components.UnderlineTabs
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.viewmodels.FoodPackageViewModel
import com.bissbilanz.android.ui.viewmodels.UiMessageSnackbar
import com.bissbilanz.android.util.formatLocalizedNumber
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
                BottomActionBar {
                    PrimaryButton(
                        onClick = { viewModel.commit() },
                        enabled = !state.importing && !state.analyzing,
                        large = true,
                        modifier = Modifier.weight(1f),
                    ) {
                        if (state.importing) {
                            InlineSpinner()
                        } else {
                            Text(stringResource(R.string.food_package_import_button), maxLines = 1)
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
                    PackageOutcome(
                        title = stringResource(R.string.food_package_result_title),
                        onDone = { navController.popBackStack() },
                    ) {
                        Text(
                            stringResource(
                                R.string.food_package_result_foods,
                                result.created.foods,
                                result.replaced.foods,
                                result.keptBoth.foods,
                                result.skipped.foods,
                            ),
                            style = Ledger.type.bodyDense,
                            color = Ledger.colors.ink,
                        )
                        Text(
                            stringResource(
                                R.string.food_package_result_recipes,
                                result.created.recipes,
                                result.replaced.recipes,
                                result.keptBoth.recipes,
                                result.skipped.recipes,
                            ),
                            style = Ledger.type.bodyDense,
                            color = Ledger.colors.ink,
                        )
                        result.issues.forEach { SmallText(it.message) }
                    }
                state.analyzing ->
                    Column(
                        modifier = Modifier.fillMaxSize(),
                        verticalArrangement = Arrangement.spacedBy(14.dp, Alignment.CenterVertically),
                        horizontalAlignment = Alignment.CenterHorizontally,
                    ) {
                        InlineSpinner(color = Ledger.colors.ink, size = 22.dp)
                        Text(
                            stringResource(R.string.food_package_analyzing),
                            style = Ledger.type.bodyDense,
                            color = Ledger.colors.secondary,
                        )
                    }
                preview == null ->
                    // The pick action sits in a bar like every other screen's main action.
                    Column(modifier = Modifier.fillMaxSize()) {
                        Column(
                            modifier =
                                Modifier
                                    .weight(1f)
                                    .padding(horizontal = Dimens.ScreenPadding)
                                    .padding(top = 8.dp),
                            verticalArrangement = Arrangement.spacedBy(Dimens.CardGap),
                        ) {
                            Text(
                                stringResource(R.string.food_package_import_description),
                                style = Ledger.type.body,
                                color = Ledger.colors.secondary,
                            )
                            val error = state.error ?: state.errorRes?.let { stringResource(it) }
                            if (error != null) {
                                LedgerNotice(
                                    text = error,
                                    title = state.fileName,
                                    icon = Icons.Outlined.ErrorOutline,
                                    tone = NoticeTone.Problem,
                                ) {
                                    if (state.retryable && state.path != null) {
                                        LinkAction(stringResource(R.string.action_retry), viewModel::retryPreview)
                                    }
                                }
                            }
                        }
                        HairlineRule()
                        PrimaryButton(
                            text = stringResource(R.string.food_package_choose_file),
                            onClick = { picker.launch(mimeTypes) },
                            large = true,
                            modifier = Modifier.fillMaxWidth().padding(horizontal = Dimens.ScreenPadding, vertical = 14.dp),
                        )
                    }
                else -> ReviewList(viewModel, state, onPickAnother = { picker.launch(mimeTypes) })
            }
        }
    }
}

/**
 * The end of an import: a check and the title over the outcome lines, Done at the bottom.
 * Shared by the reviewed import and the bulk one.
 */
@Composable
internal fun PackageOutcome(
    title: String,
    onDone: () -> Unit,
    content: @Composable () -> Unit,
) {
    Column(
        modifier =
            Modifier
                .fillMaxSize()
                .padding(horizontal = Dimens.ScreenPadding)
                .padding(top = 8.dp, bottom = Dimens.ScreenPadding),
    ) {
        Column(
            modifier = Modifier.weight(1f).verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            SectionHeader(title) {
                Icon(Icons.Outlined.CheckCircle, contentDescription = null, tint = Ledger.colors.positive, modifier = Modifier.size(18.dp))
            }
            Spacer(Modifier.height(4.dp))
            content()
        }
        PrimaryButton(
            text = stringResource(R.string.food_package_done),
            onClick = onDone,
            large = true,
            modifier = Modifier.fillMaxWidth().padding(top = Dimens.CardGap),
        )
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
        contentPadding = PaddingValues(start = Dimens.ScreenPadding, end = Dimens.ScreenPadding, top = 8.dp, bottom = Dimens.ScreenPadding),
        verticalArrangement = Arrangement.spacedBy(Dimens.CardGap + 8.dp),
    ) {
        item {
            Column(modifier = Modifier.fillMaxWidth()) {
                SectionHeader(stringResource(R.string.food_package_summary_title))
                Column(modifier = Modifier.padding(top = 12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    state.fileName?.let {
                        Text(
                            it,
                            style = Ledger.type.meta,
                            color = Ledger.colors.secondary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                    Text(
                        stringResource(R.string.food_package_new_counts, preview.newFoods.count, preview.newRecipes.count),
                        style = Ledger.type.bodyStrong,
                        color = Ledger.colors.ink,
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
                    LinkAction(stringResource(R.string.food_package_choose_file), onPickAnother)
                }
                HairlineRule()
            }
        }
        if (preview.newFoods.items.isNotEmpty()) {
            item {
                NewFoodsSection(viewModel, preview.newFoods.items, state)
            }
        }
        if (foods.isNotEmpty() || recipes.isNotEmpty()) {
            item {
                Column(modifier = Modifier.fillMaxWidth()) {
                    if (foods.isNotEmpty() && recipes.isNotEmpty()) {
                        UnderlineTabs(
                            tabs =
                                listOf(
                                    stringResource(R.string.food_package_tab_foods, foods.size),
                                    stringResource(R.string.food_package_tab_recipes, recipes.size),
                                ),
                            selectedIndex = tab,
                            onSelect = { tab = it },
                        )
                    } else {
                        SectionHeader(stringResource(R.string.food_package_conflicts_title), value = (foods.size + recipes.size).toString())
                    }
                    val showFoodsHere = tab == 0 && foods.isNotEmpty() || recipes.isEmpty()
                    if (showFoodsHere && foods.size > 1) {
                        ApplyAllRow(
                            value = foods.map { state.foods[it.ref] ?: FoodPackageAction.skip }.toSet().singleOrNull(),
                            onChange = viewModel::applyToAllFoods,
                        )
                    } else if (!showFoodsHere && recipes.size > 1) {
                        ApplyAllRow(
                            value = recipes.map { state.recipes[it.ref] ?: FoodPackageAction.skip }.toSet().singleOrNull(),
                            onChange = viewModel::applyToAllRecipes,
                        )
                    }
                }
            }
        }
        val showFoods = tab == 0 && foods.isNotEmpty() || recipes.isEmpty()
        if (showFoods) {
            items(foods, key = { it.ref }) { conflict ->
                FoodConflictBlock(
                    conflict = conflict,
                    value = state.foods[conflict.ref] ?: FoodPackageAction.skip,
                    onChange = { viewModel.setFoodAction(conflict.ref, it) },
                )
            }
        } else {
            items(recipes, key = { it.ref }) { conflict ->
                RecipeConflictBlock(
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
    Column(modifier = Modifier.fillMaxWidth()) {
        SectionHeader(
            if (count == 1) {
                stringResource(R.string.food_package_new_foods_title_one)
            } else {
                stringResource(R.string.food_package_new_foods_title, count)
            },
        )
        SettingCaption(stringResource(R.string.food_package_new_foods_hint), Modifier.padding(top = 10.dp, bottom = 4.dp))
        items.take(limit).forEach { item ->
            key(item.ref) {
                NewFoodRow(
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
            LinkAction(stringResource(R.string.food_package_show_more), { limit += NEW_FOODS_PAGE })
        }
    }
}

/**
 * A food the package would add: name (struck through once one of the user's own foods stands in
 * for it), its brand, serving and calories as a mono line, its role on the right, and the action
 * to use an own food instead or to undo that.
 */
@Composable
private fun NewFoodRow(
    item: FoodPackageNewFoodItem,
    mapped: MappedFood?,
    searching: Boolean,
    onStartSearch: () -> Unit,
    onCancelSearch: () -> Unit,
    onSelect: (MappedFood) -> Unit,
    onUndo: () -> Unit,
) {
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
    Column(modifier = Modifier.fillMaxWidth().padding(top = 12.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.Top) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(
                    item.name,
                    style = Ledger.type.bodyDense,
                    color = if (mapped != null) Ledger.colors.secondary else Ledger.colors.ink,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    textDecoration = if (mapped != null) TextDecoration.LineThrough else null,
                )
                Text(
                    listOfNotNull(item.brand, "${fmt(item.servingSize)} $unit", kcal).joinToString(" · "),
                    style = Ledger.type.meta,
                    color = Ledger.colors.secondary,
                )
            }
            Text(
                if (item.role == FoodPackageFoodRole.selected) {
                    stringResource(R.string.food_package_role_selected)
                } else {
                    stringResource(R.string.food_package_role_ingredient)
                },
                style = Ledger.type.caption,
                color = Ledger.colors.secondary,
                maxLines = 1,
            )
        }
        if (item.recipes.isNotEmpty()) {
            SmallText(stringResource(R.string.food_package_used_in, item.recipes.joinToString { it.name }))
        }
        if (mapped != null) {
            Row(
                modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Icon(
                    Icons.AutoMirrored.Filled.ArrowForward,
                    contentDescription = null,
                    modifier = Modifier.size(16.dp),
                    tint = Ledger.colors.secondary,
                )
                Column(Modifier.weight(1f)) {
                    Text(
                        stringResource(
                            R.string.food_package_using,
                            mapped.brand?.let { "${mapped.name} ($it)" } ?: mapped.name,
                        ),
                        style = Ledger.type.bodyDense,
                        color = Ledger.colors.ink,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                    )
                    SmallText(stringResource(R.string.food_package_using_note))
                }
                LinkAction(stringResource(R.string.food_package_undo_mapping), onUndo)
            }
        } else {
            LinkAction(stringResource(R.string.food_package_use_own), onStartSearch)
        }
        HairlineRule()
    }
}

private fun Food.toMappedFood() = MappedFood(id, name, brand, servingSize, servingUnit.value, imageUrl)

@Composable
internal fun SmallText(text: String) {
    Text(text, style = Ledger.type.label, color = Ledger.colors.secondary)
}

@Composable
private fun ApplyAllRow(
    value: FoodPackageAction?,
    onChange: (FoodPackageAction) -> Unit,
) {
    ResolutionRow(
        value = value,
        allowed = FoodPackageAction.entries,
        onChange = onChange,
        label = stringResource(R.string.food_package_apply_all),
    )
}

/** What to do with a conflicting item, picked from a Ledger menu. */
@Composable
private fun ResolutionRow(
    value: FoodPackageAction?,
    allowed: List<FoodPackageAction>,
    onChange: (FoodPackageAction) -> Unit,
    label: String = stringResource(R.string.food_package_action_label),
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
    ChoiceRow(
        label = label,
        selectedLabel = options.firstOrNull { it.second == value }?.first.orEmpty(),
        options = options,
        onSelect = onChange,
        enabledOf = { it in allowed },
    )
}

/** A conflicting food: why it matches as the header, the two versions side by side, the choice and its notes. */
@Composable
private fun FoodConflictBlock(
    conflict: FoodPackageFoodConflict,
    value: FoodPackageAction,
    onChange: (FoodPackageAction) -> Unit,
) {
    Column(modifier = Modifier.fillMaxWidth()) {
        SectionHeader(
            when (conflict.reason) {
                FoodPackageConflictReason.barcode -> stringResource(R.string.food_package_reason_barcode)
                FoodPackageConflictReason.name_brand -> stringResource(R.string.food_package_reason_name)
                FoodPackageConflictReason.barcode_and_name -> stringResource(R.string.food_package_reason_barcode_and_name)
            },
        )
        if (conflict.alsoMatches.isNotEmpty()) {
            SettingCaption(
                stringResource(R.string.food_package_also_matches, conflict.alsoMatches.joinToString { it.name }),
                Modifier.padding(top = 10.dp),
            )
        }
        SideBySide(
            left = {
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
                )
            },
            right = {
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
                )
            },
        )
        HairlineRule()
        ResolutionRow(value = value, allowed = conflict.allowed, onChange = onChange)
        Column(modifier = Modifier.padding(top = 6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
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
private fun RecipeConflictBlock(
    conflict: FoodPackageRecipeConflict,
    value: FoodPackageAction,
    onChange: (FoodPackageAction) -> Unit,
) {
    Column(modifier = Modifier.fillMaxWidth()) {
        SectionHeader(conflict.existing.name)
        SideBySide(
            left = {
                RecipeSide(
                    stringResource(R.string.food_package_incoming),
                    conflict.incoming.name,
                    conflict.incoming.ingredients,
                    conflict.incoming.imageUrl,
                )
            },
            right = {
                RecipeSide(
                    stringResource(R.string.food_package_existing),
                    conflict.existing.name,
                    conflict.existing.ingredients,
                    conflict.existing.imageUrl,
                )
            },
        )
        HairlineRule()
        ResolutionRow(value = value, allowed = conflict.allowed, onChange = onChange)
        Column(modifier = Modifier.padding(top = 6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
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
    val color = if (warn) Ledger.colors.destructive else Ledger.colors.secondary
    Row(verticalAlignment = Alignment.Top, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        Icon(
            Icons.Outlined.Info,
            contentDescription = null,
            modifier = Modifier.padding(top = 2.dp).size(14.dp),
            tint = color,
        )
        Text(text, style = Ledger.type.label, color = color)
    }
}

/** The package's version and the user's own, as two columns split by a hairline. */
@Composable
private fun SideBySide(
    left: @Composable () -> Unit,
    right: @Composable () -> Unit,
) {
    Row(modifier = Modifier.fillMaxWidth().height(IntrinsicSize.Min).padding(vertical = 12.dp)) {
        Box(Modifier.weight(1f).padding(end = 12.dp)) { left() }
        Box(
            Modifier
                .width(Dimens.Hairline)
                .fillMaxHeight()
                .background(Ledger.colors.hairline),
        )
        Box(Modifier.weight(1f).padding(start = 12.dp)) { right() }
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
) {
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Eyebrow(title)
        PackageThumbnail(imageUrl, name)
        Text(name, style = Ledger.type.bodyDense, color = Ledger.colors.ink, maxLines = 2, overflow = TextOverflow.Ellipsis)
        brand?.let { SmallText(it) }
        Text(serving, style = Ledger.type.meta, color = Ledger.colors.secondary)
        Text(
            stringResource(R.string.format_kcal, fmt(macros[0])),
            style = Ledger.type.rowValue,
            color = Ledger.colors.accent,
        )
        Text(
            listOf(
                "${stringResource(R.string.macro_chip_protein)} ${fmt(macros[1])}",
                "${stringResource(R.string.macro_chip_carbs)} ${fmt(macros[2])}",
                "${stringResource(R.string.macro_chip_fat)} ${fmt(macros[3])}",
            ).joinToString(" · "),
            style = Ledger.type.meta,
            color = Ledger.colors.secondary,
        )
        barcode?.let { Text(it, style = Ledger.type.meta, color = Ledger.colors.secondary) }
    }
}

@Composable
private fun RecipeSide(
    title: String,
    name: String,
    ingredients: List<String>,
    imageUrl: String?,
) {
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Eyebrow(title)
        PackageThumbnail(imageUrl, name)
        Text(name, style = Ledger.type.bodyDense, color = Ledger.colors.ink, maxLines = 2, overflow = TextOverflow.Ellipsis)
        SmallText(stringResource(R.string.food_package_ingredients, ingredients.size))
        Text(
            ingredients.joinToString(),
            style = Ledger.type.label,
            color = Ledger.colors.secondary,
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
    val modifier = Modifier.size(Dimens.ThumbList).clip(RoundedCornerShape(Dimens.ControlRadius))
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

private fun fmt(value: Double): String = formatLocalizedNumber(value, 1)
