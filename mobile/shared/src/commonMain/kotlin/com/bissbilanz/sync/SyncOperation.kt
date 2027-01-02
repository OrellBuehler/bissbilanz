package com.bissbilanz.sync

import com.bissbilanz.training.TrainingKind
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

@Serializable
sealed class SyncOperation {
    abstract val affectedTable: String?
    abstract val affectedId: String?
    abstract val description: String

    @Serializable
    @SerialName("create_food")
    data class CreateFood(
        val body: String,
        val localId: String? = null,
    ) : SyncOperation() {
        override val affectedTable = "foods"
        override val affectedId get() = localId
        override val description = "create food"
    }

    /** [body] is the whole edited `FoodCreate`; see [UpdateEntry] for [clearedKeys]. */
    @Serializable
    @SerialName("update_food")
    data class UpdateFood(
        val id: String,
        val body: String,
        val clearedKeys: List<String> = emptyList(),
    ) : SyncOperation() {
        override val affectedTable = "foods"
        override val affectedId get() = id
        override val description get() = "update food $id"
    }

    /** [body] is a `FoodUpdate` with only the fields to change; see [UpdateEntry] for [clearedKeys]. */
    @Serializable
    @SerialName("patch_food")
    data class PatchFood(
        val id: String,
        val body: String,
        val clearedKeys: List<String> = emptyList(),
    ) : SyncOperation() {
        override val affectedTable = "foods"
        override val affectedId get() = id
        override val description get() = "patch food $id"
    }

    @Serializable
    @SerialName("delete_food")
    data class DeleteFood(
        val id: String,
        // Only set once the user has confirmed a "used elsewhere" conflict
        // (see FoodRepository.forceDeleteFood) — a queued delete must never
        // force silently, or a still-referenced food dead-letters on the
        // very 409 that was supposed to ask the user first.
        val force: Boolean = false,
    ) : SyncOperation() {
        override val affectedTable = "foods"
        override val affectedId get() = id
        override val description get() = "delete food $id"
    }

    @Serializable
    @SerialName("toggle_favorite")
    data class ToggleFavorite(
        val id: String,
        val isFavorite: Boolean,
    ) : SyncOperation() {
        override val affectedTable = "foods"
        override val affectedId get() = id
        override val description get() = "toggle favorite $id"
    }

    /** Attaches or removes a food's image; a null [imageUrl] is a removal. */
    @Serializable
    @SerialName("set_food_image")
    data class SetFoodImage(
        val id: String,
        val imageUrl: String? = null,
    ) : SyncOperation() {
        override val affectedTable = "foods"
        override val affectedId get() = id
        override val description get() = "set food image $id"
    }

    /**
     * Replaces the user's labels for a food. Labels live in their own table
     * server-side and never ride on a food body, so this is its own operation;
     * the server treats it as an edit of the food for last-write-wins.
     */
    @Serializable
    @SerialName("set_food_labels")
    data class SetFoodLabels(
        val id: String,
        val labels: List<String>,
    ) : SyncOperation() {
        override val affectedTable = "foods"
        override val affectedId get() = id
        override val description get() = "set food labels $id"
    }

    @Serializable
    @SerialName("create_entry")
    data class CreateEntry(
        val body: String,
        val localId: String? = null,
    ) : SyncOperation() {
        override val affectedTable = "entries"
        override val affectedId get() = localId
        override val description = "create entry"
    }

    /**
     * [clearedKeys] carries the fields the user deliberately emptied. They are omitted
     * from [body] (the shared Json drops nulls), so the API layer re-adds them as
     * explicit JSON nulls when the operation finally uploads — which is what makes an
     * offline clear still clear.
     */
    @Serializable
    @SerialName("update_entry")
    data class UpdateEntry(
        val id: String,
        val body: String,
        val clearedKeys: List<String> = emptyList(),
    ) : SyncOperation() {
        override val affectedTable = "entries"
        override val affectedId get() = id
        override val description get() = "update entry $id"
    }

    @Serializable
    @SerialName("delete_entry")
    data class DeleteEntry(
        val id: String,
    ) : SyncOperation() {
        override val affectedTable = "entries"
        override val affectedId get() = id
        override val description get() = "delete entry $id"
    }

    @Serializable
    @SerialName("create_recipe")
    data class CreateRecipe(
        val body: String,
        val localId: String? = null,
    ) : SyncOperation() {
        override val affectedTable = "recipes"
        override val affectedId get() = localId
        override val description = "create recipe"
    }

    /** [clearedKeys] carries fields the user deliberately emptied — see [UpdateEntry]. */
    @Serializable
    @SerialName("update_recipe")
    data class UpdateRecipe(
        val id: String,
        val body: String,
        val clearedKeys: List<String> = emptyList(),
    ) : SyncOperation() {
        override val affectedTable = "recipes"
        override val affectedId get() = id
        override val description get() = "update recipe $id"
    }

    /** Attaches or removes a recipe's image; a null [imageUrl] is a removal. */
    @Serializable
    @SerialName("set_recipe_image")
    data class SetRecipeImage(
        val id: String,
        val imageUrl: String? = null,
    ) : SyncOperation() {
        override val affectedTable = "recipes"
        override val affectedId get() = id
        override val description get() = "set recipe image $id"
    }

