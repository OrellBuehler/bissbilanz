package com.bissbilanz.android.ui.screens

import androidx.compose.animation.Crossfade
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.ContentCopy
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavController
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.R
import com.bissbilanz.android.sync.RefreshManager
import com.bissbilanz.android.ui.components.AppSnackbarHost
import com.bissbilanz.android.ui.components.AppTopBar
import com.bissbilanz.android.ui.components.EmptyState
import com.bissbilanz.android.ui.components.HeaderIconAction
import com.bissbilanz.android.ui.components.LedgerDropdownMenu
import com.bissbilanz.android.ui.components.LedgerPickRow
import com.bissbilanz.android.ui.components.LedgerSearchField
import com.bissbilanz.android.ui.components.LoadingScreen
import com.bissbilanz.android.ui.components.MealPickerMacros
import com.bissbilanz.android.ui.components.MealPickerSheet
import com.bissbilanz.android.ui.components.PullToRefreshWrapper
import com.bissbilanz.android.ui.components.RecipeEditSheet
import com.bissbilanz.android.ui.components.SectionHeader
import com.bissbilanz.android.ui.components.ledgerMenuItemColors
import com.bissbilanz.android.ui.components.macroLine
import com.bissbilanz.android.ui.components.rememberJsonStateSaver
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.model.EntryCreate
import com.bissbilanz.model.Recipe
import com.bissbilanz.repository.EntryRepository
import com.bissbilanz.repository.RecipeRepository
import com.bissbilanz.util.cookedWeightServingSize
import com.bissbilanz.util.formatAsInt
import com.bissbilanz.util.ratingOrNull
import kotlinx.coroutines.launch
import org.koin.compose.koinInject

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun RecipeListScreen(
    navController: NavController,
    showBack: Boolean = false,
) {
    val recipeRepo: RecipeRepository = koinInject()
    val entryRepo: EntryRepository = koinInject()
    val refreshManager: RefreshManager = koinInject()
    val errorReporter: ErrorReporter = koinInject()
    val recipesFlow = remember(recipeRepo) { recipeRepo.allRecipes() }
    // Null until the local list has been read, so "not loaded yet" is not mistaken for "none".
    val loadedRecipes by recipesFlow.collectAsStateWithLifecycle<List<Recipe>?>(null)
    val recipes = loadedRecipes.orEmpty()
    var isLoading by remember { mutableStateOf(true) }
    val scope = rememberCoroutineScope()
    val snackbarHostState = remember { SnackbarHostState() }
    var recipeToLog by rememberSaveable(stateSaver = rememberJsonStateSaver<Recipe>()) { mutableStateOf<Recipe?>(null) }
    var showCreateSheet by rememberSaveable { mutableStateOf(false) }
    var query by rememberSaveable { mutableStateOf("") }
    var sortBy by rememberSaveable { mutableStateOf(RecipeSort.NAME) }
    var isDuplicating by remember { mutableStateOf(false) }
    val loadFailedMessage = stringResource(R.string.recipe_list_load_failed)
    val loggedMessageTemplate = stringResource(R.string.food_detail_logged)
    val logFailedMessage = stringResource(R.string.recipe_list_log_failed)
    val duplicateFailedMessage = stringResource(R.string.recipe_list_duplicate_failed)
    val copyNameTemplate = stringResource(R.string.recipe_copy_name_format)

    // Name matches first, then recipes carrying the query as a label; null while the query is blank.
    val matchedIds by produceState<Set<String>?>(null, query, recipes) {
        value = if (query.isBlank()) null else recipeRepo.searchRecipes(query).map { it.id }.toSet()
    }
    val visibleRecipes =
        remember(recipes, matchedIds, sortBy) {
            recipes
                .filter { matchedIds?.contains(it.id) ?: true }
                .sortedWith(sortBy.comparator)
        }

    LaunchedEffect(Unit) {
        val refreshFailed =
            try {
                recipeRepo.refresh()
                false
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                errorReporter.captureException(e)
                true
            }
        isLoading = false
        if (refreshFailed) snackbarHostState.showSnackbar(loadFailedMessage)
    }

    recipeToLog?.let { recipe ->
        MealPickerSheet(
            onDismiss = { recipeToLog = null },
            onConfirm = { details ->
                scope.launch {
                    try {
                        entryRepo.createEntry(
                            EntryCreate(
                                recipeId = recipe.id,
                                mealType = details.mealType,
                                servings = details.servings,
                                date = details.date,
                                eatenAt = details.eatenAt,
                                notes = details.notes,
                            ),
                            recipe = recipe,
                        )
                        snackbarHostState.showSnackbar(String.format(loggedMessageTemplate, recipe.name))
                    } catch (e: Exception) {
                        if (e is kotlinx.coroutines.CancellationException) throw e
                        errorReporter.captureException(e)
                        snackbarHostState.showSnackbar(logFailedMessage)
                    }
                }
                recipeToLog = null
            },
            macros = MealPickerMacros(recipe.calories, recipe.protein, recipe.carbs, recipe.fat, recipe.fiber),
            imageUrl = recipe.imageUrl,
            gramsPerServing = cookedWeightServingSize(recipe.cookedWeight, recipe.totalServings),
            subject = recipe.name,
        )
    }

    fun duplicateRecipe(recipe: Recipe) {
        if (isDuplicating) return
        isDuplicating = true
        scope.launch {
            try {
                val copy = recipeRepo.duplicateRecipe(recipe.id, String.format(copyNameTemplate, recipe.name))
                navController.navigate("recipe/${copy.id}")
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                errorReporter.captureException(e)
                snackbarHostState.showSnackbar(duplicateFailedMessage)
            }
            isDuplicating = false
        }
    }

    if (showCreateSheet) {
        RecipeEditSheet(
            recipeId = null,
            onDismiss = { showCreateSheet = false },
            onSaved = {
                showCreateSheet = false
                scope.launch { recipeRepo.refresh() }
            },
        )
    }

    val scrollBehavior = TopAppBarDefaults.pinnedScrollBehavior()

    Scaffold(
        modifier = Modifier.nestedScroll(scrollBehavior.nestedScrollConnection),
        topBar = {
            AppTopBar(
                scrollBehavior = scrollBehavior,
                title = stringResource(R.string.recipe_list_title),
                onBack = if (showBack) ({ navController.popBackStack() }) else null,
            ) {
                // A header action, not a floating button: the tab bar's round "+" means "log food".
                HeaderIconAction(
                    Icons.Default.Add,
                    stringResource(R.string.recipe_list_create),
                    { showCreateSheet = true },
                    tint = Ledger.colors.accent,
                )
            }
        },
        snackbarHost = { AppSnackbarHost(snackbarHostState) },
    ) { padding ->
        PullToRefreshWrapper(
            onRefresh = { refreshManager.refreshAll() },
            modifier = Modifier.fillMaxSize().padding(padding),
        ) {
            // The cached list stays on screen while it refreshes; the spinner is for a first load only.
            Crossfade(targetState = loadedRecipes == null || (isLoading && recipes.isEmpty()), label = "recipes") { loading ->
                if (loading) {
                    LoadingScreen()
                } else if (recipes.isEmpty()) {
                    LazyColumn(modifier = Modifier.fillMaxSize()) {
                        item { Box(modifier = Modifier.fillParentMaxSize()) { EmptyState(stringResource(R.string.recipe_list_empty)) } }
                    }
                } else {
                    LazyColumn(
                        modifier = Modifier.fillMaxSize(),
                        contentPadding =
                            PaddingValues(
                                start = Dimens.ScreenPadding,
                                top = 4.dp,
                                end = Dimens.ScreenPadding,
                                bottom = Dimens.ScreenPadding,
                            ),
                    ) {
                        item(key = "recipe-search-sort") {
                            LedgerSearchField(
                                value = query,
                                onValueChange = { query = it },
                                placeholder = stringResource(R.string.recipe_list_search_placeholder),
                                leadingIcon = Icons.Default.Search,
                                trailing =
                                    if (query.isNotEmpty()) {
                                        {
                                            IconButton(onClick = { query = "" }) {
                                                Icon(
                                                    Icons.Default.Close,
                                                    stringResource(R.string.daylog_search_clear),
                                                    tint = Ledger.colors.secondary,
                                                )
                                            }
                                        }
                                    } else {
                                        null
                                    },
                                modifier = Modifier.fillMaxWidth(),
                            )
                            Spacer(Modifier.height(Dimens.CardGap))
                            SectionHeader(
                                title = pluralStringResource(R.plurals.ledger_foods_recipe_count, visibleRecipes.size, visibleRecipes.size),
                            ) {
                                SortMenu(selected = sortBy, onSelect = { sortBy = it })
                            }
                        }
                        if (visibleRecipes.isEmpty()) {
                            item(key = "recipe-no-results") {
                                EmptyState(stringResource(R.string.recipe_list_no_results))
                            }
                        }
                        items(visibleRecipes, key = { it.id }) { recipe ->
                            RecipeListItem(
                                recipe = recipe,
                                onClick = { navController.navigate("recipe/${recipe.id}") },
                                onQuickLog = { recipeToLog = recipe },
                                onDuplicate = { duplicateRecipe(recipe) },
                                duplicateEnabled = !isDuplicating,
                                modifier = Modifier.animateItem(),
                            )
                        }
                    }
                }
            }
        }
    }
}

