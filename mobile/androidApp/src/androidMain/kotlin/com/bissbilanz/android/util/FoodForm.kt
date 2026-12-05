package com.bissbilanz.android.util

import com.bissbilanz.model.Food
import com.bissbilanz.model.FoodCreate
import com.bissbilanz.model.ServingUnit
import com.bissbilanz.util.toLocalizedDoubleOrNull
import com.bissbilanz.util.withNutrients
import kotlinx.serialization.json.Json

/** The food edit sheet's fields as typed, the optional nutrients by their API key. */
data class FoodForm(
    val name: String = "",
    val brand: String = "",
    val servingSize: String = "100",
    val servingUnit: ServingUnit = ServingUnit.g,
    val calories: String = "",
    val protein: String = "",
    val carbs: String = "",
    val fat: String = "",
    val fiber: String = "",
    val barcode: String = "",
    val isFavorite: Boolean = false,
    val nutrients: Map<String, String> = emptyMap(),
)

enum class FoodFormIssue {
    NAME_REQUIRED,
    REQUIRED_FIELDS,
    NOT_A_NUMBER,
    INVALID_VALUES,
}

sealed interface FoodFormResult {
    data class Valid(
        val food: FoodCreate,
    ) : FoodFormResult

    data class Invalid(
        val issue: FoodFormIssue,
    ) : FoodFormResult
}

fun Food.toFoodForm(json: Json): FoodForm =
    FoodForm(
        name = name,
        brand = brand.orEmpty(),
        servingSize = servingSize.toEditableString(),
        servingUnit = ServingUnit.entries.first { it.value == servingUnit.value },
        calories = calories.toEditableString(),
        protein = protein.toEditableString(),
        carbs = carbs.toEditableString(),
        fat = fat.toEditableString(),
        fiber = fiber.toEditableString(),
        barcode = barcode.orEmpty(),
        isFavorite = isFavorite,
        nutrients = optionalNutrientValues(json),
    )

/**
 * The [FoodCreate] the form describes. A field that is not a number is an error rather
 * than an empty field: dropping "5 mg" would clear the stored value on save. With
 * [perHundredBasis] the nutrients were typed per 100 g/ml and are scaled to the serving.
 */
fun FoodForm.toFoodCreate(
    perHundredBasis: Boolean,
    json: Json,
): FoodFormResult {
    val nameValue = name.trim()
    if (nameValue.isEmpty()) return FoodFormResult.Invalid(FoodFormIssue.NAME_REQUIRED)
    if (listOf(servingSize, calories, protein, carbs, fat).any { it.isBlank() }) {
        return FoodFormResult.Invalid(FoodFormIssue.REQUIRED_FIELDS)
    }
    val serving = servingSize.formNumber()
    val caloriesValue = calories.formNumber()
    val proteinValue = protein.formNumber()
    val carbsValue = carbs.formNumber()
    val fatValue = fat.formNumber()
    val fiberValue = if (fiber.isBlank()) 0.0 else fiber.formNumber()
    val optional = nutrients.filterValues { it.isNotBlank() }.mapValues { (_, text) -> text.formNumber() }
    if (serving == null ||
        caloriesValue == null ||
        proteinValue == null ||
        carbsValue == null ||
        fatValue == null ||
        fiberValue == null ||
        optional.values.any { it == null }
    ) {
        return FoodFormResult.Invalid(FoodFormIssue.NOT_A_NUMBER)
    }
    val values = listOf(caloriesValue, proteinValue, carbsValue, fatValue, fiberValue) + optional.values.filterNotNull()
    if (serving <= 0 || values.any { it < 0 }) return FoodFormResult.Invalid(FoodFormIssue.INVALID_VALUES)

    // Per-100 input is normalized to the serving in grams/millilitres first (33 cl
    // is 330 ml), then scaled by servingInBase/100. Per-serving input keeps factor 1.
    val servingInBase = serving * servingUnit.baseUnitsPerUnit()
    val factor = if (perHundredBasis && servingInBase > 0) servingInBase / 100 else 1.0
    val food =
        FoodCreate(
            name = nameValue,
            brand = brand.trim().ifEmpty { null },
            servingSize = serving,
            servingUnit = servingUnit,
            calories = caloriesValue * factor,
            protein = proteinValue * factor,
            carbs = carbsValue * factor,
            fat = fatValue * factor,
            fiber = fiberValue * factor,
            barcode = barcode.trim().ifEmpty { null },
            isFavorite = isFavorite,
        )
    return FoodFormResult.Valid(food.withNutrients(nutrients.mapValues { (key, _) -> optional[key]?.times(factor) }, json))
}

private fun String.formNumber(): Double? = toLocalizedDoubleOrNull()?.takeIf { it.isFinite() }

/**
 * Grams (mass) or millilitres (volume) in one unit, so a serving can be normalized to
 * the 100 g/ml basis packaging labels use. Mirrors `ServingUnit.baseUnitsPerUnit` on iOS.
 */
fun ServingUnit.baseUnitsPerUnit(): Double =
    when (this) {
        ServingUnit.g, ServingUnit.ml -> 1.0
        ServingUnit.kg, ServingUnit.l -> 1000.0
        ServingUnit.cl -> 10.0
        ServingUnit.oz -> 28.35
        ServingUnit.lb -> 453.59
        ServingUnit.fl_oz -> 29.57
        ServingUnit.cup -> 240.0
        ServingUnit.tbsp -> 15.0
        ServingUnit.tsp -> 5.0
    }
