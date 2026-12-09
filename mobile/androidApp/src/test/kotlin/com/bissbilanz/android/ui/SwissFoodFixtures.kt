package com.bissbilanz.android.ui

import com.bissbilanz.api.generated.model.SwissFoodProduct

fun swissProduct(
    id: String = "290",
    name: String = "Apple, raw",
    language: String = "en",
    calories: Double = 52.0,
    protein: Double = 0.3,
    carbs: Double = 11.4,
    fat: Double = 0.2,
    fiber: Double = 2.3,
): SwissFoodProduct {
    val source = if (language == "de") "Schweizer Nährwertdatenbank, BLV" else "Swiss Food Composition Database, FSVO"
    return SwissFoodProduct(
        id = id,
        name = name,
        brand = source,
        category = null,
        generic = true,
        language = language,
        servingSize = 100.0,
        servingUnit = "g",
        calories = calories,
        protein = protein,
        carbs = carbs,
        fat = fat,
        fiber = fiber,
        sourceName = source,
        sourceUrl = "https://naehrwertdaten.ch",
        saturatedFat = 0.03,
        sugar = 10.3,
        sodium = 1.0,
        potassium = 119.0,
        calcium = 5.0,
        magnesium = 5.0,
        vitaminC = 7.0,
        vitaminE = 0.5,
        water = 85.6,
    )
}
