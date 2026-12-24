package com.bissbilanz.training

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

/** The files of `training-data/dist`, which every platform reads in place. */
@Serializable
data class LocalizedText(
    val en: String,
    val de: String,
) {
    fun text(language: String): String = if (language == "de") de else en
}

@Serializable
data class Muscle(
    val id: String,
    val name: LocalizedText,
    val detail: LocalizedText? = null,
    val region: String,
    /** Set on a part of a muscle, which is never added to the whole. */
    val parent: String? = null,
)

@Serializable
data class CatalogExercise(
    val id: String,
    val name: LocalizedText,
    val aka: List<String> = emptyList(),
    val equipment: String,
    val pattern: String,
    val mode: String,
    val perSide: Boolean,
    val muscles: Map<String, Double>,
    val alsoInvolved: List<String> = emptyList(),
    /** Where the muscles come from: "study", "anatomy" or "convention". */
    val basis: String? = null,
)

@Serializable
data class Activity(
    val id: String,
    val name: LocalizedText,
    val aka: List<String> = emptyList(),
    val distance: Boolean,
    val met: Double,
    val metByEffort: Map<String, Double>,
)

@Serializable
data class TrainingRules(
    val patterns: Map<String, String>,
    val restSec: RestRules,
    val defaults: DefaultRules,
    val weightStepKg: Map<String, Double>,
    val cardio: CardioRules,
    val strengthMet: Double,
) {
    fun weightStep(equipment: String): Double = weightStepKg[equipment] ?: weightStepKg.getValue("other")

    fun restFor(pattern: String?): Int =
        when (patterns[pattern]) {
            "isolation" -> restSec.isolation
            "core" -> restSec.core
            else -> restSec.compound
        }
}

@Serializable
data class RestRules(
    val compound: Int,
    val isolation: Int,
    val core: Int,
)

@Serializable
data class DefaultRules(
    val sets: Int,
    val reps: List<Int>,
    val seconds: Int,
    val cardioMinutes: Int,
)

@Serializable
data class CardioRules(
    val easyUpToRating: Double,
    val hardFromRating: Double,
    val hardFromMet: Double,
    val strollBelowKmh: Double,
    val strollActivities: List<String>,
    val ratings: Map<String, Double>,
)

@Serializable
private data class CatalogFile(
    val muscles: List<Muscle>,
    val exercises: List<CatalogExercise>,
)

class TrainingCatalog(
    val muscles: List<Muscle>,
    val exercises: List<CatalogExercise>,
    val activities: List<Activity>,
    val rules: TrainingRules,
) {
    val muscleById: Map<String, Muscle> = muscles.associateBy { it.id }
    val exerciseById: Map<String, CatalogExercise> = exercises.associateBy { it.id }
    val activityById: Map<String, Activity> = activities.associateBy { it.id }

    companion object {
        private val json = Json { ignoreUnknownKeys = true }

        /** From the text of `catalog.json`, `activities.json` and `rules.json`. */
        fun parse(
            catalog: String,
            activities: String,
            rules: String,
        ): TrainingCatalog {
            val file = json.decodeFromString<CatalogFile>(catalog)
            return TrainingCatalog(
                muscles = file.muscles,
                exercises = file.exercises,
                activities = json.decodeFromString(activities),
                rules = json.decodeFromString(rules),
            )
        }

        /** From the text of `texts.json`: the two or three lines on how to do an exercise. */
        fun parseHowTo(texts: String): Map<String, LocalizedText> = json.decodeFromString(texts)
    }
}
