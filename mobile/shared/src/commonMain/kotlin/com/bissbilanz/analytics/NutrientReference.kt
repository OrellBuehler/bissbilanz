package com.bissbilanz.analytics

/*
 * Port of src/lib/analytics/nutrient-reference.ts: what can honestly be said about
 * one person's usual intake against the IOM references (IOM 2000; Barr, Murphy &
 * Poos 2002), locked to the TypeScript by the `assessAdequacy` golden vectors.
 *
 *  - at or above the RDA: "likely_adequate"; between the EAR and the RDA:
 *    "uncertain"; below the EAR: "likely_inadequate"; below an RDA (PRI) without
 *    an EAR (Swiss vitamin D, iodine, thiamin, niacin): "uncertain";
 *  - AI-only nutrients: at or above the AI is "likely_adequate", below it is
 *    "no_conclusion";
 *  - sodium (CDRR): at or below the ceiling is fine, above it is "above_limit";
 *  - "depends_on_sex" when the two sex-specific references disagree and the
 *    user has not said which applies.
 *
 * Verdicts, reference types and sexes are the wire strings the server uses, so
 * they cross to Swift as plain strings.
 */

data class AdequacyAssessment(
    val verdict: String,
    /** Intake as % of [target] (the stricter target when sex is unknown). */
    val pct: Double,
    /** Range of % across the two sex-specific targets; equal when sex is known. */
    val pctLow: Double,
    val pctHigh: Double,
    val target: Double,
    val targetLow: Double,
    val targetHigh: Double,
    /** "rda", "ai" or "cdrr". */
    val type: String,
)

private data class NutrientReference(
    val target: Double,
    val ear: Double?,
    val type: String,
)

/**
 * The reference for one sex. Energy-scaled AIs (fiber, 14 g per 1000 kcal) use the
 * person's mean intake when known.
 */
private fun nutrientReference(
    entry: RdaEntry,
    sex: String,
    avgCalories: Double?,
): NutrientReference {
    val male = sex == "male"
    val fixed = if (male) entry.rdaMale else entry.rdaFemale
    val ear = if (male) entry.earMale else entry.earFemale
    val per1000 = entry.per1000Kcal
    val target = if (per1000 != null && avgCalories != null && avgCalories > 0) per1000 * avgCalories / 1000.0 else fixed
    return NutrientReference(target, ear, entry.referenceType)
}

private fun verdictFor(
    intake: Double,
    ref: NutrientReference,
): String =
    when (ref.type) {
        "cdrr" -> if (intake <= ref.target) "likely_adequate" else "above_limit"
        "ai" -> if (intake >= ref.target) "likely_adequate" else "no_conclusion"
        else ->
            when {
                intake >= ref.target -> "likely_adequate"
                ref.ear == null || intake >= ref.ear -> "uncertain"
                else -> "likely_inadequate"
            }
    }

/** [sex] is "male", "female" or null when the user has not set it. */
fun assessAdequacy(
    entry: RdaEntry,
    intake: Double,
    sex: String?,
    avgCalories: Double? = null,
): AdequacyAssessment {
    fun pctOf(target: Double) = if (target > 0) intake / target * 100.0 else 0.0
    if (sex == "male" || sex == "female") {
        val ref = nutrientReference(entry, sex, avgCalories)
        val pct = pctOf(ref.target)
        return AdequacyAssessment(
            verdict = verdictFor(intake, ref),
            pct = pct,
            pctLow = pct,
            pctHigh = pct,
            target = ref.target,
            targetLow = ref.target,
            targetHigh = ref.target,
            type = ref.type,
        )
    }

    val male = nutrientReference(entry, "male", avgCalories)
    val female = nutrientReference(entry, "female", avgCalories)
    val maleVerdict = verdictFor(intake, male)
    val femaleVerdict = verdictFor(intake, female)
    val targetLow = minOf(male.target, female.target)
    val targetHigh = maxOf(male.target, female.target)
    // The stricter (larger) target is the one a shortfall would show against —
    // except for a ceiling, where the lower limit is the stricter one.
    val strict = if (male.type == "cdrr") targetLow else targetHigh
    return AdequacyAssessment(
        verdict = if (maleVerdict == femaleVerdict) maleVerdict else "depends_on_sex",
        pct = pctOf(strict),
        pctLow = pctOf(targetHigh),
        pctHigh = pctOf(targetLow),
        target = strict,
        targetLow = targetLow,
        targetHigh = targetHigh,
        type = male.type,
    )
}
