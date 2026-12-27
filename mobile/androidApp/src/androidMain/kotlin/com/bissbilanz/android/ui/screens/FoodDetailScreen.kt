package com.bissbilanz.android.ui.screens

import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.CallMerge
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.AutoAwesome
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.ExpandMore
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.filled.FavoriteBorder
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material3.*
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavController
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.R
import com.bissbilanz.android.navigation.LocalBarRoutes
import com.bissbilanz.android.navigation.openDestination
import com.bissbilanz.android.sync.RefreshManager
import com.bissbilanz.android.ui.components.AppSnackbarHost
import com.bissbilanz.android.ui.components.AppTopBar
import com.bissbilanz.android.ui.components.BottomActionBar
import com.bissbilanz.android.ui.components.DialogAction
import com.bissbilanz.android.ui.components.DialogActionTone
import com.bissbilanz.android.ui.components.ErrorState
import com.bissbilanz.android.ui.components.Eyebrow
import com.bissbilanz.android.ui.components.FoodEditSheet
import com.bissbilanz.android.ui.components.FoodImage
import com.bissbilanz.android.ui.components.FoodPickerSheet
import com.bissbilanz.android.ui.components.ForceDeleteDialog
import com.bissbilanz.android.ui.components.HairlineRule
import com.bissbilanz.android.ui.components.HeaderIconAction
import com.bissbilanz.android.ui.components.HeaderTextAction
import com.bissbilanz.android.ui.components.HeroFigure
import com.bissbilanz.android.ui.components.LedgerAlertDialog
import com.bissbilanz.android.ui.components.LedgerDropdownMenu
import com.bissbilanz.android.ui.components.LedgerProgressBar
import com.bissbilanz.android.ui.components.LedgerRow
import com.bissbilanz.android.ui.components.LoadingScreen
import com.bissbilanz.android.ui.components.MacroColumn
import com.bissbilanz.android.ui.components.MacroColumns
import com.bissbilanz.android.ui.components.MacroSplitBar
import com.bissbilanz.android.ui.components.MealPickerMacros
import com.bissbilanz.android.ui.components.MealPickerSheet
import com.bissbilanz.android.ui.components.MergeConfirmDialog
import com.bissbilanz.android.ui.components.PrimaryButton
import com.bissbilanz.android.ui.components.PullToRefreshWrapper
import com.bissbilanz.android.ui.components.RatingSection
import com.bissbilanz.android.ui.components.SectionHeader
import com.bissbilanz.android.ui.components.SplitSegment
import com.bissbilanz.android.ui.components.Stepper
import com.bissbilanz.android.ui.components.SwissFoodAttribution
import com.bissbilanz.android.ui.components.TopBarCloseAction
import com.bissbilanz.android.ui.components.WhereUsedSheet
import com.bissbilanz.android.ui.components.ledgerMenuItemColors
import com.bissbilanz.android.ui.components.mealTypeDisplayName
import com.bissbilanz.android.ui.components.servingLabel
import com.bissbilanz.android.ui.components.unitLabel
import com.bissbilanz.android.ui.theme.*
import com.bissbilanz.android.ui.viewmodels.UiMessage
import com.bissbilanz.android.ui.viewmodels.UiMessageSnackbar
import com.bissbilanz.android.util.formatLocalizedNumber
import com.bissbilanz.model.EntryCreate
import com.bissbilanz.model.Food
import com.bissbilanz.repository.DeleteOutcome
import com.bissbilanz.repository.EntryRepository
import com.bissbilanz.repository.FoodEnrichOutcome
import com.bissbilanz.repository.FoodEnrichmentException
import com.bissbilanz.repository.FoodMergeUnavailableException
import com.bissbilanz.repository.FoodRepository
import com.bissbilanz.repository.PreferencesRepository
import com.bissbilanz.util.RatingEdit
import com.bissbilanz.util.SWISS_SOURCE_URL
import com.bissbilanz.util.formatAsInt
import com.bissbilanz.util.isSwissSource
import com.bissbilanz.util.mealForCurrentTime
import com.bissbilanz.util.toLocalizedDoubleOrNull
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.datetime.TimeZone
import kotlinx.datetime.todayIn
import org.koin.compose.koinInject
import kotlin.math.roundToInt
import kotlin.time.Clock

private fun FoodEnrichOutcome.messageRes() =
    when (this) {
        FoodEnrichOutcome.UPDATED -> R.string.food_detail_enrich_success
        FoodEnrichOutcome.UNCHANGED -> R.string.food_detail_enrich_nothing_new
        FoodEnrichOutcome.NOT_FOUND -> R.string.food_detail_enrich_not_found
    }

