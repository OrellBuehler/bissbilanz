package com.bissbilanz.android.ui.screens

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.Restaurant
import androidx.compose.material.icons.filled.Share
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavController
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.BuildConfig
import com.bissbilanz.android.R
import com.bissbilanz.android.StoreScreenshots
import com.bissbilanz.android.sync.RefreshManager
import com.bissbilanz.android.ui.components.AppSnackbarHost
import com.bissbilanz.android.ui.components.AppTopBar
import com.bissbilanz.android.ui.components.BottomActionBar
import com.bissbilanz.android.ui.components.CalorieSplitBar
import com.bissbilanz.android.ui.components.DetailHeading
import com.bissbilanz.android.ui.components.DialogAction
import com.bissbilanz.android.ui.components.DialogActionTone
import com.bissbilanz.android.ui.components.ErrorState
import com.bissbilanz.android.ui.components.FoodImage
import com.bissbilanz.android.ui.components.FoodPackageExportSheet
import com.bissbilanz.android.ui.components.GramsMacroColumns
import com.bissbilanz.android.ui.components.HairlineRule
import com.bissbilanz.android.ui.components.HeaderIconAction
import com.bissbilanz.android.ui.components.HeaderTextAction
import com.bissbilanz.android.ui.components.HeroFigure
import com.bissbilanz.android.ui.components.LedgerAlertDialog
import com.bissbilanz.android.ui.components.LedgerDropdownMenu
import com.bissbilanz.android.ui.components.LedgerProgressBar
import com.bissbilanz.android.ui.components.LedgerRow
import com.bissbilanz.android.ui.components.LoadingScreen
import com.bissbilanz.android.ui.components.MealPickerMacros
import com.bissbilanz.android.ui.components.MealPickerSheet
import com.bissbilanz.android.ui.components.PrimaryButton
import com.bissbilanz.android.ui.components.PullToRefreshWrapper
import com.bissbilanz.android.ui.components.RatingSection
import com.bissbilanz.android.ui.components.RecipeDeleteBlockedDialog
import com.bissbilanz.android.ui.components.RecipeEditSheet
import com.bissbilanz.android.ui.components.SecondaryButton
import com.bissbilanz.android.ui.components.SectionHeader
import com.bissbilanz.android.ui.components.Stepper
import com.bissbilanz.android.ui.components.TopBarCloseAction
import com.bissbilanz.android.ui.components.WhereUsedSheet
import com.bissbilanz.android.ui.components.ledgerMenuItemColors
import com.bissbilanz.android.ui.components.mealTypeDisplayName
import com.bissbilanz.android.ui.components.unitLabel
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.viewmodels.FoodPackageViewModel
import com.bissbilanz.android.ui.viewmodels.UiMessage
import com.bissbilanz.android.ui.viewmodels.UiMessageSnackbar
import com.bissbilanz.android.util.formatLocalizedNumber
import com.bissbilanz.api.generated.model.RecipeStep
import com.bissbilanz.model.EntryCreate
import com.bissbilanz.model.Recipe
import com.bissbilanz.repository.DeleteOutcome
import com.bissbilanz.repository.EntryRepository
import com.bissbilanz.repository.FoodRepository
import com.bissbilanz.repository.RecipeRepository
import com.bissbilanz.util.RatingEdit
import com.bissbilanz.util.caloriesPerHundredGrams
import com.bissbilanz.util.cookedWeightServingSize
import com.bissbilanz.util.formatAsInt
import com.bissbilanz.util.mealForCurrentTime
import com.bissbilanz.util.toLocalizedDoubleOrNull
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import kotlinx.datetime.TimeZone
import kotlinx.datetime.todayIn
import org.koin.androidx.compose.koinViewModel
import org.koin.compose.koinInject
import kotlin.time.Clock

private const val SERVING_STEP = 0.5

