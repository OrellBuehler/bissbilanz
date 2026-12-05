package com.bissbilanz.util

import com.bissbilanz.api.generated.model.FoodCreate
import kotlinx.serialization.descriptors.PrimitiveKind
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.encodeToJsonElement
import kotlinx.serialization.json.jsonObject

/**
 * A field of a partial-update body the caller can deliberately clear.
 *
 * The shared [Json] runs with `encodeDefaults = false`, so a `null` property of a
 * generated `*Update` model is simply omitted from the PATCH body — on the wire that is
 * indistinguishable from "leave this field alone", and the server only writes a column
 * when the key is present. Clearing therefore has to travel as an explicit JSON `null`,
 * which the generated models cannot express (they are regenerated from the OpenAPI spec
 * and must not be hand-edited). The intent rides alongside the body as a set of keys
 * instead; [encodePartialUpdate] turns those into the explicit nulls just before the
 * request, and the sync queue carries them so an offline clear still clears on upload.
 */
interface ClearableField {
    val jsonKey: String
}

/**
 * Clearable fields of `EntryUpdate`. Only the columns the server accepts an explicit
 * null for are listed: `mealType`, `servings`, `date`, `foodId`, `recipeId` and
 * `eatenAt` are optional-but-not-nullable in `entryUpdateSchema` (and a null `eatenAt`
 * would mean "now", not "clear").
 */
enum class EntryField(
    override val jsonKey: String,
) : ClearableField {
    NOTES("notes"),
    QUICK_NAME("quickName"),
    QUICK_CALORIES("quickCalories"),
    QUICK_PROTEIN("quickProtein"),
    QUICK_CARBS("quickCarbs"),
    QUICK_FAT("quickFat"),
    QUICK_FIBER("quickFiber"),
    QUICK_NUTRIENTS("quickNutrients"),
}

/** Clearable fields of `PreferencesUpdate`. */
enum class PreferencesField(
    override val jsonKey: String,
) : ClearableField {
    BIOLOGICAL_SEX("biologicalSex"),
}

/** Clearable fields of `WeightUpdate`; only `notes` is nullable in `weightUpdateSchema`. */
enum class WeightField(
    override val jsonKey: String,
) : ClearableField {
    NOTES("notes"),
}

/**
 * Clearable fields of `SleepUpdate`: the nullable columns of `sleepUpdateSchema`.
 * `durationMinutes`, `quality` and `entryDate` are optional but not nullable.
 */
enum class SleepField(
    override val jsonKey: String,
) : ClearableField {
    BEDTIME("bedtime"),
    WAKE_TIME("wakeTime"),
    WAKE_UPS("wakeUps"),
    NOTES("notes"),
}

/** Clearable fields of the `SupplementCreate` body a supplement PATCH sends. */
enum class SupplementField(
    override val jsonKey: String,
) : ClearableField {
    SCHEDULE_DAYS("scheduleDays"),
}

/** Clearable fields of `RecipeUpdate`. */
enum class RecipeField(
    override val jsonKey: String,
) : ClearableField {
    COOKED_WEIGHT("cookedWeight"),
}

/**
 * Clearable fields of `AiTaskUpdate`. `description`, `mealType` and `eatenAt` are all
 * optional-and-nullable in `aiTaskUpdateSchema`, so editing a task can remove its meal
 * type or eaten time (and empty its description, as long as a photo remains) rather
 * than only ever replacing them. `date` and `photoUrls` cannot be cleared — a task
 * always needs a date, and an emptied photo set is sent as `[]`, not `null`.
 */
enum class AiTaskField(
    override val jsonKey: String,
) : ClearableField {
    DESCRIPTION("description"),
    MEAL_TYPE("mealType"),
    EATEN_AT("eatenAt"),
}

/** Clearable fields of the `DayPropertiesSet` body the day-properties PUT sends. */
enum class DayPropertiesField(
    override val jsonKey: String,
) : ClearableField {
    NOTES("notes"),
    WATER_ML("waterMl"),
    ACTIVITY_CALORIES("activityCalories"),
    ACTIVITY_CALORIES_SOURCE("activityCaloriesSource"),
    ACTIVITY_NOTE("activityNote"),
}

/** Wire keys for a set of clearable fields, sorted so the queued payload is stable. */
fun Collection<ClearableField>.jsonKeys(): List<String> = map { it.jsonKey }.sorted().distinct()

/**
 * The keys of `FoodCreate` a food edit can empty: the brand, the barcode and every
 * nutrient (each optional number of the model). The Nutri-Score, NOVA group, additives,
 * ingredients text and photo are not on the edit form, so an edit never clears them.
 */
val FOOD_CLEARABLE_KEYS: List<String> =
    FoodCreate.serializer().descriptor.let { descriptor ->
        val nutrients =
            (0 until descriptor.elementsCount).filter {
                val element = descriptor.getElementDescriptor(it)
                element.isNullable && element.kind == PrimitiveKind.DOUBLE
            }
        listOf("brand", "barcode") + nutrients.map { descriptor.getElementName(it) }
    }

/**
 * The [FOOD_CLEARABLE_KEYS] that [before] holds a value for and [after] leaves empty. A
 * food edit uploads the whole `FoodCreate`, whose nulls the shared Json drops, so these
 * travel next to the body and become explicit nulls in the PATCH.
 */
inline fun <reified A, reified B> Json.clearedFoodKeys(
    before: A,
    after: B,
): List<String> {
    val old = encodeToJsonElement(before).jsonObject
    val new = encodeToJsonElement(after).jsonObject
    val held = { value: JsonElement? -> value != null && value !is JsonNull }
    return FOOD_CLEARABLE_KEYS.filter { held(old[it]) && !held(new[it]) }.sorted()
}

/**
 * Encodes [value] and adds an explicit JSON `null` for every key in [clearedKeys], so a
 * field the user emptied reaches the server as a clear instead of being omitted.
 */
inline fun <reified T> Json.encodePartialUpdate(
    value: T,
    clearedKeys: Collection<String>,
): JsonObject {
    val encoded = encodeToJsonElement(value).jsonObject
    if (clearedKeys.isEmpty()) return encoded
    val merged = encoded.toMutableMap()
    for (key in clearedKeys) merged[key] = JsonNull
    return JsonObject(merged)
}
