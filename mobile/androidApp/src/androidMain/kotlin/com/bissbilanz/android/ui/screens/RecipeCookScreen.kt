package com.bissbilanz.android.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowLeft
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Check
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Checkbox
import androidx.compose.material3.CheckboxDefaults
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.input.nestedscroll.nestedScroll
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.navigation.NavController
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.R
import com.bissbilanz.android.ui.components.AppTopBar
import com.bissbilanz.android.ui.components.BottomActionBar
import com.bissbilanz.android.ui.components.Eyebrow
import com.bissbilanz.android.ui.components.FoodImage
import com.bissbilanz.android.ui.components.HairlineRule
import com.bissbilanz.android.ui.components.HeaderTextAction
import com.bissbilanz.android.ui.components.LoadingScreen
import com.bissbilanz.android.ui.components.PrimaryButton
import com.bissbilanz.android.ui.components.SecondaryButton
import com.bissbilanz.android.ui.components.SectionHeader
import com.bissbilanz.android.ui.components.unitLabel
import com.bissbilanz.android.ui.theme.Dimens
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.util.formatLocalizedNumber
import com.bissbilanz.api.generated.model.RecipeStep
import com.bissbilanz.model.Recipe
import com.bissbilanz.repository.FoodRepository
import com.bissbilanz.repository.RecipeRepository
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.koin.compose.koinInject

/**
 * Set on the recipe detail's saved state when the user taps "Log this recipe" on the
 * last cooking page, so the detail screen opens its existing log sheet.
 */
const val NAV_KEY_LOG_RECIPE_AFTER_COOKING = "log_recipe_after_cooking"