internal fun FoodEnrichmentException.toUiMessage(): UiMessage {
    val wait = retryAfterSeconds
    if (reason == FoodEnrichmentException.Reason.OFF_UNAVAILABLE && wait != null) {
        if (wait < 60) return UiMessage(R.plurals.food_detail_enrich_off_unavailable_seconds, listOf(wait.toInt()), wait.toInt())
        val minutes = ((wait + 59) / 60).toInt()
        return UiMessage(R.plurals.food_detail_enrich_off_unavailable_minutes, listOf(minutes), minutes)
    }
    return UiMessage(
        when (reason) {
            FoodEnrichmentException.Reason.OFFLINE -> R.string.food_detail_enrich_offline
            FoodEnrichmentException.Reason.RATE_LIMITED -> R.string.food_detail_enrich_rate_limited
            FoodEnrichmentException.Reason.NO_BARCODE -> R.string.food_detail_enrich_no_barcode
            FoodEnrichmentException.Reason.FOOD_GONE -> R.string.food_detail_enrich_food_gone
            FoodEnrichmentException.Reason.FOOD_CHANGED -> R.string.food_detail_enrich_food_changed
            FoodEnrichmentException.Reason.OFF_UNAVAILABLE -> R.string.food_detail_enrich_off_unavailable
            FoodEnrichmentException.Reason.NOT_UPLOADED -> R.string.food_detail_enrich_not_uploaded
        },
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun FoodDetailScreen(
    foodId: String,
    navController: NavController,
) {
    val foodRepo: FoodRepository = koinInject()
    val entryRepo: EntryRepository = koinInject()
    val refreshManager: RefreshManager = koinInject()
    val prefsRepo: PreferencesRepository = koinInject()
    val errorReporter: ErrorReporter = koinInject()
    val barRoutes = LocalBarRoutes.current
    val preferencesFlow = remember(prefsRepo) { prefsRepo.preferences() }
    val prefs by preferencesFlow.collectAsStateWithLifecycle(null)
    val visibleNutrients = prefs?.visibleNutrients?.toSet()
    var food by remember { mutableStateOf<Food?>(null) }
    var isLoading by remember { mutableStateOf(true) }
    var loadAttempt by remember { mutableIntStateOf(0) }
    var showLogDialog by rememberSaveable { mutableStateOf(false) }
    // The amount the screen shows and logs, in servings; the stepper shows it in the food's unit.
    var servings by rememberSaveable { mutableDoubleStateOf(1.0) }
    // What is typed into the stepper, kept as typed ("1," or empty) until it is a number again.
    var typedAmount by rememberSaveable { mutableStateOf<String?>(null) }
    var showMore by remember { mutableStateOf(false) }
    var showDeleteDialog by rememberSaveable { mutableStateOf(false) }
    var deleteConflict by remember { mutableStateOf<DeleteOutcome.Blocked?>(null) }
    var showUsage by rememberSaveable { mutableStateOf(false) }
    var showEditSheet by rememberSaveable { mutableStateOf(false) }
    var isEnriching by remember { mutableStateOf(false) }
    var enrichMessage by remember { mutableStateOf<UiMessage?>(null) }
    var showMergeTargetPicker by rememberSaveable { mutableStateOf(false) }
    var mergeTarget by remember { mutableStateOf<Food?>(null) }
    var isMerging by remember { mutableStateOf(false) }
    var ratingMessage by remember { mutableStateOf<UiMessage?>(null) }
    val scope = rememberCoroutineScope()
    val appScope: CoroutineScope = koinInject()
    val snackbarHostState = remember { SnackbarHostState() }

    val loadFailedMessage = stringResource(R.string.food_detail_load_failed)
    val logFailedMessage = stringResource(R.string.food_detail_log_failed)
    val deleteFailedMessage = stringResource(R.string.food_detail_delete_failed)
    val refreshFailedMessage = stringResource(R.string.food_detail_refresh_failed)
    val loggedMessageTemplate = stringResource(R.string.food_detail_logged)
    val mergeFailedMessage = stringResource(R.string.food_merge_failed)
    val mergeOfflineMessage = stringResource(R.string.food_merge_unavailable_offline)

    UiMessageSnackbar(enrichMessage, snackbarHostState) { enrichMessage = null }
    UiMessageSnackbar(ratingMessage, snackbarHostState) { ratingMessage = null }

    LaunchedEffect(foodId, loadAttempt) {
        isLoading = true
        try {
            food = foodRepo.getFood(foodId)
            prefsRepo.refresh()
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            errorReporter.captureException(e)
            // No snackbar: without a food the error state below says so, and with
            // one only the preferences refresh failed, which the cached ones cover.
        }
        isLoading = false
    }

    if (showLogDialog && food != null) {
        MealPickerSheet(
            onDismiss = { showLogDialog = false },
            onConfirm = { details ->
                scope.launch {
                    try {
                        entryRepo.createEntry(
                            EntryCreate(
                                foodId = food!!.id,
                                mealType = details.mealType,
                                servings = details.servings,
                                date = details.date,
                                eatenAt = details.eatenAt,
                                notes = details.notes,
                            ),
                            food = food,
                        )
                        snackbarHostState.showSnackbar(String.format(loggedMessageTemplate, food!!.name))
                    } catch (e: Exception) {
                        if (e is kotlinx.coroutines.CancellationException) throw e
                        errorReporter.captureException(e)
                        snackbarHostState.showSnackbar(logFailedMessage)
                    }
                }
                showLogDialog = false
            },
            macros = food?.let { MealPickerMacros(it.calories, it.protein, it.carbs, it.fat, it.fiber) },
            imageUrl = food?.imageUrl,
            initialServings = servings,
        )
    }

    if (showEditSheet) {
        FoodEditSheet(
            foodId = foodId,
            onDismiss = { showEditSheet = false },
            onSaved = {
                showEditSheet = false
                scope.launch { food = foodRepo.getFoodCached(foodRepo.resolveId(foodId)) ?: food }
            },
        )
    }

    if (showDeleteDialog) {
        LedgerAlertDialog(
            onDismissRequest = { showDeleteDialog = false },
            title = stringResource(R.string.food_detail_delete_title),
            text = stringResource(R.string.food_detail_delete_text, food?.name ?: ""),
            confirmButton = {
                DialogAction(
                    stringResource(R.string.action_delete),
                    onClick = {
                        showDeleteDialog = false
                        scope.launch {
                            try {
                                when (val outcome = foodRepo.deleteFoodChecked(foodId)) {
                                    DeleteOutcome.Deleted -> navController.popBackStack()
                                    is DeleteOutcome.Blocked -> deleteConflict = outcome
                                }
                            } catch (e: Exception) {
                                if (e is kotlinx.coroutines.CancellationException) throw e
                                errorReporter.captureException(e)
                                snackbarHostState.showSnackbar(deleteFailedMessage)
                            }
                        }
                    },
                    tone = DialogActionTone.Destructive,
                )
            },
            dismissButton = {
                DialogAction(stringResource(R.string.dialog_cancel), { showDeleteDialog = false }, tone = DialogActionTone.Dismiss)
            },
        )
    }

    deleteConflict?.let { conflict ->
        ForceDeleteDialog(
            outcome = conflict,
            onShowUsage = { showUsage = true },
            onConfirm = {
                deleteConflict = null
                scope.launch {
                    try {
                        foodRepo.forceDeleteFood(foodId)
                        navController.popBackStack()
                    } catch (e: Exception) {
                        if (e is kotlinx.coroutines.CancellationException) throw e
                        errorReporter.captureException(e)
                        snackbarHostState.showSnackbar(deleteFailedMessage)
                    }
                }
            },
            onCancel = { deleteConflict = null },
        )
    }

    if (showUsage) {
        WhereUsedSheet(
            title = stringResource(R.string.where_used_title_used),
            name = food?.name ?: "",
            load = { foodRepo.whereUsed(foodId) },
            onDismiss = { showUsage = false },
            onOpenEntry = { entry ->
                showUsage = false
                deleteConflict = null
                navController.navigate("daylog/${entry.date}?entry=${entry.id}")
            },
            onOpenRecipe = { recipe ->
                showUsage = false
                deleteConflict = null
                navController.navigate("recipe/${recipe.id}")
            },
            onOpenSupplement = {
                showUsage = false
                deleteConflict = null
                navController.openDestination("supplements", barRoutes)
            },
        )
    }

    if (showMergeTargetPicker && food != null) {
        // The page may still hold the temp id of a food that has uploaded since.
        val ownIds by produceState(setOf(foodId), foodId) { value = setOf(foodId, foodRepo.resolveId(foodId)) }
        FoodPickerSheet(
            title = stringResource(R.string.food_merge_pick_keeper),
            excludeIds = ownIds,
            allowOpenFoodFacts = false,
            onDismiss = { showMergeTargetPicker = false },
            onFoodSelected = { target ->
                showMergeTargetPicker = false
                mergeTarget = target
            },
        )
    }

    mergeTarget?.let { target ->
        MergeConfirmDialog(
            message = stringResource(R.string.food_merge_confirm_message, food?.name ?: "", target.name),
            isSubmitting = isMerging,
            onConfirm = {
                isMerging = true
                scope.launch {
                    try {
                        foodRepo.mergeFoods(keeperId = target.id, sourceIds = listOf(foodId))
                        refreshManager.refreshAll()
                        mergeTarget = null
                        navController.popBackStack()
                    } catch (e: FoodMergeUnavailableException) {
                        errorReporter.captureException(e)
                        snackbarHostState.showSnackbar(mergeOfflineMessage)
                        mergeTarget = null
                    } catch (e: Exception) {
                        if (e is kotlinx.coroutines.CancellationException) throw e
                        errorReporter.captureException(e)
                        snackbarHostState.showSnackbar(mergeFailedMessage)
                        mergeTarget = null
                    }
                    isMerging = false
                }
            },
            onDismiss = { mergeTarget = null },
        )
    }

    val scrollBehavior = TopAppBarDefaults.pinnedScrollBehavior()
    val meal = remember { mealForCurrentTime() }

    fun enrich() {
        val barcode = food?.barcode ?: return
        if (isEnriching) return
        isEnriching = true
        scope.launch {
            enrichMessage =
                try {
                    val result = foodRepo.enrichFood(foodId, barcode)
                    food = result.food
                    UiMessage(result.outcome.messageRes())
                } catch (e: FoodEnrichmentException) {
                    e.toUiMessage()
                } catch (e: Exception) {
                    if (e is kotlinx.coroutines.CancellationException) throw e
                    errorReporter.captureException(e)
                    UiMessage(R.string.food_detail_enrich_failed)
                }
            isEnriching = false
        }
    }

    // The app's scope, not the screen's: a note typed just before leaving is saved after it is gone.
    fun rate(edit: RatingEdit) {
        appScope.launch(Dispatchers.Main) {
            try {
                food = foodRepo.rateFood(foodId, edit) ?: food
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                errorReporter.captureException(e)
                ratingMessage = UiMessage(R.string.rating_save_failed)
            }
        }
    }

    // The bar's button logs the shown amount to the meal for the time of day, today; the
    // menu's "Log with details" keeps the full sheet (meal, day, time, note).
    fun logNow(f: Food) {
        scope.launch {
            try {
                entryRepo.createEntry(
                    EntryCreate(
                        foodId = f.id,
                        mealType = meal,
                        servings = servings,
                        date = Clock.System.todayIn(TimeZone.currentSystemDefault()).toString(),
                    ),
                    food = f,
                )
                snackbarHostState.showSnackbar(String.format(loggedMessageTemplate, f.name))
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                errorReporter.captureException(e)
                snackbarHostState.showSnackbar(logFailedMessage)
            }
        }
    }

    Scaffold(
        modifier = Modifier.nestedScroll(scrollBehavior.nestedScrollConnection),
        topBar = {
            AppTopBar(
                scrollBehavior = scrollBehavior,
                title = {},
                navigationIcon = {
                    TopBarCloseAction({ navController.popBackStack() })
                },
                actions = {
                    val f = food
                    if (f != null) {
                        HeaderIconAction(
                            if (f.isFavorite) Icons.Default.Favorite else Icons.Default.FavoriteBorder,
                            stringResource(R.string.action_favorite),
                            {
                                scope.launch {
                                    try {
                                        food = foodRepo.toggleFavorite(f.id, !f.isFavorite) ?: f.copy(isFavorite = !f.isFavorite)
                                    } catch (e: Exception) {
                                        if (e is kotlinx.coroutines.CancellationException) throw e
                                        errorReporter.captureException(e)
                                    }
                                }
                            },
                        )
                        Box {
                            HeaderIconAction(Icons.Default.MoreVert, stringResource(R.string.food_detail_more_actions), { showMore = true })
                            LedgerDropdownMenu(expanded = showMore, onDismissRequest = { showMore = false }) {
                                DropdownMenuItem(
                                    text = { Text(stringResource(R.string.food_detail_log_details)) },
                                    leadingIcon = { Icon(Icons.Default.Add, null) },
                                    onClick = {
                                        showMore = false
                                        showLogDialog = true
                                    },
                                    colors = ledgerMenuItemColors(),
                                )
                                if (f.barcode != null) {
                                    DropdownMenuItem(
                                        text = { Text(stringResource(R.string.food_detail_enrich)) },
                                        leadingIcon = { Icon(Icons.Default.AutoAwesome, null) },
                                        enabled = !isEnriching,
                                        onClick = {
                                            showMore = false
                                            enrich()
                                        },
                                        colors = ledgerMenuItemColors(),
                                    )
                                }
                                DropdownMenuItem(
                                    text = { Text(stringResource(R.string.food_detail_merge)) },
                                    leadingIcon = { Icon(Icons.AutoMirrored.Filled.CallMerge, null) },
                                    onClick = {
                                        showMore = false
                                        showMergeTargetPicker = true
                                    },
                                    colors = ledgerMenuItemColors(),
                                )
                                DropdownMenuItem(
                                    text = { Text(stringResource(R.string.action_delete), color = Ledger.colors.destructive) },
                                    leadingIcon = { Icon(Icons.Default.Delete, null, tint = Ledger.colors.destructive) },
                                    onClick = {
                                        showMore = false
                                        showDeleteDialog = true
                                    },
                                    colors = ledgerMenuItemColors(),
                                )
                            }
                        }
                        HeaderTextAction(stringResource(R.string.action_edit), { showEditSheet = true })
                    }
                },
            )
        },
        bottomBar = {
            val f = food
            if (f != null) {
                val step = 0.5
                BottomActionBar {
                    Stepper(
                        value = typedAmount ?: formatLocalizedNumber(servings * f.servingSize, 1),
                        suffix = " " + unitLabel(f.servingUnit.value),
                        onValueChange = { text ->
                            typedAmount = text
                            text.toLocalizedDoubleOrNull()?.takeIf { it > 0 && f.servingSize > 0 }?.let { servings = it / f.servingSize }
                        },
                        onDecrement = {
                            typedAmount = null
                            servings = (servings - step).coerceAtLeast(step)
                        },
                        onIncrement = {
                            typedAmount = null
                            servings += step
                        },
                        decrementEnabled = servings > step,
                        decrementDescription = stringResource(R.string.log_food_less),
                        incrementDescription = stringResource(R.string.log_food_more),
                        height = Dimens.BarButtonHeight,
                    )
                    PrimaryButton(
                        text = stringResource(R.string.food_detail_log_to, mealTypeDisplayName(meal)),
                        onClick = { logNow(f) },
                        large = true,
                        modifier = Modifier.weight(1f),
                    )
                }
            }
        },
        snackbarHost = { AppSnackbarHost(snackbarHostState) },
    ) { padding ->
        if (isLoading) {
            LoadingScreen()
        } else if (food == null) {
            Box(modifier = Modifier.fillMaxSize().padding(padding)) {
                ErrorState(message = loadFailedMessage, onRetry = { loadAttempt++ })
            }
        } else {
            PullToRefreshWrapper(
                onRefresh = {
                    refreshManager.refreshAll()
                    try {
                        food = foodRepo.getFood(foodId)
                    } catch (e: Exception) {
                        if (e is kotlinx.coroutines.CancellationException) throw e
                        errorReporter.captureException(e)
                        snackbarHostState.showSnackbar(refreshFailedMessage)
                    }
                },
                modifier = Modifier.fillMaxSize().padding(padding),
            ) {
                food?.let { f ->
                    Column(
                        modifier =
                            Modifier
                                .fillMaxSize()
                                .verticalScroll(rememberScrollState())
                                .padding(horizontal = Dimens.ScreenPadding)
                                .padding(top = 4.dp, bottom = Dimens.ScreenPadding),
                    ) {
                        if (isEnriching) {
                            LedgerProgressBar(progress = null)
                            Spacer(modifier = Modifier.height(12.dp))
                        }
                        FoodHeading(f, servings)
                        Spacer(modifier = Modifier.height(20.dp))
                        HeroFigure(
                            value = (f.calories * servings).formatAsInt(),
                            unit = stringResource(R.string.unit_kcal),
                            style = Ledger.type.display,
                        )
                        Spacer(modifier = Modifier.height(20.dp))
                        MacroSplit(f.protein, f.carbs, f.fat)
                        Spacer(modifier = Modifier.height(10.dp))
                        MacroColumns(
                            columns =
                                listOf(
                                    gramsColumn(R.string.macro_protein, f.protein * servings, Ledger.colors.protein),
                                    gramsColumn(R.string.macro_carbs, f.carbs * servings, Ledger.colors.carbs),
                                    gramsColumn(R.string.macro_fat, f.fat * servings, Ledger.colors.fat),
                                    gramsColumn(R.string.macro_fiber, f.fiber * servings, Ledger.colors.fiber),
                                ),
                        )

                        Spacer(modifier = Modifier.height(Dimens.CardGap))
                        RatingSection(rating = f.rating, note = f.ratingNote, onEdit = ::rate)

                        ExtendedNutrientSections(food = f, visibleNutrients = visibleNutrients, servings = servings)

                        FoodQualityCard(f)

                        if (isSwissSource(f.brand)) {
                            Spacer(modifier = Modifier.height(12.dp))
                            SwissFoodAttribution(
                                stringResource(
                                    R.string.food_search_swiss_values_from,
                                    stringResource(R.string.food_search_swiss_source_name),
                                ),
                                SWISS_SOURCE_URL,
                            )
                        }
                    }
                }
            }
        }
    }
}

/** Brand and the amount shown as the eyebrow, the name below at 30sp, the photo beside them. */
@Composable
private fun FoodHeading(
    food: Food,
    servings: Double,
) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            val amount =
                stringResource(
                    R.string.food_detail_per_amount,
                    servingLabel(food.servingSize * servings, unitLabel(food.servingUnit.value)),
                )
            Eyebrow(listOfNotNull(food.brand?.takeIf { it.isNotBlank() }, amount).joinToString(" · "), maxLines = 2)
            Text(food.name, style = Ledger.type.titleLarge, color = Ledger.colors.ink)
        }
        food.imageUrl?.let { url ->
            FoodImage(
                imageUrl = url,
                contentDescription = food.name,
                modifier = Modifier.size(64.dp).clip(RoundedCornerShape(Dimens.ControlRadius)),
            )
        }
    }
}

