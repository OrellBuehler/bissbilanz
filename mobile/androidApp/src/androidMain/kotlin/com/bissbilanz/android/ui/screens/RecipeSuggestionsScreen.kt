package com.bissbilanz.android.ui.screens

import androidx.compose.animation.Crossfade
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.MenuBook
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Flag
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavController
import com.bissbilanz.analytics.MacroBudget
import com.bissbilanz.android.R
import com.bissbilanz.android.navigation.LocalBarRoutes
import com.bissbilanz.android.navigation.openDestination
import com.bissbilanz.android.sync.RefreshManager
import com.bissbilanz.android.ui.components.AppSnackbarHost
import com.bissbilanz.android.ui.components.AppTopBar
import com.bissbilanz.android.ui.components.EmptyState
import com.bissbilanz.android.ui.components.Eyebrow
import com.bissbilanz.android.ui.components.FoodImage
import com.bissbilanz.android.ui.components.HairlineRule
import com.bissbilanz.android.ui.components.HeroFigure
import com.bissbilanz.android.ui.components.LedgerBar
import com.bissbilanz.android.ui.components.LoadingScreen
import com.bissbilanz.android.ui.components.MacroChipRow
import com.bissbilanz.android.ui.components.MacroColumn
import com.bissbilanz.android.ui.components.MacroColumns
import com.bissbilanz.android.ui.components.MealPickerMacros
import com.bissbilanz.android.ui.components.MealPickerSheet
import com.bissbilanz.android.ui.components.PrimaryButton
import com.bissbilanz.android.ui.components.PullToRefreshWrapper
import com.bissbilanz.android.ui.components.SectionHeader
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.ui.viewmodels.RecipeSuggestionsViewModel
import com.bissbilanz.android.ui.viewmodels.SuggestedRecipe
import com.bissbilanz.android.ui.viewmodels.UiMessageSnackbar
import com.bissbilanz.android.util.formatLocalizedNumber
import com.bissbilanz.util.cookedWeightServingSize
import com.bissbilanz.util.formatAsInt
import org.koin.androidx.compose.koinViewModel
import org.koin.compose.koinInject

/**
 * What fits the rest of today: the calories still open as the headline figure with the
 * macros left as columns, then the suggested recipes as a ledger (servings, macros, how well
 * each fits, its calories). Tapping one opens the log sheet with the suggested servings.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun RecipeSuggestionsScreen(
    navController: NavController,
    showBack: Boolean = false,
) {
    val viewModel: RecipeSuggestionsViewModel = koinViewModel()
    val barRoutes = LocalBarRoutes.current
    val refreshManager: RefreshManager = koinInject()
    val goals by viewModel.goals.collectAsStateWithLifecycle()
    val recipes by viewModel.recipes.collectAsStateWithLifecycle()
    val remaining by viewModel.remaining.collectAsStateWithLifecycle()
    val suggestions by viewModel.suggestions.collectAsStateWithLifecycle()
    val isLoading by viewModel.isLoading.collectAsStateWithLifecycle()
    val snackbarMessage by viewModel.snackbarMessage.collectAsStateWithLifecycle()
    val snackbarHostState = remember { SnackbarHostState() }

    var recipeToLog by remember { mutableStateOf<SuggestedRecipe?>(null) }

    UiMessageSnackbar(snackbarMessage, snackbarHostState, viewModel::clearSnackbar)

    recipeToLog?.let { suggested ->
        val recipe = suggested.recipe
        MealPickerSheet(
            onDismiss = { recipeToLog = null },
            onConfirm = { details ->
                viewModel.logRecipe(recipe, details)
                recipeToLog = null
            },
            macros = MealPickerMacros(recipe.calories, recipe.protein, recipe.carbs, recipe.fat, recipe.fiber),
            imageUrl = recipe.imageUrl,
            initialServings = suggested.suggestion.servings,
            initialMeal = viewModel.resolveDefaultMeal(),
            gramsPerServing = cookedWeightServingSize(recipe.cookedWeight, recipe.totalServings),
        )
    }

    val scrollBehavior = TopAppBarDefaults.pinnedScrollBehavior()

    Scaffold(
        modifier = Modifier.nestedScroll(scrollBehavior.nestedScrollConnection),
        topBar = {
            AppTopBar(
                title = stringResource(R.string.recipe_suggestions_title),
                scrollBehavior = scrollBehavior,
                eyebrow = stringResource(R.string.recipe_suggestions_subtitle),
                onBack = if (showBack) ({ navController.popBackStack() }) else null,
            )
        },
        snackbarHost = { AppSnackbarHost(snackbarHostState) },
    ) { padding ->
        PullToRefreshWrapper(
            onRefresh = { refreshManager.refreshAll() },
            modifier = Modifier.fillMaxSize().padding(padding),
        ) {
            Crossfade(targetState = isLoading && recipes.isEmpty(), label = "recipe-suggestions") { loading ->
                when {
                    loading -> {
                        LoadingScreen()
                    }

                    goals == null -> {
                        EmptyState(
                            message = stringResource(R.string.recipe_suggestions_no_goals),
                            icon = Icons.Filled.Flag,
                            action = {
                                PrimaryButton(
                                    text = stringResource(R.string.recipe_suggestions_set_goals),
                                    onClick = { navController.navigate("settings") },
                                )
                            },
                        )
                    }

                    recipes.isEmpty() -> {
                        EmptyState(
                            message = stringResource(R.string.recipe_suggestions_no_recipes),
                            icon = Icons.AutoMirrored.Filled.MenuBook,
                            action = {
                                PrimaryButton(
                                    text = stringResource(R.string.recipe_suggestions_browse_recipes),
                                    onClick = { navController.openDestination("recipes", barRoutes) },
                                )
                            },
                        )
                    }

                    suggestions.isEmpty() -> {
                        EmptyState(
                            message = stringResource(R.string.recipe_suggestions_goal_reached),
                            icon = Icons.Filled.CheckCircle,
                        )
                    }

                    else -> {
                        Column(
                            modifier =
                                Modifier
                                    .fillMaxSize()
                                    .verticalScroll(rememberScrollState())
                                    .padding(horizontal = Dimens.ScreenPadding)
                                    .padding(top = 4.dp, bottom = Dimens.ScreenPadding * 2),
                        ) {
                            remaining?.let { RemainingHeadline(it) }
                            Spacer(Modifier.height(Dimens.CardGap + 8.dp))
                            SectionHeader(stringResource(R.string.ledger_suggestions_section))
                            suggestions.forEachIndexed { index, suggested ->
                                SuggestionRow(
                                    suggested = suggested,
                                    onClick = { recipeToLog = suggested },
                                    divider = index != suggestions.lastIndex,
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

/** The calories still open today as the display figure in the accent colour, the macros left beside it. */
@Composable
private fun RemainingHeadline(remaining: MacroBudget) {
    Column(modifier = Modifier.fillMaxWidth()) {
        Eyebrow(stringResource(R.string.recipe_suggestions_remaining_header))
        Spacer(Modifier.height(4.dp))
        HeroFigure(
            value = remaining.calories.formatAsInt(),
            unit = stringResource(R.string.unit_kcal),
            style = Ledger.type.display,
        )
        Spacer(Modifier.height(18.dp))
        MacroColumns(
            columns =
                listOf(
                    MacroColumn(stringResource(R.string.macro_protein), remaining.protein.formatAsInt(), " g", Ledger.colors.protein),
                    MacroColumn(stringResource(R.string.macro_carbs), remaining.carbs.formatAsInt(), " g", Ledger.colors.carbs),
                    MacroColumn(stringResource(R.string.macro_fat), remaining.fat.formatAsInt(), " g", Ledger.colors.fat),
                ),
        )
    }
}

