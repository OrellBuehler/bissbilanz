package com.bissbilanz.analytics

import kotlin.math.floor

/*
 * Port of src/lib/analytics/nutrient-reference-sets.ts, pinned by
 * tests/fixtures/shared/nutrient-references.json: which reference table the
 * nutrient insights compare with, from the nutrientReferenceSet and
 * customNutrientReferences preferences.
 */

val NUTRIENT_REFERENCE_SETS: List<String> = listOf("us", "ch", "custom")

const val DEFAULT_NUTRIENT_REFERENCE_SET = "us"

const val CUSTOM_REFERENCE_MAX_FACTOR = 100.0

val REFERENCE_KEYS: List<String> = RDA_VALUES.map { it.nutrientKey }

private val US_BY_KEY: Map<String, RdaEntry> = RDA_VALUES.associateBy { it.nutrientKey }

private val SWISS_BY_KEY: Map<String, RdaEntry> = SWISS_REFERENCE_VALUES.associateBy { it.nutrientKey }

fun nutrientReferenceSet(value: String?): String =
    if (value != null &&
        value in NUTRIENT_REFERENCE_SETS
    ) {
        value
    } else {
        DEFAULT_NUTRIENT_REFERENCE_SET
    }

fun customReferenceMax(nutrientKey: String): Double? =
    US_BY_KEY[nutrientKey]?.let {
        floor(maxOf(it.rdaMale, it.rdaFemale) * CUSTOM_REFERENCE_MAX_FACTOR * 100 + 0.5) / 100
    }

fun customReferenceValue(
    nutrientKey: String,
    value: Double?,
): Double? {
    val max = customReferenceMax(nutrientKey) ?: return null
    if (value == null || !value.isFinite()) return null
    return if (value > 0 && value <= max) value else null
}

fun nutrientReferenceTable(
    set: String?,
    custom: Map<String, Double>? = null,
): List<RdaEntry> {
    val active = nutrientReferenceSet(set)
    return RDA_VALUES.map { us ->
        when (active) {
            "ch" -> SWISS_BY_KEY[us.nutrientKey] ?: us
            "custom" -> customReferenceValue(us.nutrientKey, custom?.get(us.nutrientKey))?.let { customEntry(us, it) } ?: us
            else -> us
        }
    }
}

private fun customEntry(
    us: RdaEntry,
    value: Double,
): RdaEntry =
    us.copy(
        rdaMale = value,
        rdaFemale = value,
        earMale = null,
        earFemale = null,
        referenceType = if (us.referenceType == "cdrr") "cdrr" else "ai",
        per1000Kcal = null,
        source = "custom",
    )

fun storedCustomReferences(saved: Map<String, Double>?): Map<String, Double?> =
    REFERENCE_KEYS.associateWith { customReferenceValue(it, saved?.get(it)) }

fun firstInvalidCustomReference(values: Map<String, Double?>): String? =
    REFERENCE_KEYS.firstOrNull { key ->
        val value = values[key]
        value != null && customReferenceValue(key, value) == null
    }

fun referenceValueFor(
    entry: RdaEntry,
    sex: String?,
): Double =
    when (sex) {
        "male" -> entry.rdaMale
        "female" -> entry.rdaFemale
        else -> if (entry.referenceType == "cdrr") minOf(entry.rdaMale, entry.rdaFemale) else maxOf(entry.rdaMale, entry.rdaFemale)
    }

fun customReferencesPayload(
    values: Map<String, Double?>,
    sex: String?,
): Map<String, Double>? =
    RDA_VALUES
        .mapNotNull { us -> values[us.nutrientKey]?.takeIf { it != referenceValueFor(us, sex) }?.let { us.nutrientKey to it } }
        .toMap()
        .ifEmpty { null }

fun sodiumCeilingMg(
    set: String?,
    custom: Map<String, Double>? = null,
): Double {
    val sodium = nutrientReferenceTable(set, custom).firstOrNull { it.nutrientKey == "sodium" }
    return if (sodium != null) referenceValueFor(sodium, null) else SODIUM_CDRR_MG
}

fun referenceValues(
    set: String,
    sex: String?,
): Map<String, Double> = nutrientReferenceTable(set).associate { it.nutrientKey to referenceValueFor(it, sex) }