/** Calories by macro (protein and carbs at 4 kcal/g, fat at 9) as a split bar. */
@Composable
private fun MacroSplit(
    protein: Double,
    carbs: Double,
    fat: Double,
) {
    val p = protein * 4
    val c = carbs * 4
    val f = fat * 9
    val total = (p + c + f).takeIf { it > 0 } ?: 1.0

    fun pct(v: Double) = (v / total * 100).roundToInt()
    MacroSplitBar(
        segments =
            listOf(
                SplitSegment((p / total).toFloat(), Ledger.colors.protein),
                SplitSegment((c / total).toFloat(), Ledger.colors.carbs),
                SplitSegment((f / total).toFloat(), Ledger.colors.fat),
            ),
        contentDescription = stringResource(R.string.food_detail_split_description, pct(p), pct(c), pct(f)),
    )
}

@Composable
private fun gramsColumn(
    labelRes: Int,
    grams: Double,
    color: Color,
) = MacroColumn(
    label = stringResource(labelRes),
    value = formatLocalizedNumber(grams, 1),
    suffix = " g",
    color = color,
)

/** A group of nutrients as a ledger: section header, then one row per nutrient. */
@Composable
fun NutrientCategoryCard(
    title: String,
    nutrients: List<Pair<String, Pair<Double, String>>>,
) {
    Column(modifier = Modifier.fillMaxWidth()) {
        SectionHeader(title)
        nutrients.forEachIndexed { index, (label, valueUnit) ->
            MacroRow(label, valueUnit.first, valueUnit.second, divider = index != nutrients.lastIndex)
        }
    }
}

