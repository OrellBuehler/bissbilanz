@testable import Bissbilanz
import Foundation
import Testing

/// A sheet opened on a just-created food or recipe still holds its temp id, which the
/// server's selection validation rejects (BISSBILANZ-4P). The server backend sends the
/// server ids instead, and never sends a temp id at all.
@Suite("Server food package backend")
@MainActor
struct ServerFoodPackageBackendTests {
    private let summaryJSON = """
    {"foods": 2, "recipes": 1, "ingredientFoods": 0, "images": 0,
     "estimatedBytes": 2048, "maxBytes": 5000000, "overLimit": false}
    """

    private func backend(_ harness: RepositoryHarness) -> ServerFoodPackageBackend {
        ServerFoodPackageBackend(
            api: harness.api,
            foodRepository: harness.foodRepository,
            recipeRepository: harness.recipeRepository,
            syncManager: harness.syncManager
        )
    }

    @Test("Foods and recipes whose create has uploaded are sent under their server ids")
    func sendsServerIdsForUploadedCreates() async throws {
        let harness = try RepositoryHarness()
        harness.stub("POST", "/api/foods/package/summary", json: summaryJSON)
        let tempFoodId = LocalStore.makeTempId()
        let tempRecipeId = LocalStore.makeTempId()
        TempIdMap.record(from: tempFoodId, to: "f-server")
        TempIdMap.record(from: tempRecipeId, to: "r-server")

        let summary = try await backend(harness).summarize(
            FoodPackageSelection(foodIds: [tempFoodId, "f-existing"], recipeIds: [tempRecipeId], includeRecipes: "none")
        )

        #expect(summary.recipes == 1)
        let body = try #require(harness.recordedBodies("POST", "/api/foods/package/summary").first)
        let sent = try #require(try JSONSerialization.jsonObject(with: body) as? [String: Any])
        #expect(sent["foodIds"] as? [String] == ["f-server", "f-existing"])
        #expect(sent["recipeIds"] as? [String] == ["r-server"])
    }

    @Test("A recipe not on the server yet is never sent and the sheet says why")
    func neverSendsATempId() async throws {
        let harness = try RepositoryHarness()
        harness.stub("POST", "/api/foods/package/summary", json: summaryJSON)
        let selection = FoodPackageSelection(recipeIds: [LocalStore.makeTempId()], includeRecipes: "none")

        await #expect(throws: FoodPackageError.notUploaded) {
            try await backend(harness).summarize(selection)
        }
        await #expect(throws: FoodPackageError.notUploaded) {
            try await backend(harness).export(selection)
        }

        #expect(harness.recordedRequests.isEmpty)
        #expect(FoodPackageErrorText.message(for: FoodPackageError.notUploaded) == L10n.foodPackageNotUploaded)
    }
}
