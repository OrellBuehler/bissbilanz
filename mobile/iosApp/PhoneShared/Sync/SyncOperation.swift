import Foundation

/// One queued offline write, mirroring the Android `SyncOperation` hierarchy.
/// Creates carry the optimistic `temp_` row id (`localId`) so the drained
/// server record can replace the local row, and so edits/deletes of a not-yet-
/// uploaded row can coalesce with (or cancel) the queued create.
enum SyncOperation: Codable {
    case createFood(body: FoodCreate, localId: String)
    case updateFood(id: String, body: FoodCreate)
    /// `force` is only set once the user has confirmed a "used elsewhere" conflict
    /// (see `FoodRepository.forceDeleteFood`) — a queued delete must never force
    /// silently, or a still-referenced food dead-letters on the very 409 that was
    /// supposed to ask the user first.
    case deleteFood(id: String, force: Bool)
    case toggleFavorite(id: String, isFavorite: Bool)
    /// Attaches or, with a nil `imageUrl`, removes a food's image.
    case setFoodImage(id: String, imageUrl: String?)
    /// Changes the stars or the note of a food, and nothing else of it.
    case rateFood(id: String, patch: RatingPatch)
    /// Replaces the user's labels for a food. Labels live in their own table
    /// server-side and never ride on a food body, so this is its own operation.
    case setFoodLabels(id: String, labels: [String])
    /// Extends a food's labels with a labeller's suggestions rather than
    /// replacing them — `source: llm, mode: extend` server-side, so it never
    /// touches a label the user set by hand. Its own case (rather than
    /// reusing `setFoodLabels`) so a queued op decodes to the write it
    /// actually is: `FoodEditSheet`'s "Suggest labels" button and
    /// `FoodAutoLabeler`'s unattended sweep both go through this.
    case addGeneratedFoodLabels(id: String, labels: [String])
    case createEntry(body: EntryCreate, localId: String)
    case updateEntry(id: String, body: EntryUpdate)
    case deleteEntry(id: String)
    case createRecipe(body: RecipeCreate, localId: String)
    case updateRecipe(id: String, body: RecipeUpdate)
    /// Attaches or, with a nil `imageUrl`, removes a recipe's image. Its own
    /// operation for the same reason `setFoodImage` is: `RecipeUpdate` omits
    /// nil optionals, so a removal sent on a normal update body would be
    /// dropped and the old image would stay.
    case setRecipeImage(id: String, imageUrl: String?)
    /// See `rateFood`.
    case rateRecipe(id: String, patch: RatingPatch)
    /// Replaces the user's labels for a recipe — `setFoodLabels`' counterpart
    /// (`PUT /api/recipes/{id}/labels`; labels never ride on a recipe body).
    case setRecipeLabels(id: String, labels: [String])
    /// Extends a recipe's labels with a labeller's suggestions — `source: llm,
    /// mode: extend` server-side, like `addGeneratedFoodLabels`.
    case addGeneratedRecipeLabels(id: String, labels: [String])
    /// See `deleteFood`'s `force`.
    case deleteRecipe(id: String, force: Bool)
    case setGoals(body: Goals)
    case createWeight(body: WeightCreate, localId: String)
    case updateWeight(id: String, body: WeightUpdate)
    case deleteWeight(id: String)
    case createSleep(body: SleepCreate, localId: String)
    case updateSleep(id: String, body: SleepUpdate)
    case deleteSleep(id: String)
    case createSupplement(body: SupplementCreate, localId: String)
    case updateSupplement(id: String, body: SupplementUpdate)
    case deleteSupplement(id: String)
    case logSupplement(supplementId: String, date: String)
    case unlogSupplement(supplementId: String, date: String)
    case createReminder(body: ReminderCreate, localId: String)
    case updateReminder(id: String, body: ReminderUpdate)
    case deleteReminder(id: String)
    case setDayProperties(date: String, patch: DayPropertiesPatch)
    case deleteDayProperties(date: String)
    /// Uploads a finished fast. Keyed by the client UUID (see
    /// `FastingSession.upsertBody`), so no temp-id remap is involved.
    case upsertFast(id: String, body: FastingSessionUpsert)
    case deleteFast(id: String)
    /// The whole document of the training module under the id the client chose, `body` being
    /// its request body. Queued with `SyncManager.enqueueDocument`, so only the newest write
    /// of a document waits. Sent as stored, so a later build uploads it unchanged.
    case upsertTraining(kind: TrainingKind, id: String, body: Data)
    case deleteTraining(kind: TrainingKind, id: String)
    case updatePreferences(body: PreferencesUpdate)
    /// The client's UUID is the meal's id, so no temp-id remap is involved. The same
    /// goes for shopping items.
    case createPlannedMeal(body: PlannedMealUpsert)
    case updatePlannedMeal(id: String, body: PlannedMealUpdate)
    case deletePlannedMeal(id: String)
    case upsertShoppingItem(body: ShoppingItemUpsert)
    case updateShoppingItem(id: String, body: ShoppingItemUpdate)
    case deleteShoppingItem(id: String)
    case setShoppingPref(body: ShoppingPrefSet)
    /// Marks an `AiTask` `AiTaskProcessor` resolved as completed, once the
    /// entries it logged exist server-side. `localEntryIds` starts as the
    /// `temp_` ids `EntryRepository.createEntry` returned and is rewritten to
    /// the server ids as each entry's own `createEntry` op drains (see
    /// `remappingReferences`) — this op waits behind them via
    /// `SyncManager.unresolvedReference` the same way a `createEntry`
    /// referencing an unresolved `temp_` foodId does.
    ///
    /// `clientEditedAt` is the task's own server `updatedAt` as last seen
    /// before anything was logged (a fresh re-fetch in `AiTaskProcessor`, or
    /// the last known value in `AIMealReviewView`'s review-first flow) — the
    /// last-write-wins guard for this completion, so a task edited elsewhere
    /// while this device was processing/reviewing it loses the race instead
    /// of being silently completed over. See `SyncManager.execute` for what
    /// happens when that guard actually fires.
    case completeAiTask(
        taskId: String, localEntryIds: [String], resultSummary: String, processedBy: String,
        clientEditedAt: String?
    )

