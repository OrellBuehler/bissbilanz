package com.bissbilanz.recap

import kotlinx.serialization.Serializable

/** The diary a review is calculated from, as `recapInputSchema` on the web reads it (`tests/fixtures/shared/recap-input.json`). */
@Serializable
data class RecapInput(
    val year: Int,
    val timeZone: String,
    val waterGoalMl: Int,
    val earlier: RecapEarlier,
    val entries: List<RecapEntry>,
    val weights: List<RecapWeight>,
    val sleep: List<RecapSleep>,
    val supplements: List<RecapSupplement>,
    val water: List<RecapWater>,
    val fasts: List<RecapFast>,
)

@Serializable
data class RecapEarlier(
    val days: Int,
    val foods: List<String>,
)

@Serializable
data class RecapEntry(
    val date: String,
    val meal: String,
    val food: String?,
    val name: String?,
    val calories: Double,
    val protein: Double,
    val carbs: Double,
    val fat: Double,
    val fiber: Double,
    val eatenAt: String?,
    val supplement: Boolean,
)

@Serializable
data class RecapWeight(
    val date: String,
    val kg: Double,
)

@Serializable
data class RecapSleep(
    val date: String,
    val minutes: Int,
    val bedtime: String?,
    val wakeTime: String?,
)

@Serializable
data class RecapSupplement(
    val date: String,
    val name: String,
)

@Serializable
data class RecapWater(
    val date: String,
    val ml: Int,
)

@Serializable
data class RecapFast(
    val startedAt: String,
    val endedAt: String,
)