/**
 * A recipe laid out like Food detail: the per-serving calorie figure for the amount on the
 * stepper, the macro split, then ledgers of ingredients, steps and the whole batch. The
 * bottom bar logs the amount to the meal for the time of day; "Log with details" in the
 * menu opens the full log sheet.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun RecipeDetailScreen(
    recipeId: String,
    navController: NavController,
    savedStateHandle: SavedStateHandle? = null,
) {
    val recipeRepo: RecipeRepository = koinInject()
    val entryRepo: EntryRepository = koinInject()
    val foodRepo: FoodRepository = koinInject()
    val refreshManager: RefreshManager = koinInject()
    val errorReporter: ErrorReporter = koinInject()
    val packageViewModel: FoodPackageViewModel = koinViewModel()
    var showShareSheet by rememberSaveable { mutableStateOf(false) }
    var recipe by remember { mutableStateOf<Recipe?>(null) }
    var foodNames by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
    var isLoading by remember { mutableStateOf(true) }
    var loadAttempt by remember { mutableIntStateOf(0) }
    var showLogDialog by rememberSaveable { mutableStateOf(false) }
    var showDeleteDialog by rememberSaveable { mutableStateOf(false) }
    var deleteConflict by remember { mutableStateOf<DeleteOutcome.Blocked?>(null) }
    var showUsage by rememberSaveable { mutableStateOf(false) }
    var showEditSheet by rememberSaveable { mutableStateOf(false) }
    var showMore by remember { mutableStateOf(false) }
    // The amount the screen shows and logs, in servings.
    var servings by rememberSaveable { mutableDoubleStateOf(1.0) }
    // What is typed into the stepper, kept as typed ("1," or empty) until it is a number again.
    var typedServings by rememberSaveable { mutableStateOf<String?>(null) }
    // A recipe opened right after it was created (e.g. a duplicate) still has its temp id;
    // once loaded, its row carries the server id the create got.
    val currentId = recipe?.id ?: recipeId
    var ratingMessage by remember { mutableStateOf<UiMessage?>(null) }
    val scope = rememberCoroutineScope()
    val appScope: CoroutineScope = koinInject()
    val snackbarHostState = remember { SnackbarHostState() }
    UiMessageSnackbar(ratingMessage, snackbarHostState) { ratingMessage = null }

    val loadFailedMessage = stringResource(R.string.recipe_detail_load_failed)
    val refreshFailedMessage = stringResource(R.string.recipe_detail_refresh_failed)
    val loggedMessageTemplate = stringResource(R.string.food_detail_logged)
    val logFailedMessage = stringResource(R.string.recipe_list_log_failed)
    val deleteFailedMessage = stringResource(R.string.recipe_detail_delete_failed)
    val duplicateFailedMessage = stringResource(R.string.recipe_detail_duplicate_failed)
    val copyNameTemplate = stringResource(R.string.recipe_copy_name_format)
    var isDuplicating by remember { mutableStateOf(false) }

    // "Log this recipe" on the last cooking page comes back here and opens the same sheet
    // the Log button does.
    val logFlow =
        remember(savedStateHandle) {
            savedStateHandle?.getStateFlow(NAV_KEY_LOG_RECIPE_AFTER_COOKING, false) ?: MutableStateFlow(false)
        }
    val logAfterCooking by logFlow.collectAsStateWithLifecycle()
    LaunchedEffect(logAfterCooking, recipe) {
        if (logAfterCooking && recipe != null) {
            showLogDialog = true
            savedStateHandle?.set(NAV_KEY_LOG_RECIPE_AFTER_COOKING, false)
        }
    }

    // Debug-only: the design review screenshots open the edit or log sheet over the recipe.
    if (BuildConfig.DEBUG) {
        val screenshotSheet by StoreScreenshots.recipeSheet.collectAsStateWithLifecycle()
        LaunchedEffect(screenshotSheet, recipe) {
            if (recipe == null) return@LaunchedEffect
            when (screenshotSheet) {
                StoreScreenshots.SHEET_EDIT -> showEditSheet = true
                StoreScreenshots.SHEET_LOG -> showLogDialog = true
                StoreScreenshots.SHEET_DELETE -> showDeleteDialog = true
                // The edit sheet opens its ingredient picker or "Add from recipe" and claims the request.
                StoreScreenshots.SHEET_PICKER, StoreScreenshots.SHEET_SOURCE -> {
                    showEditSheet = true
                    return@LaunchedEffect
                }
                else -> return@LaunchedEffect
            }
            StoreScreenshots.consumeRecipeSheet()
        }
    }

    // getRecipe already falls back to the cache, so a failure here leaves nothing to show:
    // the error state with a retry replaces the content.
    LaunchedEffect(recipeId, loadAttempt) {
        isLoading = true
        try {
            recipe = recipeRepo.getRecipe(recipeId)
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            errorReporter.captureException(e)
        }
        isLoading = false
    }

    // The server's recipe response has no embedded `food` on ingredients — resolve each
    // one's name through FoodRepository (cache first, then network) instead of showing
    // the raw foodId. An ingredient whose food can't be resolved falls back to a generic
    // placeholder rather than being hidden.
    LaunchedEffect(recipe?.ingredients) {
        val ids =
            recipe
                ?.ingredients
                ?.map { it.foodId }
                ?.distinct()
                .orEmpty()
        val resolved = mutableMapOf<String, String>()
        for (id in ids) {
            val food =
                foodRepo.getFoodCached(id) ?: try {
                    foodRepo.getFood(id)
                } catch (e: Exception) {
                    if (e is kotlinx.coroutines.CancellationException) throw e
                    errorReporter.captureException(e)
                    null
                }
            if (food != null) resolved[id] = food.name
        }
        foodNames = resolved
    }

    // The app's scope, not the screen's: a note typed just before leaving is saved after it is gone.
    fun rate(edit: RatingEdit) {
        appScope.launch(Dispatchers.Main) {
            try {
                recipe = recipeRepo.rateRecipe(currentId, edit)
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                errorReporter.captureException(e)
                ratingMessage = UiMessage(R.string.rating_save_failed)
            }
        }
    }

    if (showEditSheet) {
        RecipeEditSheet(
            recipeId = currentId,
            onDismiss = { showEditSheet = false },
            onSaved = {
                showEditSheet = false
                scope.launch {
                    try {
                        recipe = recipeRepo.getRecipe(currentId)
                    } catch (e: Exception) {
                        if (e is kotlinx.coroutines.CancellationException) throw e
                        errorReporter.captureException(e)
                        snackbarHostState.showSnackbar(refreshFailedMessage)
                    }
                }
            },
        )
    }

    if (showLogDialog && recipe != null) {
        MealPickerSheet(
            onDismiss = { showLogDialog = false },
            onConfirm = { details ->
                scope.launch {
                    try {
                        entryRepo.createEntry(
                            EntryCreate(
                                recipeId = recipe!!.id,
                                mealType = details.mealType,
                                servings = details.servings,
                                date = details.date,
                                eatenAt = details.eatenAt,
                                notes = details.notes,
                            ),
                            recipe = recipe,
                        )
                        snackbarHostState.showSnackbar(String.format(loggedMessageTemplate, recipe!!.name))
                    } catch (e: Exception) {
                        if (e is kotlinx.coroutines.CancellationException) throw e
                        errorReporter.captureException(e)
                        snackbarHostState.showSnackbar(logFailedMessage)
                    }
                }
                showLogDialog = false
            },
            macros = recipe?.let { MealPickerMacros(it.calories, it.protein, it.carbs, it.fat, it.fiber) },
            imageUrl = recipe?.imageUrl,
            initialServings = servings,
            gramsPerServing = recipe?.let { cookedWeightServingSize(it.cookedWeight, it.totalServings) },
            subject = recipe?.name,
        )
    }

    if (showDeleteDialog) {
        LedgerAlertDialog(
            onDismissRequest = { showDeleteDialog = false },
            title = stringResource(R.string.recipe_detail_delete_title),
            body = { Text(stringResource(R.string.recipe_detail_delete_text, recipe?.name ?: "")) },
            confirmButton = {
                DialogAction(
                    text = stringResource(R.string.action_delete),
                    tone = DialogActionTone.Destructive,
                    onClick = {
                        showDeleteDialog = false
                        scope.launch {
                            try {
                                when (val outcome = recipeRepo.deleteRecipeChecked(currentId)) {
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
                )
            },
            dismissButton = {
                DialogAction(
                    stringResource(R.string.dialog_cancel),
                    { showDeleteDialog = false },
                    tone = DialogActionTone.Dismiss,
                )
            },
        )
    }

    deleteConflict?.let { conflict ->
        RecipeDeleteBlockedDialog(
            outcome = conflict,
            onShowUsage = {
                deleteConflict = null
                showUsage = true
            },
            onDismiss = { deleteConflict = null },
        )
    }

    if (showUsage) {
        WhereUsedSheet(
            title = stringResource(R.string.where_used_title_logged),
            name = recipe?.name ?: "",
            load = { recipeRepo.whereUsed(currentId) },
            onDismiss = { showUsage = false },
            onOpenEntry = { entry ->
                showUsage = false
                navController.navigate("daylog/${entry.date}?entry=${entry.id}")
            },
        )
    }

    if (showShareSheet) {
        // After process death the view model starts empty: set the export up again.
        LaunchedEffect(Unit) {
            val export = packageViewModel.exportState.value
            if (!export.recipesOnly || export.recipeIds != listOf(currentId)) {
                packageViewModel.startExport(recipeIds = listOf(currentId), recipesOnly = true)
            }
        }
        FoodPackageExportSheet(viewModel = packageViewModel, onDismiss = { showShareSheet = false })
    }

    val scrollBehavior = TopAppBarDefaults.pinnedScrollBehavior()
    val meal = remember { mealForCurrentTime() }

    // The bar's button logs the shown amount to the meal for the time of day, today; the
    // menu's "Log with details" keeps the full sheet (meal, day, time, note).
    fun logNow(r: Recipe) {
        scope.launch {
            try {
                entryRepo.createEntry(
                    EntryCreate(
                        recipeId = r.id,
                        mealType = meal,
                        servings = servings,
                        date = Clock.System.todayIn(TimeZone.currentSystemDefault()).toString(),
                    ),
                    recipe = r,
                )
                snackbarHostState.showSnackbar(String.format(loggedMessageTemplate, r.name))
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                errorReporter.captureException(e)
                snackbarHostState.showSnackbar(logFailedMessage)
            }
        }
    }

    fun duplicate(r: Recipe) {
        isDuplicating = true
        scope.launch {
            try {
                val copy = recipeRepo.duplicateRecipe(currentId, String.format(copyNameTemplate, r.name))
                navController.navigate("recipe/${copy.id}")
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                errorReporter.captureException(e)
                snackbarHostState.showSnackbar(duplicateFailedMessage)
            }
            isDuplicating = false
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
                    val r = recipe
                    if (r != null) {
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
                                DropdownMenuItem(
                                    text = { Text(stringResource(R.string.recipe_detail_duplicate)) },
                                    leadingIcon = { Icon(Icons.Default.ContentCopy, null) },
                                    enabled = !isDuplicating,
                                    onClick = {
                                        showMore = false
                                        duplicate(r)
                                    },
                                    colors = ledgerMenuItemColors(),
                                )
                                DropdownMenuItem(
                                    text = { Text(stringResource(R.string.food_package_share_recipe)) },
                                    leadingIcon = { Icon(Icons.Default.Share, null) },
                                    onClick = {
                                        showMore = false
                                        packageViewModel.startExport(recipeIds = listOf(currentId), recipesOnly = true)
                                        showShareSheet = true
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
                        HeaderTextAction(
                            stringResource(R.string.action_edit),
                            { showEditSheet = true },
                        )
                    }
                },
            )
        },
        bottomBar = {
            val r = recipe
            if (r != null) {
                BottomActionBar {
                    Stepper(
                        value = typedServings ?: formatLocalizedNumber(servings, 2),
                        suffix = " ×",
                        onValueChange = { text ->
                            typedServings = text
                            text.toLocalizedDoubleOrNull()?.takeIf { it > 0 }?.let { servings = it }
                        },
                        onDecrement = {
                            typedServings = null
                            servings = (servings - SERVING_STEP).coerceAtLeast(SERVING_STEP)
                        },
                        onIncrement = {
                            typedServings = null
                            servings += SERVING_STEP
                        },
                        decrementEnabled = servings > SERVING_STEP,
                        decrementDescription = stringResource(R.string.log_food_less),
                        incrementDescription = stringResource(R.string.log_food_more),
                        height = Dimens.BarButtonHeight,
                    )
                    PrimaryButton(
                        text = stringResource(R.string.food_detail_log_to, mealTypeDisplayName(meal)),
                        onClick = { logNow(r) },
                        large = true,
                        modifier = Modifier.weight(1f),
                    )
                }
            }
        },
        snackbarHost = { AppSnackbarHost(snackbarHostState) },
    ) { padding ->
        if (isLoading && recipe == null) {
            LoadingScreen()
        } else if (recipe == null) {
            Box(modifier = Modifier.fillMaxSize().padding(padding)) {
                ErrorState(loadFailedMessage, onRetry = { loadAttempt++ })
            }
        } else {
            PullToRefreshWrapper(
                onRefresh = {
                    refreshManager.refreshAll()
                    try {
                        recipe = recipeRepo.getRecipe(currentId)
                    } catch (e: Exception) {
                        if (e is kotlinx.coroutines.CancellationException) throw e
                        errorReporter.captureException(e)
                        snackbarHostState.showSnackbar(refreshFailedMessage)
                    }
                },
                modifier = Modifier.fillMaxSize().padding(padding),
            ) {
                recipe?.let { r ->
                    Column(
                        modifier =
                            Modifier
                                .fillMaxSize()
                                .verticalScroll(rememberScrollState())
                                .padding(horizontal = Dimens.ScreenPadding)
                                .padding(top = 4.dp, bottom = Dimens.ScreenPadding),
                    ) {
                        if (isDuplicating) {
                            LedgerProgressBar(progress = null)
                            Spacer(modifier = Modifier.height(12.dp))
                        }
                        DetailHeading(
                            eyebrow =
                                if (servings == 1.0) {
                                    stringResource(R.string.ledger_foods_per_serving)
                                } else {
                                    stringResource(R.string.ledger_foods_per_servings, formatLocalizedNumber(servings, 2))
                                },
                            title = r.name,
                            imageUrl = r.imageUrl,
                        )
                        Spacer(modifier = Modifier.height(20.dp))
                        HeroFigure(
                            value = (r.calories * servings).formatAsInt(),
                            unit = stringResource(R.string.unit_kcal),
                            style = Ledger.type.display,
                        )
                        Spacer(modifier = Modifier.height(20.dp))
                        CalorieSplitBar(r.protein, r.carbs, r.fat)
                        Spacer(modifier = Modifier.height(10.dp))
                        GramsMacroColumns(
                            protein = r.protein * servings,
                            carbs = r.carbs * servings,
                            fat = r.fat * servings,
                            fiber = r.fiber * servings,
                        )

                        Spacer(modifier = Modifier.height(Dimens.CardGap))
                        RatingSection(rating = r.rating, note = r.ratingNote, onEdit = ::rate)

                        val steps = r.steps.orEmpty().sortedBy { it.sortOrder }
                        if (steps.isNotEmpty()) {
                            Spacer(modifier = Modifier.height(Dimens.CardGap))
                            SecondaryButton(
                                onClick = { navController.navigate("recipe/$currentId/cook") },
                                modifier = Modifier.fillMaxWidth(),
                                contentPadding = ButtonDefaults.ButtonWithIconContentPadding,
                            ) {
                                Icon(Icons.Default.Restaurant, contentDescription = null, modifier = Modifier.size(18.dp))
                                Spacer(modifier = Modifier.width(8.dp))
                                Text(stringResource(R.string.recipe_detail_start_cooking), maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                        }

                        val ingredients = r.ingredients.sortedBy { it.sortOrder }
                        if (ingredients.isNotEmpty()) {
                            Spacer(modifier = Modifier.height(Dimens.CardGap))
                            SectionHeader(stringResource(R.string.food_detail_ingredients))
                            val unknownFood = stringResource(R.string.food_detail_default_title)
                            ingredients.forEachIndexed { index, ing ->
                                val name = foodNames[ing.foodId]
                                LedgerRow(
                                    label = name ?: unknownFood,
                                    value = "${formatLocalizedNumber(ing.quantity, 2)} ${unitLabel(ing.servingUnit.value)}",
                                    onClick = if (name != null) ({ navController.navigate("food/${ing.foodId}") }) else null,
                                    minHeight = 44.dp,
                                    divider = index != ingredients.lastIndex,
                                )
                            }
                        }

                        if (steps.isNotEmpty()) {
                            Spacer(modifier = Modifier.height(Dimens.CardGap))
                            SectionHeader(stringResource(R.string.recipe_detail_steps_title))
                            steps.forEachIndexed { index, step ->
                                StepRow(number = index + 1, step = step, divider = index != steps.lastIndex)
                            }
                        }

                        Spacer(modifier = Modifier.height(Dimens.CardGap))
                        WholeRecipe(r)
                    }
                }
            }
        }
    }
}

/** One step: its mono number, the text and, when there is one, the photo below it. */
@Composable
private fun StepRow(
    number: Int,
    step: RecipeStep,
    divider: Boolean,
) {
    Row(
        modifier = Modifier.fillMaxWidth().padding(vertical = 12.dp),
        horizontalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Text(
            number.toString(),
            style = Ledger.type.rowTotal,
            color = Ledger.colors.ink,
            modifier = Modifier.widthIn(min = 20.dp),
        )
        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text(step.text, style = Ledger.type.bodyDense, color = Ledger.colors.ink)
            step.imageUrl?.let { url ->
                FoodImage(
                    imageUrl = url,
                    contentDescription = stringResource(R.string.recipe_detail_step_photo, number),
                    modifier = Modifier.size(96.dp).clip(RoundedCornerShape(Dimens.ControlRadius)),
                )
            }
        }
    }
    if (divider) HairlineRule()
}

