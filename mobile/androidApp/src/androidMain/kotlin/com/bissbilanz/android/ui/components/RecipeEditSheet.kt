package com.bissbilanz.android.ui.components

import android.util.Log
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.MenuBook
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheetProperties
import androidx.compose.material3.SheetValue
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.bissbilanz.ErrorReporter
import com.bissbilanz.android.BuildConfig
import com.bissbilanz.android.R
import com.bissbilanz.android.StoreScreenshots
import com.bissbilanz.android.ui.theme.Ledger
import com.bissbilanz.android.util.toEditableString
import com.bissbilanz.foodpackage.MAX_RECIPE_INGREDIENTS
import com.bissbilanz.model.*
import com.bissbilanz.repository.FoodRepository
import com.bissbilanz.repository.RecipeRepository
import com.bissbilanz.util.MAX_LABELS_PER_FOOD
import com.bissbilanz.util.MAX_RECIPE_NAME
import com.bissbilanz.util.RecipeField
import com.bissbilanz.util.RecipeStepDraft
import com.bissbilanz.util.caloriesPerHundredGrams
import com.bissbilanz.util.isSameUnitDimension
import com.bissbilanz.util.newTempId
import com.bissbilanz.util.normalizeLabel
import com.bissbilanz.util.toLocalizedDoubleOrNull
import com.bissbilanz.util.toStepInputs
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable
import org.koin.compose.koinInject

// Saved with the form, so only what the row shows: a whole Food per row would bloat the
// saved state. [foodName] is null when the food could not be resolved; the row still saves.
@Serializable
private data class RecipeIngredientRow(
    val key: String = newTempId(),
    val foodId: String = "",
    val foodName: String? = null,
    /** The food's own unit, which limits the units offered. */
    val foodUnit: String? = null,
    val quantity: String = "100",
    val unit: ServingUnit = ServingUnit.g,
)

private fun ingredientRow(
    food: Food?,
    foodId: String,
    quantity: Double,
    unitValue: String,
) = RecipeIngredientRow(
    foodId = foodId,
    foodName = food?.name,
    foodUnit = food?.servingUnit?.value,
    quantity = quantity.toEditableString(),
    unit = ServingUnit.entries.first { it.value == unitValue },
)