    /** Replaces the user's labels for a recipe; same shape and last-write-wins treatment as [SetFoodLabels]. */
    @Serializable
    @SerialName("set_recipe_labels")
    data class SetRecipeLabels(
        val id: String,
        val labels: List<String>,
    ) : SyncOperation() {
        override val affectedTable = "recipes"
        override val affectedId get() = id
        override val description get() = "set recipe labels $id"
    }

    @Serializable
    @SerialName("delete_recipe")
    data class DeleteRecipe(
        val id: String,
        // See DeleteFood.force.
        val force: Boolean = false,
    ) : SyncOperation() {
        override val affectedTable = "recipes"
        override val affectedId get() = id
        override val description get() = "delete recipe $id"
    }

    @Serializable
    @SerialName("set_goals")
    data class SetGoals(
        val body: String,
    ) : SyncOperation() {
        override val affectedTable = "goals"
        override val affectedId: String? = null
        override val description = "set goals"
    }

    @Serializable
    @SerialName("create_weight")
    data class CreateWeight(
        val body: String,
        val localId: String? = null,
    ) : SyncOperation() {
        override val affectedTable = "weight"
        override val affectedId get() = localId
        override val description = "create weight entry"
    }

    @Serializable
    @SerialName("update_weight")
    data class UpdateWeight(
        val id: String,
        val body: String,
        val clearedKeys: List<String> = emptyList(),
    ) : SyncOperation() {
        override val affectedTable = "weight"
        override val affectedId get() = id
        override val description get() = "update weight entry $id"
    }

    @Serializable
    @SerialName("delete_weight")
    data class DeleteWeight(
        val id: String,
    ) : SyncOperation() {
        override val affectedTable = "weight"
        override val affectedId get() = id
        override val description get() = "delete weight entry $id"
    }

    /**
     * Uploads a completed fast. The id is the client UUID minted when the fast
     * started, and the server upserts on it, so edits made before the first upload
     * drained and retried uploads both land on the same row — no temp-id remap.
     */
    @Serializable
    @SerialName("upsert_fast")
    data class UpsertFast(
        val id: String,
        val body: String,
    ) : SyncOperation() {
        override val affectedTable = "fasts"
        override val affectedId get() = id
        override val description get() = "upsert fast $id"
    }

    @Serializable
    @SerialName("delete_fast")
    data class DeleteFast(
        val id: String,
    ) : SyncOperation() {
        override val affectedTable = "fasts"
        override val affectedId get() = id
        override val description get() = "delete fast $id"
    }

    /**
     * The whole document of the training module under the id the client chose. Queued with
     * [SyncQueue.enqueueDocument], which keeps only the newest write of each document.
     */
    @Serializable
    @SerialName("upsert_training")
    data class UpsertTraining(
        val kind: TrainingKind,
        val id: String,
        val body: String,
    ) : SyncOperation() {
        override val affectedTable get() = kind.queueTable
        override val affectedId get() = id
        override val description get() = "save ${kind.key} $id"
    }

    @Serializable
    @SerialName("delete_training")
    data class DeleteTraining(
        val kind: TrainingKind,
        val id: String,
    ) : SyncOperation() {
        override val affectedTable get() = kind.queueTable
        override val affectedId get() = id
        override val description get() = "delete ${kind.key} $id"
    }

    @Serializable
    @SerialName("create_supplement")
    data class CreateSupplement(
        val body: String,
        val localId: String? = null,
    ) : SyncOperation() {
        override val affectedTable = "supplements"
        override val affectedId get() = localId
        override val description = "create supplement"
    }

    /** See [UpdateEntry] for [clearedKeys]. */
    @Serializable
    @SerialName("update_supplement")
    data class UpdateSupplement(
        val id: String,
        val body: String,
        val clearedKeys: List<String> = emptyList(),
    ) : SyncOperation() {
        override val affectedTable = "supplements"
        override val affectedId get() = id
        override val description get() = "update supplement $id"
    }

    @Serializable
    @SerialName("delete_supplement")
    data class DeleteSupplement(
        val id: String,
    ) : SyncOperation() {
        override val affectedTable = "supplements"
        override val affectedId get() = id
        override val description get() = "delete supplement $id"
    }

    @Serializable
    @SerialName("log_supplement")
    data class LogSupplement(
        val supplementId: String,
        val date: String?,
    ) : SyncOperation() {
        override val affectedTable = "supplements"
        override val affectedId get() = supplementId
        override val description get() = "log supplement $supplementId"
    }

    @Serializable
    @SerialName("unlog_supplement")
    data class UnlogSupplement(
        val supplementId: String,
        val date: String,
    ) : SyncOperation() {
        override val affectedTable = "supplements"
        override val affectedId get() = supplementId
        override val description get() = "unlog supplement $supplementId"
    }