/**
 * Full-screen cooking mode: one pager page for the ingredient checklist, one per step
 * (large photo and text), and a closing page. The screen stays on while it is open.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun RecipeCookScreen(
    recipeId: String,
    navController: NavController,
) {
    val recipeRepo: RecipeRepository = koinInject()
    val foodRepo: FoodRepository = koinInject()
    val errorReporter: ErrorReporter = koinInject()
    val scope = rememberCoroutineScope()

    var recipe by remember { mutableStateOf<Recipe?>(null) }
    var isLoading by remember { mutableStateOf(true) }
    var foodNames by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
    // Ingredient positions ticked off, saved so a rotation does not clear the checklist.
    var checked by rememberSaveable { mutableStateOf<List<Int>>(emptyList()) }

    // Cooking happens in the kitchen, not necessarily in range: show the cached copy
    // immediately and swap in the fresh one if the network answers.
    LaunchedEffect(recipeId) {
        val cached = withContext(Dispatchers.IO) { recipeRepo.getRecipeCached(recipeId) }
        if (cached != null) recipe = cached
        isLoading = false
        try {
            recipe = recipeRepo.getRecipe(recipeId)
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            // With a cached copy on screen the user can cook regardless; only a recipe
            // that could not be loaded at all is worth reporting.
            if (recipe == null) errorReporter.captureException(e)
        }
    }

    LaunchedEffect(recipe?.ingredients) {
        val resolved = mutableMapOf<String, String>()
        for (id in recipe
            ?.ingredients
            ?.map { it.foodId }
            ?.distinct()
            .orEmpty()) {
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

    val view = LocalView.current
    DisposableEffect(view) {
        val previous = view.keepScreenOn
        view.keepScreenOn = true
        onDispose { view.keepScreenOn = previous }
    }

    val steps = recipe?.steps.orEmpty().sortedBy { it.sortOrder }
    // Pages: 0 = ingredients, 1..n = steps, n + 1 = finished.
    val pageCount = steps.size + 2
    val pagerState = rememberPagerState { pageCount }
    val page = pagerState.currentPage

    fun goTo(target: Int) {
        scope.launch { pagerState.animateScrollToPage(target.coerceIn(0, pageCount - 1)) }
    }

    fun close() {
        navController.popBackStack()
    }

    fun logRecipe() {
        navController.previousBackStackEntry?.savedStateHandle?.set(NAV_KEY_LOG_RECIPE_AFTER_COOKING, true)
        navController.popBackStack()
    }

    val title =
        when {
            page == 0 -> stringResource(R.string.recipe_cook_ingredients)
            page <= steps.size -> stringResource(R.string.recipe_cook_step_of, page, steps.size)
            else -> stringResource(R.string.recipe_cook_finished_title)
        }

    val scrollBehavior = TopAppBarDefaults.pinnedScrollBehavior()
    val closeDescription = stringResource(R.string.recipe_cook_close)

    Scaffold(
        modifier = Modifier.nestedScroll(scrollBehavior.nestedScrollConnection),
        topBar = {
            AppTopBar(
                scrollBehavior = scrollBehavior,
                eyebrow = recipe?.name,
                title = {
                    Text(
                        title,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
                    )
                },
                navigationIcon = {
                    HeaderTextAction(
                        stringResource(R.string.action_close),
                        { close() },
                        modifier =
                            Modifier
                                .padding(start = Dimens.ScreenPadding - 16.dp)
                                .semantics { contentDescription = closeDescription },
                        dismiss = true,
                    )
                },
            )
        },
        bottomBar = {
            if (steps.isNotEmpty()) {
                BottomActionBar {
                    SecondaryButton(
                        onClick = { goTo(page - 1) },
                        enabled = page > 0,
                        large = true,
                        modifier = Modifier.weight(1f),
                        contentPadding = ButtonDefaults.ButtonWithIconContentPadding,
                    ) {
                        Icon(Icons.AutoMirrored.Filled.KeyboardArrowLeft, null, modifier = Modifier.size(20.dp))
                        Spacer(modifier = Modifier.width(6.dp))
                        Text(stringResource(R.string.recipe_cook_back), maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                    if (page < pageCount - 1) {
                        PrimaryButton(
                            onClick = { goTo(page + 1) },
                            large = true,
                            modifier = Modifier.weight(1f),
                            contentPadding = ButtonDefaults.ButtonWithIconContentPadding,
                        ) {
                            Text(stringResource(R.string.recipe_cook_next), maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Spacer(modifier = Modifier.width(6.dp))
                            Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, null, modifier = Modifier.size(20.dp))
                        }
                    } else {
                        PrimaryButton(
                            onClick = { close() },
                            large = true,
                            modifier = Modifier.weight(1f),
                        ) {
                            Text(stringResource(R.string.recipe_cook_done), maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                    }
                }
            }
        },
    ) { padding ->
        when {
            isLoading -> {
                Box(modifier = Modifier.fillMaxSize().padding(padding)) { LoadingScreen() }
            }

            steps.isEmpty() -> {
                Column(
                    modifier = Modifier.fillMaxSize().padding(padding).padding(Dimens.ScreenPadding),
                    verticalArrangement = Arrangement.Center,
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Text(
                        stringResource(R.string.recipe_cook_no_steps),
                        style = Ledger.type.bodyDense,
                        color = Ledger.colors.secondary,
                        textAlign = TextAlign.Center,
                    )
                    Spacer(modifier = Modifier.height(16.dp))
                    SecondaryButton(text = stringResource(R.string.recipe_cook_close), onClick = { close() })
                }
            }

            else -> {
                Column(modifier = Modifier.fillMaxSize().padding(padding)) {
                    PageIndicator(current = page, total = pageCount)
                    HorizontalPager(
                        state = pagerState,
                        modifier = Modifier.weight(1f).fillMaxWidth(),
                        key = { it },
                    ) { index ->
                        when {
                            index == 0 -> {
                                IngredientsPage(
                                    recipe = recipe,
                                    foodNames = foodNames,
                                    checked = checked,
                                    onToggle = { position, isChecked ->
                                        checked = if (isChecked) checked + position else checked - position
                                    },
                                )
                            }

                            index <= steps.size -> {
                                StepPage(number = index, step = steps[index - 1])
                            }

                            else -> {
                                FinishedPage(onLog = { logRecipe() })
                            }
                        }
                    }
                }
            }
        }
    }
}

/** How far through the recipe the cook is: one thin segment per page, ink up to the current one. */
@Composable
private fun PageIndicator(
    current: Int,
    total: Int,
) {
    val description = stringResource(R.string.recipe_cook_page_indicator, current + 1, total)
    Row(
        modifier =
            Modifier
                .fillMaxWidth()
                .padding(horizontal = Dimens.ScreenPadding, vertical = 10.dp)
                .height(Dimens.MacroBarHeight)
                .clearAndSetSemantics { contentDescription = description },
        horizontalArrangement = Arrangement.spacedBy(Dimens.SplitBarGap),
    ) {
        repeat(total) { index ->
            Box(
                modifier =
                    Modifier
                        .weight(1f)
                        .fillMaxHeight()
                        .clip(RoundedCornerShape(Dimens.BarRadius))
                        .background(if (index <= current) Ledger.colors.ink else Ledger.colors.hairline),
            )
        }
    }
}