/**
 * Creates or edits a recipe as a ledger form: photo, name, servings and cooked weight,
 * labels and favorite, then the ingredients (amount and unit inline on each row) and the
 * steps; Save sits in the bottom bar.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun RecipeEditSheet(
    recipeId: String?,
    onDismiss: () -> Unit,
    onSaved: () -> Unit,
) {
    val recipeRepo: RecipeRepository = koinInject()
    val foodRepo: FoodRepository = koinInject()
    val errorReporter: ErrorReporter = koinInject()
    val scope = rememberCoroutineScope()
    // Saveable form state below survives rotation and process death; the recipe is
    // only fetched once, so a restored draft is not overwritten by the stored row.
    var loaded by rememberSaveable { mutableStateOf(recipeId == null) }
    var isLoading by remember { mutableStateOf(!loaded) }
    var isSaving by remember { mutableStateOf(false) }
    var isCoverUploading by remember { mutableStateOf(false) }
    var uploadingStepKeys by remember { mutableStateOf(emptySet<String>()) }
    var errorMessage by rememberSaveable { mutableStateOf<String?>(null) }
    // The recipe itself saved but its image didn't: the sheet stays open with the photo
    // error, so leaving it still has to report the save the caller's list must reflect.
    var bodySaved by rememberSaveable { mutableStateOf(false) }
    // A new recipe once its create went through: saving again updates it instead of
    // creating a second one.
    var createdId by rememberSaveable { mutableStateOf<String?>(null) }
    val isEditing = recipeId != null

    var name by rememberSaveable { mutableStateOf("") }
    var totalServings by rememberSaveable { mutableStateOf("1") }
    var isFavorite by rememberSaveable { mutableStateOf(false) }
    var imageUrl by rememberSaveable { mutableStateOf<String?>(null) }
    var originalImageUrl by rememberSaveable { mutableStateOf<String?>(null) }
    var cookedWeightText by rememberSaveable { mutableStateOf("") }
    var loadedCalories by rememberSaveable { mutableStateOf<Double?>(null) }
    var labels by rememberSaveable { mutableStateOf<List<String>>(emptyList()) }
    var originalLabels by rememberSaveable { mutableStateOf<List<String>>(emptyList()) }
    var labelInput by rememberSaveable { mutableStateOf("") }

    var ingredients by rememberSaveable(stateSaver = rememberJsonValueSaver<List<RecipeIngredientRow>>()) {
        mutableStateOf(emptyList())
    }
    var steps by rememberSaveable(stateSaver = rememberJsonValueSaver<List<RecipeStepDraft>>()) {
        mutableStateOf(emptyList())
    }
    // False when the recipe came from a cache that never downloaded its steps (offline
    // after a list-only refresh): the editor is hidden and a save leaves them untouched
    // rather than sending an empty list that would clear them on the server.
    var stepsAvailable by rememberSaveable { mutableStateOf(true) }
    var showFoodPicker by rememberSaveable { mutableStateOf(false) }
    var showRecipeSource by rememberSaveable { mutableStateOf(false) }

    // A removed step's upload is cancelled with its field, so only live steps count.
    val isPhotoUploading = isCoverUploading || steps.any { it.key in uploadingStepKeys }
    // Leaving mid-save or mid-upload would cancel it with this sheet's scope.
    val isBusy by rememberUpdatedState(isSaving || isPhotoUploading)
    val sheetState =
        rememberModalBottomSheetState(
            skipPartiallyExpanded = true,
            confirmValueChange = { it != SheetValue.Hidden || !isBusy },
        )
    val ingredientQuantities = ingredients.map { it.quantity.toLocalizedDoubleOrNull() }
    val servingsValue = totalServings.toLocalizedDoubleOrNull()

    val loadFailedMessage = stringResource(R.string.recipe_edit_load_failed)
    val saveFailedMessage = stringResource(R.string.recipe_edit_save_failed)
    val imageSaveFailedMessage = stringResource(R.string.food_image_save_failed)

    fun close() {
        if (bodySaved) onSaved() else onDismiss()
    }

    // The server's recipe response has no embedded `food` on ingredients — resolve each
    // one through FoodRepository (cache first, then network) so the sheet shows real
    // names instead of a generic placeholder. An ingredient whose food can't be resolved
    // (e.g. deleted, or offline with nothing cached) is NEVER dropped — it still saves.
    suspend fun resolveFood(foodId: String): Food? =
        foodRepo.getFoodCached(foodId) ?: try {
            foodRepo.getFood(foodId)
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            errorReporter.captureException(e)
            null
        }

    LaunchedEffect(recipeId) {
        if (recipeId != null && !loaded) {
            try {
                val recipe = recipeRepo.getRecipe(recipeId)
                name = recipe.name
                totalServings = recipe.totalServings.toEditableString()
                isFavorite = recipe.isFavorite
                imageUrl = recipe.imageUrl
                originalImageUrl = recipe.imageUrl
                cookedWeightText = recipe.cookedWeight?.toEditableString() ?: ""
                loadedCalories = recipe.calories
                labels = recipe.labels ?: emptyList()
                originalLabels = labels
                stepsAvailable = recipe.steps != null
                steps =
                    recipe.steps.orEmpty().sortedBy { it.sortOrder }.map {
                        RecipeStepDraft(key = newTempId(), text = it.text, imageUrl = it.imageUrl)
                    }
                ingredients =
                    recipe.ingredients.map { ing ->
                        ingredientRow(resolveFood(ing.foodId), ing.foodId, ing.quantity, ing.servingUnit.value)
                    }
                loaded = true
                errorMessage = null
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                Log.e("RecipeEditSheet", "Failed to load recipe", e)
                errorReporter.captureException(e)
                errorMessage = loadFailedMessage
            }
            isLoading = false
        }
    }

    // Debug-only: the design review screenshots open the ingredient picker or "Add from recipe".
    if (BuildConfig.DEBUG) {
        val screenshotSheet by StoreScreenshots.recipeSheet.collectAsStateWithLifecycle()
        LaunchedEffect(screenshotSheet, loaded) {
            if (!loaded) return@LaunchedEffect
            when (screenshotSheet) {
                StoreScreenshots.SHEET_PICKER -> showFoodPicker = true
                StoreScreenshots.SHEET_SOURCE -> showRecipeSource = true
                else -> return@LaunchedEffect
            }
            StoreScreenshots.consumeRecipeSheet()
        }
    }

    if (showFoodPicker) {
        FoodPickerSheet(
            title = stringResource(R.string.recipe_edit_add_ingredient),
            onDismiss = { showFoodPicker = false },
            onFoodSelected = { food ->
                ingredients = ingredients + ingredientRow(food, food.id, food.servingSize, food.servingUnit.value)
                showFoodPicker = false
            },
        )
    }

    if (showRecipeSource) {
        RecipeSourceSheet(
            existingCount = ingredients.size,
            excludeRecipeId = recipeId,
            onDismiss = { showRecipeSource = false },
            onAdd = { scaled ->
                showRecipeSource = false
                scope.launch {
                    val rows =
                        scaled.map { ing ->
                            ingredientRow(resolveFood(ing.foodId), ing.foodId, ing.quantity, ing.servingUnit.value)
                        }
                    ingredients = ingredients + rows
                }
            },
        )
    }

    fun save() {
        val nameVal = name.trim()
        val servingsVal = servingsValue?.takeIf { it > 0.0 } ?: return
        val quantities = ingredientQuantities.map { it?.takeIf { q -> q > 0.0 } ?: return }
        if (nameVal.isBlank() ||
            ingredients.isEmpty() ||
            ingredients.size > MAX_RECIPE_INGREDIENTS
        ) {
            return
        }
        isSaving = true
        errorMessage = null
        scope.launch {
            try {
                val ingredientInputs =
                    ingredients.zip(quantities) { ing, quantity ->
                        RecipeIngredientInput(
                            foodId = ing.foodId,
                            quantity = quantity,
                            servingUnit = ing.unit,
                        )
                    }
                val cookedWeightVal =
                    cookedWeightText.toLocalizedDoubleOrNull()?.takeIf { it > 0.0 }
                val existingId = (recipeId ?: createdId)?.let { recipeRepo.resolveId(it) }
                if (existingId != null) {
                    val id = existingId
                    recipeRepo.updateRecipe(
                        id,
                        RecipeUpdate(
                            name = nameVal,
                            totalServings = servingsVal,
                            ingredients = ingredientInputs,
                            isFavorite = isFavorite,
                            cookedWeight = cookedWeightVal,
                            steps = if (stepsAvailable) steps.toStepInputs() else null,
                        ),
                        cleared =
                            if (cookedWeightVal == null) setOf(RecipeField.COOKED_WEIGHT) else emptySet(),
                    )
                    bodySaved = true
                    // Labels live in their own table; only an actual edit is
                    // sent, because a user write replaces whatever a labeller
                    // seeded.
                    if (labels != originalLabels) {
                        recipeRepo.setLabels(id, labels)
                        originalLabels = labels
                    }
                    // Separate from the body: `imageUrl` defaults to
                    // null on RecipeUpdate and the client omits
                    // defaults, so a removal sent that way would be
                    // dropped and the old image would stay.
                    if (imageUrl != originalImageUrl) {
                        try {
                            recipeRepo.setImage(id, imageUrl)
                            originalImageUrl = imageUrl
                        } catch (e: Exception) {
                            if (e is kotlinx.coroutines.CancellationException) throw e
                            // The recipe is already saved, so this is
                            // the photo's failure alone; the generic
                            // save error would be a lie.
                            Log.e("RecipeEditSheet", "Failed to save recipe image", e)
                            errorReporter.captureException(e)
                            errorMessage = imageSaveFailedMessage
                            isSaving = false
                            return@launch
                        }
                    }
                } else {
                    // No id yet, so the already-uploaded URL rides
                    // along on the create body.
                    val created =
                        recipeRepo.createRecipe(
                            RecipeCreate(
                                name = nameVal,
                                totalServings = servingsVal,
                                ingredients = ingredientInputs,
                                isFavorite = isFavorite,
                                imageUrl = imageUrl,
                                cookedWeight = cookedWeightVal,
                                steps = steps.toStepInputs(),
                            ),
                        )
                    createdId = created.id
                    originalImageUrl = imageUrl
                    bodySaved = true
                    if (labels.isNotEmpty()) recipeRepo.setLabels(created.id, labels)
                    originalLabels = labels
                }
                isSaving = false
                sheetState.hide()
                onSaved()
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                Log.e("RecipeEditSheet", "Failed to save recipe", e)
                errorReporter.captureException(e)
                errorMessage = saveFailedMessage
            }
            isSaving = false
        }
    }

    LedgerBottomSheet(
        onDismissRequest = { if (!isBusy) close() },
        sheetState = sheetState,
        // Back bypasses confirmValueChange.
        properties = ModalBottomSheetProperties(shouldDismissOnBackPress = !isBusy),
    ) {
        if (isLoading) {
            Box(modifier = Modifier.fillMaxWidth().padding(48.dp), contentAlignment = Alignment.Center) {
                LedgerLoadingRow()
            }
        } else {
            val canSave =
                !isBusy &&
                    name.isNotBlank() &&
                    ingredients.isNotEmpty() &&
                    ingredients.size <= MAX_RECIPE_INGREDIENTS &&
                    ingredientQuantities.all { it != null && it > 0.0 } &&
                    (servingsValue ?: 0.0) > 0.0
            LedgerSheetLayout(
                header = {
                    ScreenHeader(
                        title =
                            if (isEditing) {
                                stringResource(R.string.recipe_edit_edit_title)
                            } else {
                                stringResource(R.string.recipe_edit_create_title)
                            },
                    ) {
                        HeaderTextAction(
                            stringResource(R.string.action_close),
                            { scope.launch { sheetState.hide() }.invokeOnCompletion { close() } },
                            enabled = !isBusy,
                            dismiss = true,
                        )
                    }
                },
                bottomBar = {
                    BottomActionBar {
                        PrimaryButton(onClick = { save() }, enabled = canSave, large = true, modifier = Modifier.weight(1f)) {
                            if (isSaving) {
                                CircularProgressIndicator(
                                    modifier = Modifier.size(18.dp),
                                    color = Ledger.colors.tertiary,
                                    strokeWidth = 2.dp,
                                )
                            } else {
                                Text(stringResource(R.string.action_save), maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                        }
                    }
                },
            ) {
                FoodImageField(
                    imageUrl = imageUrl,
                    onImageUrlChange = { imageUrl = it },
                    modifier = Modifier.fillMaxWidth(),
                    label = stringResource(R.string.recipe_image_label),
                    onUploadingChange = { isCoverUploading = it },
                )

                LedgerLabeledField(
                    value = name,
                    onValueChange = { if (it.length <= MAX_RECIPE_NAME) name = it },
                    label = stringResource(R.string.recipe_edit_name),
                    modifier = Modifier.fillMaxWidth(),
                )
                FoodLabelsInput(
                    labels = labels,
                    input = labelInput,
                    onInputChange = { labelInput = it },
                    onAdd = {
                        val value = normalizeLabel(labelInput)
                        if (value != null && value !in labels && labels.size < MAX_LABELS_PER_FOOD) {
                            labels = labels + value
                        }
                        labelInput = ""
                    },
                    onRemove = { label -> labels = labels - label },
                    hint = stringResource(R.string.recipe_edit_labels_hint),
                )
                // The batch: how many servings it makes and what it weighs cooked, as a ledger.
                val cookedWeightVal = cookedWeightText.toLocalizedDoubleOrNull()
                val perHundredG =
                    loadedCalories?.let { cals ->
                        caloriesPerHundredGrams(cals, cookedWeightVal, servingsValue?.takeIf { it > 0.0 } ?: 1.0)
                    }
                Column {
                    LedgerAmountRow(
                        label = stringResource(R.string.recipe_edit_total_servings),
                        value = totalServings,
                        onValueChange = { totalServings = it },
                        isError = servingsValue == null || servingsValue <= 0.0,
                    )
                    LedgerAmountRow(
                        label = stringResource(R.string.recipe_edit_cooked_weight),
                        value = cookedWeightText,
                        onValueChange = { cookedWeightText = it },
                        note =
                            perHundredG?.let { stringResource(R.string.recipe_edit_cooked_weight_per_100g, it.toInt()) }
                                ?: stringResource(R.string.recipe_edit_cooked_weight_hint),
                    )
                    ToggleRow(
                        label = stringResource(R.string.action_favorite),
                        checked = isFavorite,
                        onCheckedChange = { isFavorite = it },
                    )
                    HairlineRule()
                }

                Column(modifier = Modifier.fillMaxWidth().padding(top = 8.dp)) {
                    SectionHeader(stringResource(R.string.recipe_edit_ingredients_count, ingredients.size)) {
                        SectionAddAction(
                            text = stringResource(R.string.action_add),
                            onClick = { showFoodPicker = true },
                            enabled = ingredients.size < MAX_RECIPE_INGREDIENTS,
                        )
                    }
                    if (ingredients.size > MAX_RECIPE_INGREDIENTS) {
                        FormNote(
                            stringResource(R.string.recipe_edit_too_many_ingredients, MAX_RECIPE_INGREDIENTS),
                            isError = true,
                            modifier = Modifier.padding(top = 8.dp),
                        )
                    }
                    ingredients.forEachIndexed { index, ingredient ->
                        key(ingredient.key) {
                            val compatibleUnits =
                                ingredient.foodUnit?.let { foodUnit ->
                                    ServingUnit.entries.filter { isSameUnitDimension(it.value, foodUnit) }
                                } ?: ServingUnit.entries.toList()
                            IngredientRow(
                                name = ingredient.foodName ?: stringResource(R.string.food_detail_default_title),
                                quantity = ingredient.quantity,
                                onQuantityChange = { newQty ->
                                    ingredients = ingredients.map { if (it.key == ingredient.key) it.copy(quantity = newQty) else it }
                                },
                                quantityError = ingredientQuantities[index].let { it == null || it <= 0.0 },
                                unit = ingredient.unit,
                                units = compatibleUnits,
                                onUnitChange = { unit ->
                                    ingredients = ingredients.map { if (it.key == ingredient.key) it.copy(unit = unit) else it }
                                },
                                onRemove = { ingredients = ingredients.filter { it.key != ingredient.key } },
                            )
                        }
                    }
                    if (ingredients.isEmpty()) {
                        FormNote(stringResource(R.string.recipe_edit_no_ingredients), modifier = Modifier.padding(vertical = 12.dp))
                    }
                    SectionLinkButton(
                        text = stringResource(R.string.recipe_edit_add_from_recipe),
                        icon = Icons.AutoMirrored.Filled.MenuBook,
                        onClick = { showRecipeSource = true },
                        enabled = ingredients.size < MAX_RECIPE_INGREDIENTS,
                        modifier = Modifier.padding(top = 4.dp),
                    )
                }

                if (stepsAvailable) {
                    RecipeStepsEditor(
                        steps = steps,
                        onStepsChange = { steps = it },
                        onStepUploadingChange = { key, uploading ->
                            uploadingStepKeys = if (uploading) uploadingStepKeys + key else uploadingStepKeys - key
                        },
                        modifier = Modifier.padding(top = 8.dp),
                    )
                } else {
                    FormNote(stringResource(R.string.recipe_edit_steps_unavailable))
                }

                errorMessage?.let { FormNote(it, isError = true) }
            }
        }
    }
}

/**
 * One ingredient as a ledger row: its name, then the amount, unit and remove action inline,
 * a hairline below.
 */
