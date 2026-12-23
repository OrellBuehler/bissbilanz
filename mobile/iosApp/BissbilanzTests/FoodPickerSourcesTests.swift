@testable import Bissbilanz
import Foundation
import Testing

/// The food picker of a recipe's ingredients, a merge target and a food package's mapping, as
/// Android's `FoodPickerSheet` has it: which sources a search asks, and the rows it lists of what
/// they answer.
@Suite("Food picker sources")
@MainActor
struct FoodPickerSourcesTests {
    private static func food(_ id: String, _ name: String, unit: String = "g") throws -> Food {
        var dict: [String: Any] = ["id": id, "userId": "u1", "servingSize": 100, "servingUnit": unit]
        dict["name"] = name
        dict["calories"] = 100
        dict["protein"] = 10
        dict["carbs"] = 20
        dict["fat"] = 5
        dict["fiber"] = 3
        dict["isFavorite"] = false
        return try JSONPatch.decode(Food.self, from: dict)
    }

    private static func hit(_ barcode: String, _ name: String) -> BissbilanzAPI.OpenFoodFactsSearchHit {
        BissbilanzAPI.OpenFoodFactsSearchHit(
            barcode: barcode, name: name, brand: nil, imageUrl: nil,
            calories: 100, protein: 10, carbs: 20, fat: 5
        )
    }

    private static func offAsked(
        allowed: Bool = true,
        query: String = "apple",
        online: Bool = true,
        own: Int = 0
    ) -> Bool {
        FoodPickerSources.asksOpenFoodFacts(allowsExternal: allowed, query: query, isOnline: online, ownMatches: own)
    }

    private static func swissAsked(
        allowed: Bool = true,
        query: String = "apple",
        local: Bool = false,
        online: Bool = true,
        own: Int = 0
    ) -> Bool {
        FoodPickerSources.asksSwiss(
            allowsExternal: allowed,
            query: query,
            isLocalMode: local,
            isOnline: online,
            ownMatches: own
        )
    }

    // MARK: - Which sources are asked

    @Test("Both are asked only below five own matches, as Android's picker asks them")
    func sparseThreshold() {
        #expect(FoodPickerSources.sparseThreshold == 5)
        for own in 0 ... 4 {
            #expect(Self.offAsked(own: own))
            #expect(Self.swissAsked(own: own))
        }
        #expect(!Self.offAsked(own: 5))
        #expect(!Self.swissAsked(own: 5))
        #expect(!Self.offAsked(own: 40))
        #expect(!Self.swissAsked(own: 40))
    }

    @Test("A picker that takes own foods only asks neither, however few the own foods are")
    func ownFoodsOnly() {
        #expect(!Self.offAsked(allowed: false))
        #expect(!Self.swissAsked(allowed: false))
        #expect(!Self.offAsked(allowed: false, own: 3))
        #expect(!Self.swissAsked(allowed: false, own: 3))
    }

    @Test("The Swiss group needs the server: not in Local mode, not offline, not for a query it won't search")
    func swissNeedsTheServer() {
        #expect(!Self.swissAsked(local: true))
        #expect(!Self.swissAsked(online: false))
        #expect(!Self.swissAsked(query: "a!"))
        #expect(!Self.swissAsked(query: " "))
        #expect(Self.swissAsked(query: "ei"))
        #expect(Self.swissAsked(query: "1 2"))
    }

    @Test("Open Food Facts needs no sign-in, but a connection and three characters")
    func openFoodFactsNeedsAQueryWorthSending() {
        #expect(Self.offAsked())
        #expect(Self.offAsked(own: 4))
        #expect(!Self.offAsked(online: false))
        #expect(!Self.offAsked(query: "ei"))
        #expect(!Self.offAsked(query: " ei "))
        #expect(Self.offAsked(query: "eis"))
    }

    // MARK: - Own rows

    @Test("The own foods are listed once, without the excluded ones")
    func pickableOwnFoods() throws {
        let foods = try [
            Self.food("a", "Apple"),
            Self.food("B", "Banana"),
            Self.food("b", "Banana"),
            Self.food("c", "Milk", unit: "ml"),
            Self.food("d", "Oats"),
        ]

        #expect(FoodPickerSources.pickable(foods, excluding: [], dimension: nil).map(\.id) == ["a", "B", "c", "d"])
        #expect(FoodPickerSources.pickable(foods, excluding: ["d", "a"], dimension: nil).map(\.id) == ["B", "c"])
        #expect(FoodPickerSources.pickable([], excluding: ["a"], dimension: nil).isEmpty)
    }

    @Test("A mass food is swapped for a mass food and a volume food for a volume food")
    func pickableByDimension() throws {
        let foods = try [
            Self.food("a", "Apple"),
            Self.food("c", "Milk", unit: "ml"),
            Self.food("d", "Oats", unit: "kg"),
        ]

        #expect(FoodPickerSources.pickable(foods, excluding: [], dimension: .mass).map(\.id) == ["a", "d"])
        #expect(FoodPickerSources.pickable(foods, excluding: [], dimension: .volume).map(\.id) == ["c"])
        #expect(FoodPickerSources.pickable(foods, excluding: ["a"], dimension: .mass).map(\.id) == ["d"])
    }

    // MARK: - External rows

    @Test("A Swiss food listed twice has one row, and none named like an own food")
    func swissRows() throws {
        let products = try SwissFoodTests.products(SwissFoodTests.searchJSON([
            SwissFoodTests.productJSON(id: "343", name: "Apple, raw"),
            SwissFoodTests.productJSON(id: "343", name: "Apple, raw"),
            SwissFoodTests.productJSON(id: "512", name: "Apple juice"),
        ]))
        let own = try Self.food("a", "APPLE, RAW")

        #expect(FoodPickerSources.swiss(products, own: []).map(\.id) == ["343", "512"])
        #expect(FoodPickerSources.swiss(products, own: [own]).map(\.id) == ["512"])
        #expect(FoodPickerSources.swiss([], own: [own]).isEmpty)
    }

    @Test("An Open Food Facts product listed twice has one row, in the server's order")
    func openFoodFactsRows() {
        let hits = [Self.hit("1", "Oat drink"), Self.hit("2", "Oat bar"), Self.hit("1", "Oat drink")]

        #expect(FoodPickerSources.openFoodFacts(hits).map(\.barcode) == ["1", "2"])
        #expect(FoodPickerSources.openFoodFacts([]).isEmpty)
    }

    // MARK: - Adopting

    @Test("A refused adoption says it failed; a copy whose delete is still waiting says so")
    func adoptionMessages() {
        let refusals: [Error] = [
            SwissFoodFailure.notFound,
            SwissFoodFailure.rateLimited(retryAfter: 30),
            SwissFoodFailure.unavailable,
            URLError(.notConnectedToInternet),
        ]

        #expect(SwissFoodFailure.adoptionMessage(for: SwissFoodFailure.deletePending) == L10n.swissFoodsDeletePending)
        for refusal in refusals {
            #expect(SwissFoodFailure.adoptionMessage(for: refusal) == L10n.swissFoodsAddFailed)
        }
    }
}
