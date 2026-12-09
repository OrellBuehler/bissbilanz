package com.bissbilanz.util

import com.bissbilanz.api.generated.model.Food
import com.bissbilanz.api.generated.model.SwissFoodProduct

const val SWISS_SOURCE_URL = "https://naehrwertdaten.ch"

/** The brand an adopted Swiss food carries, which is how it keeps its source (server `SWISS_SOURCE_NAMES`). */
val SWISS_SOURCE_NAMES = setOf("Swiss Food Composition Database, FSVO", "Schweizer Nährwertdatenbank, BLV")

fun isSwissSource(brand: String?): Boolean = brand in SWISS_SOURCE_NAMES

fun swissServings(
    servings: Double,
    product: SwissFoodProduct,
    copy: Food,
): Double {
    if (copy.servingUnit.value != product.servingUnit || copy.servingSize <= 0 || copy.servingSize == product.servingSize) return servings
    return servings * product.servingSize / copy.servingSize
}

/** The product as a food to show or to prefill the food form with; never stored, its id is not a food id. */
fun SwissFoodProduct.asFood(): Food =
    Food(
        id = "swiss:$id",
        userId = "",
        name = name,
        brand = brand,
        servingSize = servingSize,
        servingUnit = Food.ServingUnit.entries.firstOrNull { it.value == servingUnit } ?: Food.ServingUnit.g,
        calories = calories,
        protein = protein,
        carbs = carbs,
        fat = fat,
        fiber = fiber,
        barcode = null,
        nutriScore = null,
        novaGroup = null,
        additives = null,
        ingredientsText = null,
        imageUrl = null,
        saturatedFat = saturatedFat,
        monounsaturatedFat = monounsaturatedFat,
        polyunsaturatedFat = polyunsaturatedFat,
        transFat = transFat,
        cholesterol = cholesterol,
        omega3 = omega3,
        omega6 = omega6,
        sugar = sugar,
        addedSugars = addedSugars,
        sugarAlcohols = sugarAlcohols,
        starch = starch,
        sodium = sodium,
        potassium = potassium,
        calcium = calcium,
        iron = iron,
        magnesium = magnesium,
        phosphorus = phosphorus,
        zinc = zinc,
        copper = copper,
        manganese = manganese,
        selenium = selenium,
        iodine = iodine,
        fluoride = fluoride,
        chromium = chromium,
        molybdenum = molybdenum,
        chloride = chloride,
        vitaminA = vitaminA,
        vitaminC = vitaminC,
        vitaminD = vitaminD,
        vitaminE = vitaminE,
        vitaminK = vitaminK,
        vitaminB1 = vitaminB1,
        vitaminB2 = vitaminB2,
        vitaminB3 = vitaminB3,
        vitaminB5 = vitaminB5,
        vitaminB6 = vitaminB6,
        vitaminB7 = vitaminB7,
        vitaminB9 = vitaminB9,
        vitaminB12 = vitaminB12,
        caffeine = caffeine,
        alcohol = alcohol,
        water = water,
        salt = salt,
    )