    /// Stable discriminator stored on the queue row (debugging/inspection).
    var typeName: String {
        switch self {
        case .createFood: "create_food"
        case .updateFood: "update_food"
        case .deleteFood: "delete_food"
        case .toggleFavorite: "toggle_favorite"
        case .setFoodImage: "set_food_image"
        case .rateFood: "rate_food"
        case .setFoodLabels: "set_food_labels"
        case .addGeneratedFoodLabels: "add_generated_food_labels"
        case .createEntry: "create_entry"
        case .updateEntry: "update_entry"
        case .deleteEntry: "delete_entry"
        case .createRecipe: "create_recipe"
        case .updateRecipe: "update_recipe"
        case .setRecipeImage: "set_recipe_image"
        case .rateRecipe: "rate_recipe"
        case .setRecipeLabels: "set_recipe_labels"
        case .addGeneratedRecipeLabels: "add_generated_recipe_labels"
        case .deleteRecipe: "delete_recipe"
        case .setGoals: "set_goals"
        case .createWeight: "create_weight"
        case .updateWeight: "update_weight"
        case .deleteWeight: "delete_weight"
        case .createSleep: "create_sleep"
        case .updateSleep: "update_sleep"
        case .deleteSleep: "delete_sleep"
        case .createSupplement: "create_supplement"
        case .updateSupplement: "update_supplement"
        case .deleteSupplement: "delete_supplement"
        case .logSupplement: "log_supplement"
        case .unlogSupplement: "unlog_supplement"
        case .createReminder: "create_reminder"
        case .updateReminder: "update_reminder"
        case .deleteReminder: "delete_reminder"
        case .setDayProperties: "set_day_properties"
        case .deleteDayProperties: "delete_day_properties"
        case .upsertFast: "upsert_fast"
        case .deleteFast: "delete_fast"
        case .upsertTraining: "upsert_training"
        case .deleteTraining: "delete_training"
        case .updatePreferences: "update_preferences"
        case .createPlannedMeal: "create_planned_meal"
        case .updatePlannedMeal: "update_planned_meal"
        case .deletePlannedMeal: "delete_planned_meal"
        case .upsertShoppingItem: "upsert_shopping_item"
        case .updateShoppingItem: "update_shopping_item"
        case .deleteShoppingItem: "delete_shopping_item"
        case .setShoppingPref: "set_shopping_pref"
        case .completeAiTask: "complete_ai_task"
        }
    }

