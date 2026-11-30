package com.bissbilanz.android.ui.screens

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.Restaurant
import androidx.compose.material.icons.filled.Share
import androidx.compose.material3.*
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.SavedStateHandle
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavController
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.R
import com.bissbilanz.android.sync.RefreshManager
import com.bissbilanz.android.ui.components.AppCard
import com.bissbilanz.android.ui.components.AppSnackbarHost
import com.bissbilanz.android.ui.components.AppTopBar
import com.bissbilanz.android.ui.components.ErrorState
import com.bissbilanz.android.ui.components.FoodImage
import com.bissbilanz.android.ui.components.FoodPackageExportSheet
import com.bissbilanz.android.ui.components.LedgerExtendedFab
import com.bissbilanz.android.ui.components.LoadingScreen
import com.bissbilanz.android.ui.components.MealPickerMacros
import com.bissbilanz.android.ui.components.MealPickerSheet
import com.bissbilanz.android.ui.components.PrimaryButton
import com.bissbilanz.android.ui.components.PullToRefreshWrapper
import com.bissbilanz.android.ui.components.RecipeDeleteBlockedDialog
import com.bissbilanz.android.ui.components.RecipeEditSheet
import com.bissbilanz.android.ui.components.WhereUsedSheet
import com.bissbilanz.android.ui.viewmodels.FoodPackageViewModel
import com.bissbilanz.android.util.formatLocalizedNumber
import com.bissbilanz.model.EntryCreate
import com.bissbilanz.model.Recipe
import com.bissbilanz.repository.DeleteOutcome
import com.bissbilanz.repository.EntryRepository
import com.bissbilanz.repository.FoodRepository
import com.bissbilanz.repository.RecipeRepository
import com.bissbilanz.util.caloriesPerHundredGrams
import com.bissbilanz.util.cookedWeightServingSize
import com.bissbilanz.util.toDisplayString
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import org.koin.androidx.compose.koinViewModel
import org.koin.compose.koinInject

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
    // A recipe opened right after it was created (e.g. a duplicate) still has its temp id;
    // once loaded, its row carries the server id the create got.
    val currentId = recipe?.id ?: recipeId
    val scope = rememberCoroutineScope()
    val snackbarHostState = remember { SnackbarHostState() }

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
            gramsPerServing = recipe?.let { cookedWeightServingSize(it.cookedWeight, it.totalServings) },
        )
    }

    if (showDeleteDialog) {
        AlertDialog(
            onDismissRequest = { showDeleteDialog = false },
            title = { Text(stringResource(R.string.recipe_detail_delete_title)) },
            text = { Text(stringResource(R.string.recipe_detail_delete_text, recipe?.name ?: "")) },
            confirmButton = {
                TextButton(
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
                    colors = ButtonDefaults.textButtonColors(contentColor = MaterialTheme.colorScheme.error),
                ) { Text(stringResource(R.string.action_delete)) }
            },
            dismissButton = {
                TextButton(onClick = { showDeleteDialog = false }) { Text(stringResource(R.string.dialog_cancel)) }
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

    Scaffold(
        modifier = Modifier.nestedScroll(scrollBehavior.nestedScrollConnection),
        topBar = {
            AppTopBar(
                scrollBehavior = scrollBehavior,
                title = {
                    Text(
                        recipe?.name ?: stringResource(R.string.recipe_detail_default_title),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                },
                onBack = { navController.popBackStack() },
                actions = {
                    if (recipe != null) {
                        IconButton(onClick = { showEditSheet = true }) {
                            Icon(Icons.Default.Edit, stringResource(R.string.action_edit))
                        }
                        IconButton(
                            enabled = !isDuplicating,
                            onClick = {
                                isDuplicating = true
                                scope.launch {
                                    try {
                                        val copy =
                                            recipeRepo.duplicateRecipe(
                                                currentId,
                                                String.format(copyNameTemplate, recipe!!.name),
                                            )
                                        navController.navigate("recipe/${copy.id}")
                                    } catch (e: Exception) {
                                        if (e is kotlinx.coroutines.CancellationException) throw e
                                        errorReporter.captureException(e)
                                        snackbarHostState.showSnackbar(duplicateFailedMessage)
                                    }
                                    isDuplicating = false
                                }
                            },
                        ) {
                            Icon(Icons.Default.ContentCopy, stringResource(R.string.recipe_detail_duplicate))
                        }
                        IconButton(onClick = {
                            packageViewModel.startExport(recipeIds = listOf(currentId), recipesOnly = true)
                            showShareSheet = true
                        }) {
                            Icon(Icons.Default.Share, stringResource(R.string.food_package_share_recipe))
                        }
                        IconButton(onClick = { showDeleteDialog = true }) {
                            Icon(Icons.Default.Delete, stringResource(R.string.action_delete), tint = MaterialTheme.colorScheme.error)
                        }
                    }
                },
            )
        },
        floatingActionButton = {
            if (recipe != null) {
                LedgerExtendedFab(
                    onClick = { showLogDialog = true },
                    icon = { Icon(Icons.Default.Add, stringResource(R.string.food_detail_log)) },
                    text = { Text(stringResource(R.string.recipe_detail_log_recipe)) },
                )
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
                                .padding(16.dp),
                    ) {
                        r.imageUrl?.let { url ->
                            FoodImage(
                                imageUrl = url,
                                contentDescription = r.name,
                                // Square, the shape the photo was cropped to.
                                modifier =
                                    Modifier
                                        .align(Alignment.CenterHorizontally)
                                        .size(200.dp)
                                        .clip(RoundedCornerShape(12.dp)),
                            )
                            Spacer(modifier = Modifier.height(12.dp))
                        }

                        Text(
                            stringResource(R.string.recipe_detail_servings, formatLocalizedNumber(r.totalServings, 2)),
                            style = MaterialTheme.typography.labelLarge,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )

                        r.cookedWeight?.let { cookedWeight ->
                            val perHundredG = caloriesPerHundredGrams(r.calories, cookedWeight, r.totalServings)
                            Text(
                                if (perHundredG != null) {
                                    stringResource(
                                        R.string.recipe_detail_cooked_weight,
                                        cookedWeight.toInt(),
                                        perHundredG.toInt(),
                                    )
                                } else {
                                    stringResource(R.string.recipe_detail_cooked_weight_no_calories, cookedWeight.toInt())
                                },
                                style = MaterialTheme.typography.labelLarge,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }

                        val steps = r.steps.orEmpty().sortedBy { it.sortOrder }
                        if (steps.isNotEmpty()) {
                            Spacer(modifier = Modifier.height(16.dp))
                            PrimaryButton(
                                onClick = { navController.navigate("recipe/$currentId/cook") },
                                modifier = Modifier.fillMaxWidth(),
                                contentPadding = ButtonDefaults.ButtonWithIconContentPadding,
                            ) {
                                Icon(Icons.Default.Restaurant, contentDescription = null, modifier = Modifier.size(ButtonDefaults.IconSize))
                                Spacer(modifier = Modifier.width(ButtonDefaults.IconSpacing))
                                Text(stringResource(R.string.recipe_detail_start_cooking), maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                        }

                        Spacer(modifier = Modifier.height(16.dp))

                        val ingredients = r.ingredients
                        if (ingredients.isNotEmpty()) {
                            // Ingredients list
                            AppCard(modifier = Modifier.fillMaxWidth()) {
                                Column(modifier = Modifier.padding(16.dp)) {
                                    Text(
                                        stringResource(R.string.food_detail_ingredients),
                                        style = MaterialTheme.typography.titleMedium,
                                        fontWeight = FontWeight.SemiBold,
                                    )
                                    Spacer(modifier = Modifier.height(8.dp))
                                    ingredients.sortedBy { it.sortOrder }.forEach { ing ->
                                        val qty = ing.quantity.toDisplayString()
                                        Row(
                                            modifier =
                                                Modifier
                                                    .fillMaxWidth()
                                                    .then(
                                                        if (foodNames.containsKey(ing.foodId)) {
                                                            Modifier
                                                                .clickable {
                                                                    navController.navigate(
                                                                        "food/${ing.foodId}",
                                                                    )
                                                                }.heightIn(min = 48.dp)
                                                        } else {
                                                            Modifier
                                                        },
                                                    ).padding(vertical = 4.dp),
                                            horizontalArrangement = Arrangement.SpaceBetween,
                                            verticalAlignment = Alignment.CenterVertically,
                                        ) {
                                            Text(
                                                foodNames[ing.foodId]
                                                    ?: stringResource(R.string.food_detail_default_title),
                                                modifier = Modifier.weight(1f),
                                            )
                                            Text(
                                                "$qty ${ing.servingUnit.value}",
                                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                            )
                                        }
                                        if (ing != ingredients.last()) {
                                            HorizontalDivider(modifier = Modifier.padding(vertical = 2.dp))
                                        }
                                    }
                                }
                            }
                        }

                        if (steps.isNotEmpty()) {
                            Spacer(modifier = Modifier.height(16.dp))
                            AppCard(modifier = Modifier.fillMaxWidth()) {
                                Column(modifier = Modifier.padding(16.dp)) {
                                    Text(
                                        stringResource(R.string.recipe_detail_steps_title),
                                        style = MaterialTheme.typography.titleMedium,
                                        fontWeight = FontWeight.SemiBold,
                                    )
                                    steps.forEachIndexed { index, step ->
                                        Spacer(modifier = Modifier.height(12.dp))
                                        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                            Text(
                                                "${index + 1}.",
                                                style = MaterialTheme.typography.titleMedium,
                                                fontWeight = FontWeight.SemiBold,
                                                color = MaterialTheme.colorScheme.primary,
                                            )
                                            Column(
                                                modifier = Modifier.weight(1f),
                                                verticalArrangement = Arrangement.spacedBy(8.dp),
                                            ) {
                                                Text(step.text, style = MaterialTheme.typography.bodyLarge)
                                                step.imageUrl?.let { url ->
                                                    FoodImage(
                                                        imageUrl = url,
                                                        contentDescription =
                                                            stringResource(R.string.recipe_detail_step_photo, index + 1),
                                                        modifier =
                                                            Modifier
                                                                .size(96.dp)
                                                                .clip(RoundedCornerShape(8.dp)),
                                                    )
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }

                        Spacer(modifier = Modifier.height(80.dp))
                    }
                }
            }
        }
    }
}