@Composable
private fun IngredientRow(
    name: String,
    quantity: String,
    onQuantityChange: (String) -> Unit,
    quantityError: Boolean,
    unit: ServingUnit,
    units: List<ServingUnit>,
    onUnitChange: (ServingUnit) -> Unit,
    onRemove: () -> Unit,
) {
    val amountLabel = stringResource(R.string.recipe_edit_amount)
    val unitLabelText = stringResource(R.string.recipe_edit_unit)
    Column {
        Row(
            modifier = Modifier.fillMaxWidth().heightIn(min = 56.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Text(
                name,
                style = Ledger.type.bodyDense,
                color = Ledger.colors.ink,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f).padding(vertical = 6.dp),
            )
            LedgerCompactField(
                value = quantity,
                onValueChange = onQuantityChange,
                contentDescription = "$amountLabel, $name",
                isError = quantityError,
                width = 72.dp,
            )
            LedgerCompactSelect(
                selectedLabel = unitLabel(unit.value),
                options = units.map { unitLabel(it.value) to it },
                onSelect = onUnitChange,
                contentDescription = "$unitLabelText, $name",
            )
            HeaderIconAction(
                Icons.Default.Close,
                stringResource(R.string.recipe_edit_remove),
                onRemove,
                tint = Ledger.colors.destructive,
            )
        }
        HairlineRule()
    }
}