/**
 * Renders the extended-nutrient category cards (fat breakdown, sugars & carbs, minerals,
 * vitamins, other) for a [food]. Values are multiplied by [servings] (1.0 = per single
 * serving). When [visibleNutrients] is non-null, only nutrients whose key is in the set are
 * shown; null shows every nutrient the food has. Empty categories are omitted.
 */
@Composable
fun ExtendedNutrientSections(
    food: Food,
    visibleNutrients: Set<String>?,
    servings: Double = 1.0,
) {
    val nutrientKeyMap =
        mapOf(
            stringResource(R.string.nutrient_saturated_fat) to "saturatedFat",
            stringResource(R.string.nutrient_monounsaturated_fat) to "monounsaturatedFat",
            stringResource(R.string.nutrient_polyunsaturated_fat) to "polyunsaturatedFat",
            stringResource(R.string.nutrient_trans_fat) to "transFat",
            stringResource(R.string.nutrient_cholesterol) to "cholesterol",
            stringResource(R.string.nutrient_omega3) to "omega3",
            stringResource(R.string.nutrient_omega6) to "omega6",
            stringResource(R.string.nutrient_sugar) to "sugar",
            stringResource(R.string.nutrient_added_sugars) to "addedSugars",
            stringResource(R.string.nutrient_sugar_alcohols) to "sugarAlcohols",
            stringResource(R.string.nutrient_starch) to "starch",
            stringResource(R.string.nutrient_sodium) to "sodium",
            stringResource(R.string.nutrient_potassium) to "potassium",
            stringResource(R.string.nutrient_calcium) to "calcium",
            stringResource(R.string.nutrient_iron) to "iron",
            stringResource(R.string.nutrient_magnesium) to "magnesium",
            stringResource(R.string.nutrient_phosphorus) to "phosphorus",
            stringResource(R.string.nutrient_zinc) to "zinc",
            stringResource(R.string.nutrient_copper) to "copper",
            stringResource(R.string.nutrient_manganese) to "manganese",
            stringResource(R.string.nutrient_selenium) to "selenium",
            stringResource(R.string.nutrient_iodine) to "iodine",
            stringResource(R.string.nutrient_fluoride) to "fluoride",
            stringResource(R.string.nutrient_chromium) to "chromium",
            stringResource(R.string.nutrient_molybdenum) to "molybdenum",
            stringResource(R.string.nutrient_chloride) to "chloride",
            stringResource(R.string.nutrient_vitamin_a) to "vitaminA",
            stringResource(R.string.nutrient_vitamin_c) to "vitaminC",
            stringResource(R.string.nutrient_vitamin_d) to "vitaminD",
            stringResource(R.string.nutrient_vitamin_e) to "vitaminE",
            stringResource(R.string.nutrient_vitamin_k) to "vitaminK",
            stringResource(R.string.nutrient_vitamin_b1) to "vitaminB1",
            stringResource(R.string.nutrient_vitamin_b2) to "vitaminB2",
            stringResource(R.string.nutrient_vitamin_b3) to "vitaminB3",
            stringResource(R.string.nutrient_vitamin_b5) to "vitaminB5",
            stringResource(R.string.nutrient_vitamin_b6) to "vitaminB6",
            stringResource(R.string.nutrient_vitamin_b7) to "vitaminB7",
            stringResource(R.string.nutrient_vitamin_b9) to "vitaminB9",
            stringResource(R.string.nutrient_vitamin_b12) to "vitaminB12",
            stringResource(R.string.nutrient_caffeine) to "caffeine",
            stringResource(R.string.nutrient_alcohol) to "alcohol",
            stringResource(R.string.nutrient_water) to "water",
            stringResource(R.string.nutrient_salt) to "salt",
        )

    fun List<Pair<String, Pair<Double, String>>>.filterVisible() =
        if (visibleNutrients == null) {
            this
        } else {
            filter { (name, _) -> nutrientKeyMap[name]?.let { it in visibleNutrients } != false }
        }

    // Fat Breakdown
    val fatNutrients =
        listOfNotNull(
            food.saturatedFat?.let { stringResource(R.string.nutrient_saturated_fat) to Pair(it * servings, "g") },
            food.monounsaturatedFat?.let { stringResource(R.string.nutrient_monounsaturated_fat) to Pair(it * servings, "g") },
            food.polyunsaturatedFat?.let { stringResource(R.string.nutrient_polyunsaturated_fat) to Pair(it * servings, "g") },
            food.transFat?.let { stringResource(R.string.nutrient_trans_fat) to Pair(it * servings, "g") },
            food.cholesterol?.let { stringResource(R.string.nutrient_cholesterol) to Pair(it * servings, "mg") },
            food.omega3?.let { stringResource(R.string.nutrient_omega3) to Pair(it * servings, "g") },
            food.omega6?.let { stringResource(R.string.nutrient_omega6) to Pair(it * servings, "g") },
        )
    val filteredFatNutrients = fatNutrients.filterVisible()
    if (filteredFatNutrients.isNotEmpty()) {
        Spacer(modifier = Modifier.height(Dimens.CardGap))
        NutrientCategoryCard(stringResource(R.string.nutrient_category_fat_breakdown), filteredFatNutrients)
    }

    // Sugar & Carbs
    val sugarNutrients =
        listOfNotNull(
            food.sugar?.let { stringResource(R.string.nutrient_sugar) to Pair(it * servings, "g") },
            food.addedSugars?.let { stringResource(R.string.nutrient_added_sugars) to Pair(it * servings, "g") },
            food.sugarAlcohols?.let { stringResource(R.string.nutrient_sugar_alcohols) to Pair(it * servings, "g") },
            food.starch?.let { stringResource(R.string.nutrient_starch) to Pair(it * servings, "g") },
        )
    val filteredSugarNutrients = sugarNutrients.filterVisible()
    if (filteredSugarNutrients.isNotEmpty()) {
        Spacer(modifier = Modifier.height(Dimens.CardGap))
        NutrientCategoryCard(stringResource(R.string.nutrient_category_sugar_carb), filteredSugarNutrients)
    }

    // Minerals
    val mineralNutrients =
        listOfNotNull(
            food.sodium?.let { stringResource(R.string.nutrient_sodium) to Pair(it * servings, "mg") },
            food.potassium?.let { stringResource(R.string.nutrient_potassium) to Pair(it * servings, "mg") },
            food.calcium?.let { stringResource(R.string.nutrient_calcium) to Pair(it * servings, "mg") },
            food.iron?.let { stringResource(R.string.nutrient_iron) to Pair(it * servings, "mg") },
            food.magnesium?.let { stringResource(R.string.nutrient_magnesium) to Pair(it * servings, "mg") },
            food.phosphorus?.let { stringResource(R.string.nutrient_phosphorus) to Pair(it * servings, "mg") },
            food.zinc?.let { stringResource(R.string.nutrient_zinc) to Pair(it * servings, "mg") },
            food.copper?.let { stringResource(R.string.nutrient_copper) to Pair(it * servings, "mg") },
            food.manganese?.let { stringResource(R.string.nutrient_manganese) to Pair(it * servings, "mg") },
            food.selenium?.let { stringResource(R.string.nutrient_selenium) to Pair(it * servings, "mcg") },
            food.iodine?.let { stringResource(R.string.nutrient_iodine) to Pair(it * servings, "mcg") },
            food.fluoride?.let { stringResource(R.string.nutrient_fluoride) to Pair(it * servings, "mg") },
            food.chromium?.let { stringResource(R.string.nutrient_chromium) to Pair(it * servings, "mcg") },
            food.molybdenum?.let { stringResource(R.string.nutrient_molybdenum) to Pair(it * servings, "mcg") },
            food.chloride?.let { stringResource(R.string.nutrient_chloride) to Pair(it * servings, "mg") },
        )
    val filteredMineralNutrients = mineralNutrients.filterVisible()
    if (filteredMineralNutrients.isNotEmpty()) {
        Spacer(modifier = Modifier.height(Dimens.CardGap))
        NutrientCategoryCard(stringResource(R.string.nutrient_category_mineral), filteredMineralNutrients)
    }

    // Vitamins
    val vitaminNutrients =
        listOfNotNull(
            food.vitaminA?.let { stringResource(R.string.nutrient_vitamin_a) to Pair(it * servings, "mcg") },
            food.vitaminC?.let { stringResource(R.string.nutrient_vitamin_c) to Pair(it * servings, "mg") },
            food.vitaminD?.let { stringResource(R.string.nutrient_vitamin_d) to Pair(it * servings, "mcg") },
            food.vitaminE?.let { stringResource(R.string.nutrient_vitamin_e) to Pair(it * servings, "mg") },
            food.vitaminK?.let { stringResource(R.string.nutrient_vitamin_k) to Pair(it * servings, "mcg") },
            food.vitaminB1?.let { stringResource(R.string.nutrient_vitamin_b1) to Pair(it * servings, "mg") },
            food.vitaminB2?.let { stringResource(R.string.nutrient_vitamin_b2) to Pair(it * servings, "mg") },
            food.vitaminB3?.let { stringResource(R.string.nutrient_vitamin_b3) to Pair(it * servings, "mg") },
            food.vitaminB5?.let { stringResource(R.string.nutrient_vitamin_b5) to Pair(it * servings, "mg") },
            food.vitaminB6?.let { stringResource(R.string.nutrient_vitamin_b6) to Pair(it * servings, "mg") },
            food.vitaminB7?.let { stringResource(R.string.nutrient_vitamin_b7) to Pair(it * servings, "mcg") },
            food.vitaminB9?.let { stringResource(R.string.nutrient_vitamin_b9) to Pair(it * servings, "mcg") },
            food.vitaminB12?.let { stringResource(R.string.nutrient_vitamin_b12) to Pair(it * servings, "mcg") },
        )
    val filteredVitaminNutrients = vitaminNutrients.filterVisible()
    if (filteredVitaminNutrients.isNotEmpty()) {
        Spacer(modifier = Modifier.height(Dimens.CardGap))
        NutrientCategoryCard(stringResource(R.string.nutrient_category_vitamin), filteredVitaminNutrients)
    }

    // Other
    val otherNutrients =
        listOfNotNull(
            food.caffeine?.let { stringResource(R.string.nutrient_caffeine) to Pair(it * servings, "mg") },
            food.alcohol?.let { stringResource(R.string.nutrient_alcohol) to Pair(it * servings, "g") },
            food.water?.let { stringResource(R.string.nutrient_water) to Pair(it * servings, "ml") },
            food.salt?.let { stringResource(R.string.nutrient_salt) to Pair(it * servings, "g") },
        )
    val filteredOtherNutrients = otherNutrients.filterVisible()
    if (filteredOtherNutrients.isNotEmpty()) {
        Spacer(modifier = Modifier.height(Dimens.CardGap))
        NutrientCategoryCard(stringResource(R.string.nutrient_category_other), filteredOtherNutrients)
    }
}