    var affectedTable: String? {
        switch self {
        case .createFood, .updateFood, .deleteFood, .toggleFavorite, .setFoodImage, .setFoodLabels,
             .addGeneratedFoodLabels, .rateFood: "foods"
        case .createEntry, .updateEntry, .deleteEntry: "entries"
        case .createRecipe, .updateRecipe, .setRecipeImage, .setRecipeLabels, .addGeneratedRecipeLabels,
             .deleteRecipe, .rateRecipe: "recipes"
        case .setGoals: "goals"
        case .createWeight, .updateWeight, .deleteWeight: "weight"
        case .createSleep, .updateSleep, .deleteSleep: "sleep"
        case .createSupplement, .updateSupplement, .deleteSupplement,
             .logSupplement, .unlogSupplement: "supplements"
        case .createReminder, .updateReminder, .deleteReminder: "reminders"
        case .setDayProperties, .deleteDayProperties: "day_properties"
        case .upsertFast, .deleteFast: "fasts"
        case let .upsertTraining(kind, _, _), let .deleteTraining(kind, _): kind.queueTable
        case .updatePreferences: "preferences"
        case .createPlannedMeal, .updatePlannedMeal, .deletePlannedMeal: "meal_plan"
        case .upsertShoppingItem, .updateShoppingItem, .deleteShoppingItem: "shopping_items"
        case .setShoppingPref: "shopping_prefs"
        case .completeAiTask: "ai_tasks"
        }
    }

    var affectedId: String? {
        switch self {
        case let .createFood(_, localId), let .createEntry(_, localId),
             let .createRecipe(_, localId), let .createWeight(_, localId),
             let .createSleep(_, localId), let .createSupplement(_, localId),
             let .createReminder(_, localId):
            localId
        case let .updateFood(id, _), let .deleteFood(id, _), let .toggleFavorite(id, _),
             let .setFoodImage(id, _), let .setFoodLabels(id, _), let .addGeneratedFoodLabels(id, _),
             let .rateFood(id, _), let .rateRecipe(id, _),
             let .updateEntry(id, _), let .deleteEntry(id),
             let .updateRecipe(id, _), let .setRecipeImage(id, _), let .deleteRecipe(id, _),
             let .setRecipeLabels(id, _), let .addGeneratedRecipeLabels(id, _),
             let .updateWeight(id, _), let .deleteWeight(id),
             let .updateSleep(id, _), let .deleteSleep(id),
             let .updateSupplement(id, _), let .deleteSupplement(id),
             let .updateReminder(id, _), let .deleteReminder(id),
             let .upsertFast(id, _), let .deleteFast(id),
             let .updatePlannedMeal(id, _), let .deletePlannedMeal(id),
             let .updateShoppingItem(id, _), let .deleteShoppingItem(id),
             let .upsertTraining(_, id, _), let .deleteTraining(_, id):
            id
        case let .createPlannedMeal(body):
            body.id
        case let .upsertShoppingItem(body):
            body.id
        case let .setShoppingPref(body):
            body.key
        case let .completeAiTask(taskId, _, _, _, _):
            taskId
        case let .logSupplement(supplementId, _), let .unlogSupplement(supplementId, _):
            supplementId
        case let .setDayProperties(date, _), let .deleteDayProperties(date):
            date
        case .setGoals, .updatePreferences:
            nil
        }
    }