/** The sort order as a small menu in the list's section header: "Name ▾". */
@Composable
private fun SortMenu(
    selected: RecipeSort,
    onSelect: (RecipeSort) -> Unit,
) {
    var expanded by remember { mutableStateOf(false) }
    val sortLabel = stringResource(R.string.recipe_list_sort_label)
    Box {
        Row(
            modifier =
                Modifier
                    .heightIn(min = 24.dp)
                    .clickable(role = Role.DropdownList, onClickLabel = sortLabel) { expanded = true },
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            Text(
                "$sortLabel: ${stringResource(selected.labelRes)}",
                style = Ledger.type.labelMedium,
                color = Ledger.colors.ink,
                maxLines = 1,
            )
            Icon(Icons.Default.KeyboardArrowDown, contentDescription = null, tint = Ledger.colors.ink, modifier = Modifier.size(18.dp))
        }
        LedgerDropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
            RecipeSort.entries.forEach { option ->
                DropdownMenuItem(
                    text = { Text(stringResource(option.labelRes)) },
                    trailingIcon = if (option == selected) ({ Icon(Icons.Default.Check, null) }) else null,
                    onClick = {
                        expanded = false
                        onSelect(option)
                    },
                    colors = ledgerMenuItemColors(),
                )
            }
        }
    }
}

