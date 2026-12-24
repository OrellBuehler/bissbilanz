package com.bissbilanz.training

import com.bissbilanz.api.generated.model.TrainingSession
import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.json.Json

@OptIn(ExperimentalSerializationApi::class)
private val bridgeJson =
    Json {
        ignoreUnknownKeys = true
        encodeDefaults = true
        explicitNulls = false
    }

/**
 * [withResults] for iOS, whose workout documents are types of their own: the workout as JSON in
 * and out, with the text of `activities.json` and `rules.json`. A missing value reads as null.
 */
@Throws(IllegalArgumentException::class)
fun trainingResults(
    session: String,
    activities: String,
    rules: String,
): String {
    val catalog =
        TrainingCatalog(
            muscles = emptyList(),
            exercises = emptyList(),
            activities = bridgeJson.decodeFromString(activities),
            rules = bridgeJson.decodeFromString(rules),
        )
    val result = bridgeJson.decodeFromString<TrainingSession>(session).withResults(catalog)
    return bridgeJson.encodeToString(TrainingSession.serializer(), result)
}