    /// Returns a copy with every reference to `oldId` rewritten to `newId`,
    /// or nil when the operation does not reference it. Used by the sync
    /// manager after a queued create drains: later queued operations may
    /// reference the resolved `temp_` id (an entry logging a temp food, a
    /// recipe ingredient, a queued supplement log, or an update/delete keyed
    /// by the temp id) and must upload with the server id instead.
    func remappingReferences(from oldId: String, to newId: String) -> SyncOperation? {
        guard oldId != newId else { return nil }
        switch self {
        case let .updateFood(id, body) where id == oldId:
            return .updateFood(id: newId, body: body)

        case let .deleteFood(id, force) where id == oldId:
            return .deleteFood(id: newId, force: force)

        case let .toggleFavorite(id, isFavorite) where id == oldId:
            return .toggleFavorite(id: newId, isFavorite: isFavorite)

        case let .setFoodImage(id, imageUrl) where id == oldId:
            return .setFoodImage(id: newId, imageUrl: imageUrl)

        case let .rateFood(id, patch) where id == oldId:
            return .rateFood(id: newId, patch: patch)

        case let .setFoodLabels(id, labels) where id == oldId:
            return .setFoodLabels(id: newId, labels: labels)

        case let .addGeneratedFoodLabels(id, labels) where id == oldId:
            return .addGeneratedFoodLabels(id: newId, labels: labels)

        case let .createEntry(body, localId) where body.foodId == oldId || body.recipeId == oldId:
            var patched = body
            if patched.foodId == oldId { patched.foodId = newId }
            if patched.recipeId == oldId { patched.recipeId = newId }
            return .createEntry(body: patched, localId: localId)

        case let .updateEntry(id, body) where id == oldId:
            return .updateEntry(id: newId, body: body)

        case let .deleteEntry(id) where id == oldId:
            return .deleteEntry(id: newId)

        case let .createRecipe(body, localId):
            guard let ingredients = Self.remapRecipeIngredients(body.ingredients, from: oldId, to: newId) else {
                return nil
            }
            let patched = RecipeCreate(
                name: body.name,
                totalServings: body.totalServings,
                ingredients: ingredients,
                isFavorite: body.isFavorite,
                imageUrl: body.imageUrl,
                cookedWeight: body.cookedWeight,
                steps: body.steps,
                rating: body.rating,
                ratingNote: body.ratingNote
            )
            return .createRecipe(body: patched, localId: localId)

        case let .updateRecipe(id, body):
            let ingredients = body.ingredients.flatMap {
                Self.remapRecipeIngredients($0, from: oldId, to: newId)
            }
            guard id == oldId || ingredients != nil else { return nil }
            var patched = body
            if let ingredients { patched.ingredients = ingredients }
            return .updateRecipe(id: id == oldId ? newId : id, body: patched)

        case let .setRecipeImage(id, imageUrl) where id == oldId:
            return .setRecipeImage(id: newId, imageUrl: imageUrl)

        case let .rateRecipe(id, patch) where id == oldId:
            return .rateRecipe(id: newId, patch: patch)

        case let .setRecipeLabels(id, labels) where id == oldId:
            return .setRecipeLabels(id: newId, labels: labels)

        case let .addGeneratedRecipeLabels(id, labels) where id == oldId:
            return .addGeneratedRecipeLabels(id: newId, labels: labels)

        case let .deleteRecipe(id, force) where id == oldId:
            return .deleteRecipe(id: newId, force: force)

        case let .updateWeight(id, body) where id == oldId:
            return .updateWeight(id: newId, body: body)

        case let .deleteWeight(id) where id == oldId:
            return .deleteWeight(id: newId)

        case let .updateSleep(id, body) where id == oldId:
            return .updateSleep(id: newId, body: body)

        case let .deleteSleep(id) where id == oldId:
            return .deleteSleep(id: newId)

        case let .createSupplement(body, localId):
            guard let ingredients = Self.remapSupplementIngredients(body.ingredients, from: oldId, to: newId)
            else { return nil }
            let patched = SupplementCreate(
                name: body.name,
                scheduleType: body.scheduleType,
                scheduleDays: body.scheduleDays,
                scheduleStartDate: body.scheduleStartDate,
                scheduleRule: body.scheduleRule,
                isActive: body.isActive,
                sortOrder: body.sortOrder,
                timeOfDay: body.timeOfDay,
                reminderTimes: body.reminderTimes,
                ingredients: ingredients
            )
            return .createSupplement(body: patched, localId: localId)

        case let .updateSupplement(id, body):
            let ingredients = body.ingredients.flatMap {
                Self.remapSupplementIngredients($0, from: oldId, to: newId)
            }
            guard id == oldId || ingredients != nil else { return nil }
            var patched = body
            if let ingredients { patched.ingredients = ingredients }
            return .updateSupplement(id: id == oldId ? newId : id, body: patched)

        case let .deleteSupplement(id) where id == oldId:
            return .deleteSupplement(id: newId)

        case let .logSupplement(supplementId, date) where supplementId == oldId:
            return .logSupplement(supplementId: newId, date: date)

        case let .unlogSupplement(supplementId, date) where supplementId == oldId:
            return .unlogSupplement(supplementId: newId, date: date)

        case let .updateReminder(id, body) where id == oldId:
            return .updateReminder(id: newId, body: body)

        case let .deleteReminder(id) where id == oldId:
            return .deleteReminder(id: newId)

        case let .createPlannedMeal(body) where body.foodId == oldId || body.recipeId == oldId:
            var patched = body
            if patched.foodId == oldId { patched.foodId = newId }
            if patched.recipeId == oldId { patched.recipeId = newId }
            return .createPlannedMeal(body: patched)

        case let .updatePlannedMeal(id, body):
            var patched = body
            if body.foodId == .some(.some(oldId)) { patched.foodId = .some(newId) }
            if body.recipeId == .some(.some(oldId)) { patched.recipeId = .some(newId) }
            guard body.foodId == .some(.some(oldId)) || body.recipeId == .some(.some(oldId)) else { return nil }
            return .updatePlannedMeal(id: id, body: patched)

        case let .completeAiTask(taskId, localEntryIds, resultSummary, processedBy, clientEditedAt)
            where localEntryIds.contains(oldId):
            let rewritten = localEntryIds.map { $0 == oldId ? newId : $0 }
            return .completeAiTask(
                taskId: taskId, localEntryIds: rewritten, resultSummary: resultSummary, processedBy: processedBy,
                clientEditedAt: clientEditedAt
            )

        default:
            return nil
        }
    }