/** A nutrient line: label, mono amount and unit in the secondary colour, hairline below. */
@Composable
fun MacroRow(
    label: String,
    value: Double,
    unit: String,
    @Suppress("UNUSED_PARAMETER") color: Color = Ledger.colors.ink,
    divider: Boolean = true,
) {
    LedgerRow(
        label = label,
        value = "${formatLocalizedNumber(value, if (value < 10) 1 else 0)} $unit",
        minHeight = 38.dp,
        divider = divider,
    )
}

@Composable
fun FoodQualityCard(food: Food) {
    val hasQualityInfo =
        food.nutriScore != null ||
            food.novaGroup != null ||
            !food.additives.isNullOrEmpty() ||
            !food.ingredientsText.isNullOrBlank() ||
            food.barcode != null

    if (!hasQualityInfo) return

    Spacer(modifier = Modifier.height(Dimens.CardGap))
    SectionHeader(stringResource(R.string.food_detail_quality))
    val hasNova = food.novaGroup in 1..4
    val hasAdditives = !food.additives.isNullOrEmpty()
    val hasIngredients = !food.ingredientsText.isNullOrBlank()
    val hasBarcode = food.barcode != null
    food.nutriScore?.let { score ->
        LedgerRow(
            label = stringResource(R.string.food_detail_nutriscore),
            divider = hasNova || hasAdditives || hasIngredients || hasBarcode,
            trailing = { NutriScoreLetters(score) },
        )
    }
    food.novaGroup?.let { group -> NovaGroupRow(group, divider = hasAdditives || hasIngredients || hasBarcode) }
    if (hasAdditives) {
        AdditivesSection(food.additives!!, divider = hasIngredients || hasBarcode)
    }
    food.ingredientsText?.takeIf { it.isNotBlank() }?.let { text ->
        IngredientsSection(text, divider = hasBarcode)
    }
    food.barcode?.let { barcode ->
        LedgerRow(label = stringResource(R.string.food_detail_barcode), value = barcode, divider = false)
    }
}