/**
 * A suggested recipe as a ledger line: photo, name with the suggested servings, the macros
 * as a mono meta line and how well it fits as a thin bar, its calories on the right.
 */
@Composable
private fun SuggestionRow(
    suggested: SuggestedRecipe,
    onClick: () -> Unit,
    divider: Boolean,
) {
    val recipe = suggested.recipe
    val macros = suggested.suggestion.macros
    val secondary = Ledger.colors.secondary
    val suffixSize = Ledger.type.label.fontSize
    Column(modifier = Modifier.fillMaxWidth()) {
        Row(
            modifier =
                Modifier
                    .fillMaxWidth()
                    .heightIn(min = Dimens.PickerRowHeight)
                    .clickable(role = Role.Button, onClick = onClick)
                    .padding(vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            recipe.imageUrl?.let { url ->
                FoodImage(
                    imageUrl = url,
                    contentDescription = recipe.name,
                    modifier = Modifier.size(Dimens.ThumbList).clip(RoundedCornerShape(Dimens.ControlRadius)),
                )
            }
            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(
                    buildAnnotatedString {
                        append(recipe.name)
                        append(" ")
                        withStyle(SpanStyle(fontSize = suffixSize, color = secondary)) {
                            append(
                                stringResource(
                                    R.string.recipe_suggestions_servings_chip,
                                    formatLocalizedNumber(suggested.suggestion.servings, 2),
                                ),
                            )
                        }
                    },
                    style = Ledger.type.body,
                    color = Ledger.colors.ink,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                MacroChipRow(protein = macros.protein, carbs = macros.carbs, fat = macros.fat, fiber = macros.fiber)
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    LedgerBar(
                        progress = suggested.suggestion.fit / 100f,
                        color = Ledger.colors.ink,
                        modifier = Modifier.weight(1f),
                    )
                    Text(
                        stringResource(R.string.recipe_suggestions_fit, suggested.suggestion.fit),
                        style = Ledger.type.meta,
                        color = Ledger.colors.secondary,
                        maxLines = 1,
                    )
                }
            }
            Text(macros.calories.formatAsInt(), style = Ledger.type.rowValueLarge, color = Ledger.colors.ink, maxLines = 1)
        }
        if (divider) HairlineRule()
    }
}