/** The whole batch: how many servings it makes, its calories and, when weighed, the cooked weight. */
@Composable
private fun WholeRecipe(recipe: Recipe) {
    val kcal = stringResource(R.string.unit_kcal)
    val cookedWeight = recipe.cookedWeight?.takeIf { it > 0 }
    val perHundred = cookedWeight?.let { caloriesPerHundredGrams(recipe.calories, it, recipe.totalServings) }
    SectionHeader(stringResource(R.string.ledger_foods_whole_recipe))
    LedgerRow(
        label = stringResource(R.string.meal_picker_servings_label),
        value = formatLocalizedNumber(recipe.totalServings, 2),
    )
    LedgerRow(
        label = stringResource(R.string.macro_calories),
        value = "${(recipe.calories * recipe.totalServings).formatAsInt()} $kcal",
        divider = cookedWeight != null,
    )
    if (cookedWeight != null) {
        LedgerRow(
            label = stringResource(R.string.ledger_foods_cooked_weight),
            value = "${formatLocalizedNumber(cookedWeight, 0)} g",
            divider = perHundred != null,
        )
        if (perHundred != null) {
            LedgerRow(
                label = stringResource(R.string.ledger_foods_per_100_g),
                value = "${perHundred.formatAsInt()} $kcal",
                divider = false,
            )
        }
    }
}