@Composable
private fun IngredientsPage(
    recipe: Recipe?,
    foodNames: Map<String, String>,
    checked: List<Int>,
    onToggle: (Int, Boolean) -> Unit,
) {
    val unknownFood = stringResource(R.string.food_detail_default_title)
    val ingredients = recipe?.ingredients.orEmpty().sortedBy { it.sortOrder }
    Column(
        modifier =
            Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = Dimens.ScreenPadding)
                .padding(top = 12.dp, bottom = Dimens.ScreenPadding),
    ) {
        Text(
            stringResource(R.string.recipe_cook_ingredients_hint),
            style = Ledger.type.label,
            color = Ledger.colors.secondary,
        )
        Spacer(modifier = Modifier.height(Dimens.HeaderGap))
        SectionHeader(
            title = recipe?.let { stringResource(R.string.recipe_cook_servings, formatLocalizedNumber(it.totalServings, 2)) } ?: "",
        )
        ingredients.forEachIndexed { position, ingredient ->
            val isChecked = position in checked
            Row(
                modifier =
                    Modifier
                        .fillMaxWidth()
                        .heightIn(min = 52.dp)
                        .toggleable(
                            value = isChecked,
                            role = Role.Checkbox,
                            onValueChange = { onToggle(position, it) },
                        ),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Checkbox(
                    checked = isChecked,
                    onCheckedChange = null,
                    colors =
                        CheckboxDefaults.colors(
                            checkedColor = Ledger.colors.ink,
                            uncheckedColor = Ledger.colors.ink,
                            checkmarkColor = Ledger.colors.onInk,
                        ),
                )
                Text(
                    foodNames[ingredient.foodId] ?: unknownFood,
                    style = Ledger.type.body,
                    textDecoration = if (isChecked) TextDecoration.LineThrough else null,
                    color = if (isChecked) Ledger.colors.secondary else Ledger.colors.ink,
                    modifier = Modifier.weight(1f),
                )
                Text(
                    "${formatLocalizedNumber(ingredient.quantity, 2)} ${unitLabel(ingredient.servingUnit.value)}",
                    style = Ledger.type.rowValueLarge,
                    color = Ledger.colors.secondary,
                    textDecoration = if (isChecked) TextDecoration.LineThrough else null,
                    maxLines = 1,
                )
            }
            HairlineRule()
        }
    }
}

@Composable
private fun StepPage(
    number: Int,
    step: RecipeStep,
) {
    Column(
        modifier =
            Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = Dimens.ScreenPadding)
                .padding(top = 12.dp, bottom = Dimens.ScreenPadding),
    ) {
        step.imageUrl?.let { url ->
            FoodImage(
                imageUrl = url,
                contentDescription = stringResource(R.string.recipe_cook_step_photo, number),
                contentScale = ContentScale.Fit,
                modifier =
                    Modifier
                        .fillMaxWidth()
                        .heightIn(max = 320.dp)
                        .clip(RoundedCornerShape(Dimens.LargeRadius)),
            )
            Spacer(modifier = Modifier.size(20.dp))
        }
        Eyebrow(stringResource(R.string.recipe_edit_step_label, number))
        Spacer(modifier = Modifier.height(8.dp))
        // Read from arm's length at the stove: the title size, at regular weight for running text.
        Text(
            step.text,
            style = Ledger.type.title.copy(fontWeight = FontWeight.Normal, letterSpacing = Ledger.type.body.letterSpacing),
            color = Ledger.colors.ink,
        )
    }
}

@Composable
private fun FinishedPage(onLog: () -> Unit) {
    Column(
        modifier =
            Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(Dimens.ScreenPadding),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Icon(
            Icons.Default.Check,
            contentDescription = null,
            tint = Ledger.colors.ink,
            modifier = Modifier.size(40.dp),
        )
        Spacer(modifier = Modifier.size(16.dp))
        Text(
            stringResource(R.string.recipe_cook_finished_title),
            style = Ledger.type.title,
            color = Ledger.colors.ink,
            textAlign = TextAlign.Center,
        )
        Spacer(modifier = Modifier.size(8.dp))
        Text(
            stringResource(R.string.recipe_cook_finished_text),
            style = Ledger.type.bodyDense,
            color = Ledger.colors.secondary,
            textAlign = TextAlign.Center,
        )
        Spacer(modifier = Modifier.size(24.dp))
        PrimaryButton(onClick = onLog, contentPadding = ButtonDefaults.ButtonWithIconContentPadding) {
            Icon(Icons.Default.Add, null, modifier = Modifier.size(18.dp))
            Spacer(modifier = Modifier.width(8.dp))
            Text(stringResource(R.string.recipe_cook_log), maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}