    /** See [UpdateEntry] for [clearedKeys]. [body] is an encoded `DayPropertiesSet`. */
    @Serializable
    @SerialName("set_day_properties")
    data class SetDayProperties(
        val date: String,
        val body: String,
        val clearedKeys: List<String> = emptyList(),
    ) : SyncOperation() {
        override val affectedTable = "day_properties"
        override val affectedId get() = date
        override val description get() = "set day properties $date"
    }

    @Serializable
    @SerialName("delete_day_properties")
    data class DeleteDayProperties(
        val date: String,
    ) : SyncOperation() {
        override val affectedTable = "day_properties"
        override val affectedId get() = date
        override val description get() = "delete day properties $date"
    }

    /** See [UpdateEntry] for [clearedKeys]. */
    @Serializable
    @SerialName("update_preferences")
    data class UpdatePreferences(
        val body: String,
        val clearedKeys: List<String> = emptyList(),
    ) : SyncOperation() {
        override val affectedTable = "preferences"
        override val affectedId: String? = null
        override val description = "update preferences"
    }

    @Serializable
    @SerialName("create_sleep")
    data class CreateSleep(
        val body: String,
        val localId: String? = null,
    ) : SyncOperation() {
        override val affectedTable = "sleep"
        override val affectedId get() = localId
        override val description = "create sleep entry"
    }

    @Serializable
    @SerialName("update_sleep")
    data class UpdateSleep(
        val id: String,
        val body: String,
        val clearedKeys: List<String> = emptyList(),
    ) : SyncOperation() {
        override val affectedTable = "sleep"
        override val affectedId get() = id
        override val description get() = "update sleep entry $id"
    }

    @Serializable
    @SerialName("delete_sleep")
    data class DeleteSleep(
        val id: String,
    ) : SyncOperation() {
        override val affectedTable = "sleep"
        override val affectedId get() = id
        override val description get() = "delete sleep entry $id"
    }

    @Serializable
    @SerialName("create_reminder")
    data class CreateReminder(
        val body: String,
        val localId: String? = null,
    ) : SyncOperation() {
        override val affectedTable = "reminders"
        override val affectedId get() = localId
        override val description = "create reminder"
    }

    @Serializable
    @SerialName("update_reminder")
    data class UpdateReminder(
        val id: String,
        val body: String,
    ) : SyncOperation() {
        override val affectedTable = "reminders"
        override val affectedId get() = id
        override val description get() = "update reminder $id"
    }

    @Serializable
    @SerialName("delete_reminder")
    data class DeleteReminder(
        val id: String,
    ) : SyncOperation() {
        override val affectedTable = "reminders"
        override val affectedId get() = id
        override val description get() = "delete reminder $id"
    }

    /** [body] is a `PlannedMealUpsert` carrying the client-minted [id], so a retry lands on the same row. */
    @Serializable
    @SerialName("upsert_planned_meal")
    data class UpsertPlannedMeal(
        val id: String,
        val body: String,
    ) : SyncOperation() {
        override val affectedTable = "meal_plan"
        override val affectedId get() = id
        override val description get() = "plan meal $id"
    }

    /** See [UpdateEntry] for [clearedKeys]. */
    @Serializable
    @SerialName("update_planned_meal")
    data class UpdatePlannedMeal(
        val id: String,
        val body: String,
        val clearedKeys: List<String> = emptyList(),
    ) : SyncOperation() {
        override val affectedTable = "meal_plan"
        override val affectedId get() = id
        override val description get() = "update planned meal $id"
    }

    @Serializable
    @SerialName("delete_planned_meal")
    data class DeletePlannedMeal(
        val id: String,
    ) : SyncOperation() {
        override val affectedTable = "meal_plan"
        override val affectedId get() = id
        override val description get() = "delete planned meal $id"
    }

    @Serializable
    @SerialName("upsert_shopping_item")
    data class UpsertShoppingItem(
        val id: String,
        val body: String,
    ) : SyncOperation() {
        override val affectedTable = "shopping_items"
        override val affectedId get() = id
        override val description get() = "add shopping item $id"
    }

    /** See [UpdateEntry] for [clearedKeys]. */
    @Serializable
    @SerialName("update_shopping_item")
    data class UpdateShoppingItem(
        val id: String,
        val body: String,
        val clearedKeys: List<String> = emptyList(),
    ) : SyncOperation() {
        override val affectedTable = "shopping_items"
        override val affectedId get() = id
        override val description get() = "update shopping item $id"
    }

    @Serializable
    @SerialName("delete_shopping_item")
    data class DeleteShoppingItem(
        val id: String,
    ) : SyncOperation() {
        override val affectedTable = "shopping_items"
        override val affectedId get() = id
        override val description get() = "delete shopping item $id"
    }

    /** [body] is a `ShoppingPrefSet`; a key in [clearedKeys] is forgotten. */
    @Serializable
    @SerialName("set_shopping_pref")
    data class SetShoppingPref(
        val key: String,
        val body: String,
        val clearedKeys: List<String> = emptyList(),
    ) : SyncOperation() {
        override val affectedTable = "shopping_prefs"
        override val affectedId get() = key
        override val description get() = "remember $key"
    }
}
