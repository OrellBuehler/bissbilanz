package com.bissbilanz.android.ui.components

import android.util.Log
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Search
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.util.formatLocalizedNumber
import com.bissbilanz.api.generated.model.RecipeIngredient
import com.bissbilanz.model.Recipe
import com.bissbilanz.repository.RecipeRepository
import com.bissbilanz.util.RecipeScaleMode
import com.bissbilanz.util.formatAsInt
import com.bissbilanz.util.recipeScaleFactor
import com.bissbilanz.util.scaleSourceIngredients
import com.bissbilanz.util.toDisplayString
import com.bissbilanz.util.toLocalizedDoubleOrNull
import kotlinx.coroutines.launch
import org.koin.compose.koinInject

const val MAX_RECIPE_INGREDIENTS = 100

/**
 * Picks a source recipe and an amount of it, then hands back that recipe's ingredients
 * scaled to the amount (a snapshot copy, not a link). [existingCount] is the number of
 * ingredients already in the editor, so the 100-ingredient cap can be enforced here. [excludeRecipeId] is the recipe being
 * edited, which is never offered as a source.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun RecipeSourceSheet(
    existingCount: Int,
    excludeRecipeId: String? = null,
    onDismiss: () -> Unit,
    onAdd: (List<RecipeIngredient>) -> Unit,
) {
    val recipeRepo: RecipeRepository = koinInject()
    val errorReporter: ErrorReporter = koinInject()
    val sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val scope = rememberCoroutineScope()
    val recipesFlow = remember(recipeRepo) { recipeRepo.allRecipes() }
    val recipes by recipesFlow.collectAsStateWithLifecycle(emptyList())
    var query by remember { mutableStateOf("") }
    var selected by remember { mutableStateOf<Recipe?>(null) }
    var amountText by remember { mutableStateOf("") }
    var mode by remember { mutableStateOf(RecipeScaleMode.Servings) }
    var isAdding by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf<String?>(null) }

    val loadFailedMessage = stringResource(R.string.recipe_source_load_failed)
    val noIngredientsMessage = stringResource(R.string.recipe_source_no_ingredients)
    val tooManyMessage = stringResource(R.string.recipe_source_too_many, MAX_RECIPE_INGREDIENTS)
    val servingsLabel = stringResource(R.string.meal_picker_mode_servings)
    val gramsLabel = stringResource(R.string.meal_picker_mode_grams)

    LaunchedEffect(Unit) {
        try {
            recipeRepo.refresh()
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            Log.e("RecipeSourceSheet", "Failed to refresh recipes", e)
            errorReporter.captureException(e)
            errorMessage = loadFailedMessage
        }
    }

    val screenHeight = LocalConfiguration.current.screenHeightDp.dp
    val visibleRecipes =
        remember(recipes, query, excludeRecipeId) {
            recipes
                .filter { it.id != excludeRecipeId }
                .filter { it.name.contains(query.trim(), ignoreCase = true) }
                .sortedBy { it.name.lowercase() }
        }

    LedgerBottomSheet(onDismissRequest = onDismiss, sheetState = sheetState) {
        val source = selected
        if (source == null) {
            Box(modifier = Modifier.height(screenHeight * 0.92f)) {
                Column(
                    modifier =
                        Modifier
                            .fillMaxSize()
                            .padding(horizontal = Dimens.ScreenPadding)
                            .padding(top = 20.dp)
                            .imePadding(),
                ) {
                    ScreenHeader(title = stringResource(R.string.recipe_edit_add_from_recipe)) {
                        HeaderTextAction(stringResource(R.string.action_close), onDismiss, dismiss = true)
                    }
                    Spacer(modifier = Modifier.height(Dimens.HeaderGap))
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
                    errorMessage?.let { FormNote(it, isError = true, modifier = Modifier.padding(top = 8.dp)) }
                    Spacer(modifier = Modifier.height(8.dp))
                    if (visibleRecipes.isEmpty()) {
                        EmptyState(
                            if (query.isBlank()) {
                                stringResource(R.string.recipe_list_empty)
                            } else {
                                stringResource(R.string.recipe_list_no_results)
                            },
                        )
                    } else {
                        LazyColumn(
                            modifier = Modifier.fillMaxWidth(),
                            contentPadding = PaddingValues(bottom = Dimens.ScreenPadding),
                        ) {
                            items(visibleRecipes, key = { it.id }) { recipe ->
                                LedgerPickRow(
                                    name = recipe.name,
                                    meta =
                                        stringResource(
                                            R.string.recipe_list_item_summary,
                                            formatLocalizedNumber(recipe.totalServings, 2),
                                            recipe.ingredients.size,
                                        ),
                                    calories = recipe.calories.formatAsInt(),
                                    onClick = {
                                        selected = recipe
                                        amountText = recipe.totalServings.toDisplayString()
                                        mode = RecipeScaleMode.Servings
                                        errorMessage = null
                                    },
                                )
                            }
                        }
                    }
                }
            }
        } else {
            val cookedWeight = source.cookedWeight?.takeIf { it > 0.0 }
            val amount = amountText.toLocalizedDoubleOrNull()
            val factor = amount?.let { recipeScaleFactor(source.totalServings, cookedWeight, it, mode) }
            val previewCalories = factor?.let { source.calories * source.totalServings * it }

            fun add() {
                val scale = factor ?: return
                isAdding = true
                errorMessage = null
                scope.launch {
                    try {
                        val sourceIngredients =
                            source.ingredients.ifEmpty { recipeRepo.getRecipe(source.id).ingredients }
                        when {
                            sourceIngredients.isEmpty() -> errorMessage = noIngredientsMessage
                            existingCount + sourceIngredients.size > MAX_RECIPE_INGREDIENTS -> errorMessage = tooManyMessage
                            else -> onAdd(scaleSourceIngredients(sourceIngredients, scale))
                        }
                    } catch (e: Exception) {
                        if (e is kotlinx.coroutines.CancellationException) throw e
                        Log.e("RecipeSourceSheet", "Failed to load source recipe", e)
                        errorReporter.captureException(e)
                        errorMessage = loadFailedMessage
                    }
                    isAdding = false
                }
            }

            LedgerSheetLayout(
                header = {
                    ScreenHeader(title = source.name, eyebrow = stringResource(R.string.recipe_edit_add_from_recipe)) {
                        HeaderTextAction(stringResource(R.string.action_close), onDismiss, dismiss = true)
                    }
                },
                bottomBar = {
                    BottomActionBar {
                        SecondaryButton(
                            onClick = {
                                selected = null
                                errorMessage = null
                            },
                            large = true,
                            modifier = Modifier.weight(1f),
                        ) {
                            Text(stringResource(R.string.action_back), maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                        PrimaryButton(
                            onClick = { add() },
                            enabled = factor != null && !isAdding,
                            large = true,
                            modifier = Modifier.weight(1f),
                        ) {
                            if (isAdding) {
                                CircularProgressIndicator(
                                    modifier = Modifier.size(18.dp),
                                    color = Ledger.colors.tertiary,
                                    strokeWidth = 2.dp,
                                )
                            } else {
                                Text(stringResource(R.string.action_add), maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                        }
                    }
                },
            ) {
                // What the chosen amount adds to the recipe.
                HeroFigure(
                    value = previewCalories?.formatAsInt() ?: "–",
                    unit = stringResource(R.string.unit_kcal),
                    style = Ledger.type.figure,
                )
                if (cookedWeight != null) {
                    SingleChoiceSegmentedButtonRow(modifier = Modifier.fillMaxWidth().padding(top = 8.dp)) {
                        listOf(RecipeScaleMode.Servings to servingsLabel, RecipeScaleMode.Grams to gramsLabel)
                            .forEachIndexed { index, (option, label) ->
                                LedgerSegmentedButton(
                                    selected = mode == option,
                                    onClick = {
                                        mode = option
                                        amountText =
                                            if (option == RecipeScaleMode.Servings) {
                                                source.totalServings.toDisplayString()
                                            } else {
                                                cookedWeight.toDisplayString()
                                            }
                                    },
                                    index = index,
                                    count = 2,
                                    modifier = Modifier.weight(1f),
                                ) { SegmentWord(label, selected = mode == option) }
                            }
                    }
                }
                LedgerTextField(
                    value = amountText,
                    onValueChange = { amountText = it },
                    label =
                        if (mode == RecipeScaleMode.Servings) {
                            stringResource(R.string.meal_picker_servings_label)
                        } else {
                            stringResource(R.string.recipe_source_grams_label)
                        },
                    numeric = true,
                    supportingText =
                        if (mode == RecipeScaleMode.Servings || cookedWeight == null) {
                            stringResource(R.string.recipe_source_of_servings, source.totalServings.toDisplayString())
                        } else {
                            stringResource(R.string.recipe_source_of_grams, cookedWeight.toDisplayString())
                        },
                    modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
                )
                FormNote(stringResource(R.string.recipe_source_snapshot_hint))
                errorMessage?.let { FormNote(it, isError = true) }
            }
        }
    }
}