/** The five Nutri-Score letters, the food's own one on its official colour. */
@Composable
private fun NutriScoreLetters(score: String) {
    val letters = listOf("A", "B", "C", "D", "E")
    val activeIndex = letters.indexOfFirst { it.equals(score, ignoreCase = true) }
    Row(horizontalArrangement = Arrangement.spacedBy(2.dp), verticalAlignment = Alignment.CenterVertically) {
        letters.forEachIndexed { index, letter ->
            val active = index == activeIndex
            Box(
                modifier =
                    Modifier
                        .size(22.dp)
                        .clip(RoundedCornerShape(Dimens.BarRadius * 2))
                        .background(if (active) NutriScoreColors[index] else Color.Transparent),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    letter,
                    style = Ledger.type.meta,
                    fontWeight = if (active) FontWeight.SemiBold else FontWeight.Normal,
                    color = if (active) onScaleColor(NutriScoreColors[index]) else Ledger.colors.tertiary,
                )
            }
        }
    }
}

@Composable
private fun NovaGroupRow(
    group: Int,
    divider: Boolean,
) {
    val description =
        when (group) {
            1 -> stringResource(R.string.food_detail_nova_1)
            2 -> stringResource(R.string.food_detail_nova_2)
            3 -> stringResource(R.string.food_detail_nova_3)
            4 -> stringResource(R.string.food_detail_nova_4)
            else -> return
        }
    LedgerRow(
        label = stringResource(R.string.food_detail_nova_group),
        suffix = description,
        divider = divider,
        trailing = {
            Box(
                modifier =
                    Modifier
                        .size(22.dp)
                        .clip(RoundedCornerShape(Dimens.BarRadius * 2))
                        .background(NovaColors[group - 1]),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    group.toString(),
                    style = Ledger.type.meta,
                    fontWeight = FontWeight.SemiBold,
                    color = onScaleColor(NovaColors[group - 1]),
                )
            }
        },
    )
}

