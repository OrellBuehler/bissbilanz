import Foundation

extension BissbilanzAPI {
    // MARK: - Meal plan

    func getMealPlan(from: String, to: String) async throws -> [PlannedMeal] {
        let response: MealPlanResponse = try await get("/api/meal-plan", params: ["from": from, "to": to])
        return response.meals
    }

    func upsertPlannedMeal(
        _ meal: PlannedMealUpsert,
        idempotencyKey: String? = nil,
        clientEditedAt: String? = nil
    ) async throws -> PlannedMeal {
        let response: PlannedMealResponse = try await post(
            "/api/meal-plan", body: meal,
            idempotencyKey: idempotencyKey, clientEditedAt: clientEditedAt
        )
        return response.meal
    }

    func updatePlannedMeal(
        id: String,
        _ update: PlannedMealUpdate,
        idempotencyKey: String? = nil,
        clientEditedAt: String? = nil
    ) async throws -> PlannedMeal {
        let response: PlannedMealResponse = try await patch(
            "/api/meal-plan/\(id)", body: update,
            idempotencyKey: idempotencyKey, clientEditedAt: clientEditedAt
        )
        return response.meal
    }

    func deletePlannedMeal(
        id: String,
        idempotencyKey: String? = nil,
        clientEditedAt: String? = nil
    ) async throws {
        try await deleteRequest(
            "/api/meal-plan/\(id)",
            idempotencyKey: idempotencyKey, clientEditedAt: clientEditedAt
        )
    }

    // MARK: - Shopping list

    func getShoppingList() async throws -> ShoppingListResponse {
        try await get("/api/shopping")
    }

    func upsertShoppingItem(
        _ item: ShoppingItemUpsert,
        idempotencyKey: String? = nil,
        clientEditedAt: String? = nil
    ) async throws -> ShoppingItem {
        let response: ShoppingItemResponse = try await post(
            "/api/shopping/items", body: item,
            idempotencyKey: idempotencyKey, clientEditedAt: clientEditedAt
        )
        return response.item
    }

    func updateShoppingItem(
        id: String,
        _ update: ShoppingItemUpdate,
        idempotencyKey: String? = nil,
        clientEditedAt: String? = nil
    ) async throws -> ShoppingItem {
        let response: ShoppingItemResponse = try await patch(
            "/api/shopping/items/\(id)", body: update,
            idempotencyKey: idempotencyKey, clientEditedAt: clientEditedAt
        )
        return response.item
    }

    func deleteShoppingItem(
        id: String,
        idempotencyKey: String? = nil,
        clientEditedAt: String? = nil
    ) async throws {
        try await deleteRequest(
            "/api/shopping/items/\(id)",
            idempotencyKey: idempotencyKey, clientEditedAt: clientEditedAt
        )
    }

    func setShoppingPref(
        _ pref: ShoppingPrefSet,
        idempotencyKey: String? = nil,
        clientEditedAt: String? = nil
    ) async throws -> ShoppingPref {
        let response: ShoppingPrefResponse = try await put(
            "/api/shopping/prefs", body: pref,
            idempotencyKey: idempotencyKey, clientEditedAt: clientEditedAt
        )
        return response.pref
    }
}