/**
 * A recipe as a Log food picker row: name (with a heart when it is a favorite) over its
 * per-serving macros, the mono calories per serving and the accent "+" that opens the log
 * sheet. Long-press offers logging and [onDuplicate].
 */
@Composable
fun RecipeListItem(
    recipe: Recipe,
    onClick: () -> Unit,
    onQuickLog: () -> Unit,
    onDuplicate: (() -> Unit)? = null,
    modifier: Modifier = Modifier,
    duplicateEnabled: Boolean = true,
) {
    var showMenu by remember { mutableStateOf(false) }
    Box(modifier = modifier) {
        LedgerPickRow(
            name = recipe.name,
            meta = macroLine(recipe.protein, recipe.carbs, recipe.fat),
            calories = recipe.calories.formatAsInt(),
            onClick = onClick,
            onLongClick = onDuplicate?.let { { showMenu = true } },
            onLongClickLabel = stringResource(R.string.food_detail_more_actions),
            onAdd = onQuickLog,
            addDescription = stringResource(R.string.recipe_list_log_content_desc),
            nameBadge =
                if (recipe.isFavorite) {
                    {
                        Icon(
                            Icons.Default.Favorite,
                            contentDescription = stringResource(R.string.action_favorite),
                            tint = Ledger.colors.secondary,
                            modifier = Modifier.size(14.dp),
                        )
                    }
                } else {
                    null
                },
            rating = recipe.rating,
        )
        if (onDuplicate != null) {
            LedgerDropdownMenu(expanded = showMenu, onDismissRequest = { showMenu = false }) {
                DropdownMenuItem(
                    text = { Text(stringResource(R.string.recipe_list_log_content_desc)) },
                    leadingIcon = { Icon(Icons.Default.Add, null) },
                    onClick = {
                        showMenu = false
                        onQuickLog()
                    },
                    colors = ledgerMenuItemColors(),
                )
                DropdownMenuItem(
                    text = { Text(stringResource(R.string.recipe_list_duplicate)) },
                    leadingIcon = { Icon(Icons.Default.ContentCopy, null) },
                    enabled = duplicateEnabled,
                    onClick = {
                        showMenu = false
                        onDuplicate()
                    },
                    colors = ledgerMenuItemColors(),
                )
            }
        }
    }
}

private enum class RecipeSort(
    val labelRes: Int,
    val comparator: Comparator<Recipe>,
) {
    NAME(R.string.recipe_list_sort_name, compareBy { it.name.lowercase() }),
    RECENT(
        R.string.recipe_list_sort_recent,
        compareByDescending { it.updatedAt ?: it.createdAt ?: "" },
    ),

    // The cached recipe already carries per-serving macros.
    CALORIES(R.string.recipe_list_sort_calories, compareBy { it.calories }),

    // Best first, unrated last.
    RATING(
        R.string.recipe_list_sort_rating,
        compareByDescending<Recipe> { ratingOrNull(it.rating) ?: 0 }.thenBy { it.name.lowercase() },
    ),
}