@Composable
private fun AdditivesSection(
    additives: List<String>,
    divider: Boolean,
) {
    LedgerRow(
        label = stringResource(R.string.food_detail_additives),
        value = additives.size.toString(),
        divider = false,
    )
    Column(modifier = Modifier.padding(bottom = 8.dp), verticalArrangement = Arrangement.spacedBy(2.dp)) {
        additives.forEach { additive ->
            Text(formatAdditive(additive), style = Ledger.type.label, color = Ledger.colors.secondary)
        }
    }
    if (divider) HairlineRule()
}

private fun formatAdditive(raw: String): String {
    var text = raw.trim()
    if (text.startsWith("en:")) {
        text = text.removePrefix("en:")
    }
    val parts = text.split(" - ", limit = 2)
    if (parts.size == 2) {
        val code = parts[0].trim().uppercase()
        val name = parts[1].trim().replaceFirstChar { it.uppercaseChar() }
        return "$code - $name"
    }
    return text.uppercase()
}

@Composable
private fun IngredientsSection(
    text: String,
    divider: Boolean,
) {
    var expanded by remember { mutableStateOf(false) }
    val isLong = text.length > 150

    Column(
        modifier =
            Modifier
                .fillMaxWidth()
                .then(if (isLong) Modifier.clickable { expanded = !expanded } else Modifier)
                .padding(vertical = 10.dp)
                .animateContentSize(),
        verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(
                stringResource(R.string.food_detail_ingredients),
                style = Ledger.type.bodyDense,
                color = Ledger.colors.ink,
                modifier = Modifier.weight(1f),
            )
            if (isLong) {
                Icon(
                    Icons.Default.ExpandMore,
                    contentDescription = stringResource(if (expanded) R.string.food_detail_collapse else R.string.food_detail_expand),
                    modifier = Modifier.size(18.dp).rotate(if (expanded) 180f else 0f),
                    tint = Ledger.colors.tertiary,
                )
            }
        }
        Text(
            text,
            style = Ledger.type.label,
            color = Ledger.colors.secondary,
            maxLines = if (isLong && !expanded) 3 else Int.MAX_VALUE,
            overflow = TextOverflow.Ellipsis,
        )
    }
    if (divider) HairlineRule()
}