    /// Rewritten ingredient list, or nil when nothing referenced the old id.
    private static func remapRecipeIngredients(
        _ ingredients: [RecipeIngredientInput],
        from oldId: String,
        to newId: String
    ) -> [RecipeIngredientInput]? {
        guard ingredients.contains(where: { $0.foodId == oldId }) else { return nil }
        return ingredients.map { input in
            guard input.foodId == oldId else { return input }
            return RecipeIngredientInput(foodId: newId, quantity: input.quantity, servingUnit: input.servingUnit)
        }
    }

    private static func remapSupplementIngredients(
        _ ingredients: [SupplementIngredientInput],
        from oldId: String,
        to newId: String
    ) -> [SupplementIngredientInput]? {
        guard ingredients.contains(where: { $0.foodId == oldId }) else { return nil }
        return ingredients.map { input in
            guard input.foodId == oldId else { return input }
            var patched = input
            patched.foodId = newId
            return patched
        }
    }

    /// Human-readable summary used in sync error messages (Android parity).
    var summary: String {
        switch self {
        case .createFood: "create food"
        case let .updateFood(id, _): "update food \(id)"
        case let .deleteFood(id, _): "delete food \(id)"
        case let .toggleFavorite(id, _): "toggle favorite \(id)"
        case let .setFoodImage(id, _): "set food image \(id)"
        case let .rateFood(id, _): "rate food \(id)"
        case let .setFoodLabels(id, _): "set food labels \(id)"
        case let .addGeneratedFoodLabels(id, _): "add generated food labels \(id)"
        case .createEntry: "create entry"
        case let .updateEntry(id, _): "update entry \(id)"
        case let .deleteEntry(id): "delete entry \(id)"
        case .createRecipe: "create recipe"
        case let .updateRecipe(id, _): "update recipe \(id)"
        case let .setRecipeImage(id, _): "set recipe image \(id)"
        case let .rateRecipe(id, _): "rate recipe \(id)"
        case let .setRecipeLabels(id, _): "set recipe labels \(id)"
        case let .addGeneratedRecipeLabels(id, _): "add generated recipe labels \(id)"
        case let .deleteRecipe(id, _): "delete recipe \(id)"
        case .setGoals: "set goals"
        case .createWeight: "create weight entry"
        case let .updateWeight(id, _): "update weight entry \(id)"
        case let .deleteWeight(id): "delete weight entry \(id)"
        case .createSleep: "create sleep entry"
        case let .updateSleep(id, _): "update sleep entry \(id)"
        case let .deleteSleep(id): "delete sleep entry \(id)"
        case .createSupplement: "create supplement"
        case let .updateSupplement(id, _): "update supplement \(id)"
        case let .deleteSupplement(id): "delete supplement \(id)"
        case let .logSupplement(id, _): "log supplement \(id)"
        case let .unlogSupplement(id, _): "unlog supplement \(id)"
        case .createReminder: "create reminder"
        case let .updateReminder(id, _): "update reminder \(id)"
        case let .deleteReminder(id): "delete reminder \(id)"
        case let .setDayProperties(date, _): "set day properties \(date)"
        case let .deleteDayProperties(date): "delete day properties \(date)"
        case let .upsertFast(id, _): "upsert fast \(id)"
        case let .deleteFast(id): "delete fast \(id)"
        case let .upsertTraining(kind, id, _): "save training \(kind.rawValue) \(id)"
        case let .deleteTraining(kind, id): "delete training \(kind.rawValue) \(id)"
        case .updatePreferences: "update preferences"
        case .createPlannedMeal: "plan meal"
        case let .updatePlannedMeal(id, _): "update planned meal \(id)"
        case let .deletePlannedMeal(id): "delete planned meal \(id)"
        case let .upsertShoppingItem(body): "add shopping item \(body.id)"
        case let .updateShoppingItem(id, _): "update shopping item \(id)"
        case let .deleteShoppingItem(id): "delete shopping item \(id)"
        case .setShoppingPref: "set shopping preference"
        case let .completeAiTask(taskId, _, _, _, _): "complete ai task \(taskId)"
        }
    }
}
