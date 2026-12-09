@testable import Bissbilanz
import Foundation
import SwiftData
import Testing

/// The Swiss Food Composition Database in the food search: what the app reads
/// of `/api/swiss-foods`, how the group is ordered and deduplicated, which
/// answers it drops, how it degrades and how a result becomes an own food.
@Suite("Swiss food database")
@MainActor
struct SwissFoodTests {
    static let source = "Swiss Food Composition Database, FSVO"

    static func productJSON(id: String, name: String, extra: String = "") -> String {
        """
        {"id": "\(id)", "language": "en", "name": "\(name)", "brand": null, "category": "Fruit",
         "generic": true, "sourceName": "\(source)",
         "sourceUrl": "https://naehrwertdaten.ch/en/search/#/food/\(id)",
         "servingSize": 100, "servingUnit": "g", "calories": 52, "protein": 0.3, "carbs": 11.4,
         "fat": 0.2, "fiber": 2.4\(extra)}
        """
    }

    static func searchJSON(_ products: [String], unavailable: Bool = false) -> String {
        #"{"results": [\#(products.joined(separator: ","))], "unavailable": \#(unavailable)}"#
    }

    static let appleJSON = searchJSON([
        productJSON(id: "343", name: "Apple, raw", extra: #", "vitaminC": 4.6, "sodium": null, "sugar": 10.3"#),
        productJSON(id: "512", name: "Apple juice"),
    ])

    static func products(_ json: String = SwissFoodTests.appleJSON) throws -> [SwissFoodProduct] {
        try JSONDecoder().decode(SwissFoodSearchResponse.self, from: Data(json.utf8)).results
    }

    static func savedJSON(id: String, name: String, isFavorite: Bool = false) -> String {
        """
        {"food": {"id": "\(id)", "userId": "u1", "name": "\(name)", "brand": "\(source)",
         "servingSize": 100, "servingUnit": "g", "calories": 52, "protein": 0.3, "carbs": 11.4,
         "fat": 0.2, "fiber": 2.4, "vitaminC": 4.6, "isFavorite": \(isFavorite)}}
        """
    }

    // MARK: - Decoding

    @Test("A result becomes the food of its serving, the source as its brand, nothing stored")
    func decodesProduct() throws {
        let product = try #require(try Self.products().first)

        #expect(product.id == "343")
        #expect(product.language == "en")
        #expect(product.sourceName == Self.source)
        #expect(product.food.id == "swiss:343")
        #expect(product.food.name == "Apple, raw")
        #expect(product.food.brand == Self.source)
        #expect(product.food.servingSize == 100)
        #expect(product.food.servingUnit == .g)
        #expect(product.food.calories == 52)
        #expect(product.food.fiber == 2.4)
        #expect(product.food.vitaminC == 4.6)
        #expect(product.food.sugar == 10.3)
        #expect(product.food.sodium == nil)
        #expect(!product.food.isFavorite)
    }

    @Test("A missing serving is 100 g and an unknown unit grams")
    func servingDefaults() throws {
        let json = Self.searchJSON([
            #"""
            {"id": "9", "language": "de", "name": "Apfel", "sourceName": "Schweizer Nährwertdatenbank, BLV",
             "sourceUrl": "https://naehrwertdaten.ch", "servingUnit": "portion",
             "calories": 52, "protein": 0.3, "carbs": 11.4, "fat": 0.2, "fiber": 2.4}
            """#,
        ])
        let product = try #require(try Self.products(json).first)

        #expect(product.food.servingSize == 100)
        #expect(product.food.servingUnit == .g)
        #expect(SwissFoodSource.source(of: product.food) == "Schweizer Nährwertdatenbank, BLV")
    }

    @Test("An empty answer is a quiet note only when the database could not answer")
    func outcomeOfResponse() throws {
        let unavailable = try JSONDecoder().decode(
            SwissFoodSearchResponse.self, from: Data(Self.searchJSON([], unavailable: true).utf8)
        )
        let empty = try JSONDecoder().decode(SwissFoodSearchResponse.self, from: Data(Self.searchJSON([]).utf8))
        let partial = try JSONDecoder().decode(
            SwissFoodSearchResponse.self,
            from: Data(Self.searchJSON([Self.productJSON(id: "1", name: "Pear")], unavailable: true).utf8)
        )

        #expect(SwissFoodSearchOutcome(unavailable) == .unavailable)
        #expect(SwissFoodSearchOutcome(empty) == .found([]))
        #expect(SwissFoodSearchOutcome(partial).products.map(\.id) == ["1"])
        #expect(SwissFoodSearchOutcome.unavailable.products.isEmpty)
    }

    @Test("Refusals the server explains are expected, any other status is not")
    func failureOfStatus() {
        #expect(SwissFoodFailure(status: 404) == .notFound)
        #expect(SwissFoodFailure(status: 429, retryAfter: "30") == .rateLimited(retryAfter: 30))
        #expect(SwissFoodFailure(status: 429) == .rateLimited(retryAfter: 60))
        #expect(SwissFoodFailure(status: 503) == .unavailable)
        #expect(SwissFoodFailure(status: 500) == .failed(status: 500))
        #expect(SwissFoodFailure.rateLimited(retryAfter: 30).isExpected)
        #expect(SwissFoodFailure.deletePending.isExpected)
        #expect(!SwissFoodFailure.failed(status: 500).isExpected)
    }

    @Test("Only a failure nothing explains and nothing reported yet is worth a warning")
    func failureReporting() {
        #expect(!SwissFoodFailure.needsReport(SwissFoodFailure.unavailable))
        #expect(!SwissFoodFailure.needsReport(SwissFoodFailure.failed(status: 500)))
        #expect(!SwissFoodFailure.needsReport(SwissFoodFailure.deletePending))
        #expect(!SwissFoodFailure.needsReport(
            APIError.decodingError(CocoaError(.coderReadCorrupt), statusCode: 200, body: nil)
        ))
        #expect(!SwissFoodFailure.needsReport(URLError(.notConnectedToInternet)))
        #expect(!SwissFoodFailure.needsReport(URLError(.timedOut)))
        #expect(!SwissFoodFailure.needsReport(APIError.unauthorized))
        #expect(!SwissFoodFailure.needsReport(CancellationError()))
        #expect(SwissFoodFailure.needsReport(URLError(.secureConnectionFailed)))
        #expect(SwissFoodFailure.needsReport(APIError.badRequest("Invalid URL")))
        #expect(SwissFoodFailure.needsReport(APIError.updateRequired(minVersion: "3.0.0")))
    }

    // MARK: - When to ask

    @Test("Asked online and signed in, on All, for a real query; the Foods tab below five own matches")
    func searchRule() {
        func asks(
            query: String = "apple",
            local: Bool = false,
            online: Bool = true,
            logMode: Bool = true,
            onAll: Bool = true,
            own: Int = 0
        ) -> Bool {
            SwissFoodSource.shouldSearch(
                query: query,
                isLocalMode: local,
                isOnline: online,
                isLogMode: logMode,
                showsGroup: onAll,
                ownMatches: own
            )
        }

        #expect(asks())
        #expect(asks(own: 40))
        #expect(!asks(local: true))
        #expect(!asks(online: false))
        #expect(!asks(onAll: false))
        #expect(!asks(query: "a!"))
        #expect(asks(logMode: false, own: 4))
        #expect(!asks(logMode: false, own: 5))
        #expect(!asks(logMode: false, onAll: false))
    }

    @Test("An amount picked on the database's food is logged in servings of the user's copy")
    func servingsOfCopy() throws {
        let product = try #require(try Self.products().first).food
        let kept = try JSONPatch.merged(Food.self, base: product, patch: ["id": "f9"])
        let larger = try JSONPatch.merged(Food.self, base: product, patch: ["servingSize": 150])
        let otherUnit = try JSONPatch.merged(Food.self, base: product, patch: ["servingSize": 1, "servingUnit": "ml"])

        #expect(SwissFoodSource.servings(1.5, of: product, as: kept) == 1.5)
        #expect(abs(SwissFoodSource.servings(1.5, of: product, as: larger) - 1) < 1e-9)
        #expect(SwissFoodSource.servings(2, of: product, as: otherUnit) == 2)
    }

    // MARK: - Source

    @Test("The attribution links the product's https address, else naehrwertdaten.ch")
    func attributionURL() {
        #expect(SwissFoodSource.url("https://naehrwertdaten.ch/de/") == URL(string: "https://naehrwertdaten.ch/de/"))
        #expect(SwissFoodSource.url("http://naehrwertdaten.ch") == SwissFoodSource.defaultURL)
        #expect(SwissFoodSource.url("sample-sourceUrl") == SwissFoodSource.defaultURL)
        #expect(SwissFoodSource.url(nil) == SwissFoodSource.defaultURL)
    }

    @Test("German when the app is, else English; two letters or digits make a query")
    func languageAndQuery() {
        #expect(SwissFoodSource.language(.de) == "de")
        #expect(SwissFoodSource.language(.en) == "en")
        #expect(SwissFoodSource.isSearchable("ei"))
        #expect(SwissFoodSource.isSearchable("äö"))
        #expect(SwissFoodSource.isSearchable("1 2"))
        #expect(!SwissFoodSource.isSearchable("a"))
        #expect(!SwissFoodSource.isSearchable("a!"))
        #expect(!SwissFoodSource.isSearchable("  "))
    }

    @Test("A food keeps its source in its brand; its values are per 100 g while its serving is")
    func sourceOfFood() throws {
        let harness = try RepositoryHarness()
        var food = try harness.food(id: "f1", name: "Apple, raw")
        #expect(SwissFoodSource.source(of: food) == nil)
        food = try JSONPatch.merged(Food.self, base: food, patch: ["brand": " \(Self.source) "])
        #expect(SwissFoodSource.source(of: food) == Self.source)
        #expect(SwissFoodSource.isPerHundredGrams(food))
        food = try JSONPatch.merged(Food.self, base: food, patch: ["servingSize": 150])
        #expect(!SwissFoodSource.isPerHundredGrams(food))
        food = try JSONPatch.merged(Food.self, base: food, patch: ["servingSize": 100, "servingUnit": "ml"])
        #expect(!SwissFoodSource.isPerHundredGrams(food))
        food = try JSONPatch.merged(Food.self, base: food, patch: ["brand": "Alpenhof"])
        #expect(SwissFoodSource.source(of: food) == nil)
    }

    @Test("The attribution names the source, with the amount only for 100 g")
    func attributionText() {
        let perHundred = L10n.swissFoodsSource(Self.source, perHundredGrams: true)
        let anyServing = L10n.swissFoodsSource(Self.source, perHundredGrams: false)
        #expect(perHundred.contains(Self.source))
        #expect(perHundred.contains("100"))
        #expect(anyServing.contains(Self.source))
        #expect(!anyServing.contains("100"))
    }

    // MARK: - Order

    @Test("Own foods keep the store's order; the server only adds what the store lacks")
    func ownFoodsMerge() throws {
        let harness = try RepositoryHarness()
        let apple = try harness.food(id: "a", name: "Apple")
        let stored = try harness.food(id: "b", name: "Apple pie")
        let serverCopy = try JSONPatch.merged(Food.self, base: stored, patch: ["calories": 999])
        let serverOnly = try harness.food(id: "c", name: "Apple cake")

        let merged = FoodSearchMerge.own(local: [apple, stored], server: [serverCopy, serverOnly, apple])

        #expect(merged.map(\.id) == ["a", "b", "c"])
        #expect(merged[1].calories == stored.calories)
        #expect(FoodSearchMerge.own(local: [], server: [serverOnly]).map(\.id) == ["c"])
    }

    @Test("A Swiss result named like a listed own food is left out, whatever the case")
    func swissDedupe() throws {
        let harness = try RepositoryHarness()
        let own = try harness.food(id: "a", name: "APPLE, RAW")

        let shown = try FoodSearchMerge.swiss(Self.products(), own: [own])

        #expect(shown.map(\.id) == ["512"])
        #expect(try FoodSearchMerge.swiss(Self.products(), own: []).map(\.id) == ["343", "512"])
    }

    // MARK: - Stale answers

    @Test("Only the latest search writes its answer; an earlier one arriving later is dropped")
    func staleAnswerDropped() async throws {
        let results = SwissFoodResults()
        let gate = SwissSearchGate()
        let products = try Self.products()
        let first = Task {
            await results.load(for: "apple") {
                await gate.wait()
                return .found([products[0]])
            }
        }
        while !gate.isWaiting {
            await Task.yield()
        }
        #expect(results.isLoading)

        await results.load(for: "apple j") { .found([products[1]]) }
        #expect(results.products.map(\.id) == ["512"])
        #expect(results.query == "apple j")
        #expect(!results.isLoading)

        gate.open()
        await first.value
        #expect(results.products.map(\.id) == ["512"])
        #expect(results.query == "apple j")
        #expect(!results.isLoading)
    }

    @Test("A cancelled search writes nothing, stops loading, and the previous answer stays")
    func cancelledSearchDropped() async throws {
        let results = SwissFoodResults()
        let gate = SwissSearchGate()
        let products = try Self.products()
        await results.load(for: "apple j") { .found([products[1]]) }

        let cancelled = Task {
            await results.load(for: "apple") {
                await gate.wait()
                return .found([products[0]])
            }
        }
        while !gate.isWaiting {
            await Task.yield()
        }
        #expect(results.products.map(\.id) == ["512"])
        #expect(!results.needsSearch(for: "apple"))
        cancelled.cancel()
        gate.open()
        await cancelled.value

        #expect(results.products.map(\.id) == ["512"])
        #expect(!results.isLoading)
        #expect(results.needsSearch(for: "apple"))
    }

    @Test("Clearing drops the group and the answer still on its way")
    func clearDropsInFlight() async throws {
        let results = SwissFoodResults()
        let gate = SwissSearchGate()
        let products = try Self.products()
        let inFlight = Task {
            await results.load(for: "apple") {
                await gate.wait()
                return .found(products)
            }
        }
        while !gate.isWaiting {
            await Task.yield()
        }

        results.clear()
        #expect(!results.isLoading)
        gate.open()
        await inFlight.value

        #expect(results.outcome == .absent)
        #expect(results.query == nil)
        #expect(!results.isLoading)
    }

    @Test("The group is asked for again only when it holds no answer for the query in the field")
    func needsSearchForQuery() async throws {
        let results = SwissFoodResults()
        #expect(results.needsSearch(for: "apple"))

        await results.load(for: "apple") { .found([]) }
        #expect(!results.needsSearch(for: "apple"))
        #expect(results.needsSearch(for: "pear"))

        await results.load(for: "apple") { .unavailable }
        #expect(!results.needsSearch(for: "apple"))

        await results.load(for: "apple") { .absent }
        #expect(results.needsSearch(for: "apple"))

        await results.load(for: "apple") { .found([]) }
        results.clear()
        #expect(results.needsSearch(for: "apple"))
    }

    // MARK: - Repository search

    @Test("The search sends the query and the language and keeps the server's order")
    func searchRequest() async throws {
        let harness = try RepositoryHarness()
        harness.stub("GET", "/api/swiss-foods/search", json: Self.appleJSON)

        let outcome = await harness.foodRepository.searchSwissFoods(query: "apple", language: "de")

        #expect(outcome.products.map(\.id) == ["343", "512"])
        #expect(harness.recordedQueries("GET", "/api/swiss-foods/search") == ["q=apple&lang=de"])
    }

    @Test("A query longer than the server takes is cut to 200 characters")
    func searchQueryCapped() async throws {
        let harness = try RepositoryHarness()
        harness.stub("GET", "/api/swiss-foods/search", json: Self.searchJSON([]))

        _ = await harness.foodRepository.searchSwissFoods(query: String(repeating: "a", count: 250), language: "en")

        let sent = harness.recordedQueries("GET", "/api/swiss-foods/search")
        #expect(sent == ["q=\(String(repeating: "a", count: 200))&lang=en"])
    }

    @Test("The cut counts UTF-16 units, as the server does, and never splits a character")
    func searchQueryCappedInUTF16() {
        let apples = String(repeating: "🍎", count: 150)
        let almostFull = String(repeating: "a", count: 199) + "🍎"

        #expect(BissbilanzAPI.swissQuery(apples) == String(repeating: "🍎", count: 100))
        #expect(BissbilanzAPI.swissQuery(almostFull) == String(repeating: "a", count: 199))
        #expect(BissbilanzAPI.swissQuery("Äpfel 🍎") == "Äpfel 🍎")
        #expect(BissbilanzAPI.swissQuery(apples).utf16.count == 200)
    }

    @Test("A food already stored under the same name is not offered again")
    func searchSkipsStoredNames() async throws {
        let harness = try RepositoryHarness()
        try harness.context.insert(LocalFood(food: harness.food(id: "f1", name: "Apple, raw")))
        try harness.context.save()
        harness.stub("GET", "/api/swiss-foods/search", json: Self.appleJSON)

        let outcome = await harness.foodRepository.searchSwissFoods(query: "apple", language: "en")

        #expect(outcome.products.map(\.id) == ["512"])
    }

    @Test("A server without the route (404) leaves the group out")
    func searchAbsentOnOlderServer() async throws {
        let harness = try RepositoryHarness()
        harness.stub("GET", "/api/swiss-foods/search", status: 404, json: #"{"error": "Not found"}"#)

        #expect(await harness.foodRepository.searchSwissFoods(query: "apple", language: "en") == .absent)
    }

    @Test("Offline and timed-out searches leave the group out")
    func searchAbsentOnTransport() async throws {
        for code in [URLError.Code.notConnectedToInternet, .timedOut] {
            let harness = try RepositoryHarness()
            harness.stubError("GET", "/api/swiss-foods/search", code: code)

            #expect(await harness.foodRepository.searchSwissFoods(query: "apple", language: "en") == .absent)
        }
    }

    @Test("The rate limit, an outage or a server error is a quiet note, never an error", arguments: [429, 503, 500])
    func searchUnavailable(status: Int) async throws {
        let harness = try RepositoryHarness()
        harness.stub(
            "GET",
            "/api/swiss-foods/search",
            status: status,
            json: #"{"error": "swiss_unavailable"}"#,
            headers: ["Retry-After": "30"]
        )

        #expect(await harness.foodRepository.searchSwissFoods(query: "apple", language: "en") == .unavailable)
    }

    @Test("After the rate limit no search is sent until its Retry-After has passed")
    func searchPausedAfterRateLimit() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.foodRepository
        harness.stub(
            "GET",
            "/api/swiss-foods/search",
            status: 429,
            json: #"{"error": "Too many requests", "code": "rate_limited"}"#,
            headers: ["Retry-After": "30"]
        )

        #expect(await repo.searchSwissFoods(query: "apple", language: "en") == .unavailable)
        let pausedUntil = try #require(repo.swissSearchPausedUntil)
        #expect(pausedUntil.timeIntervalSinceNow > 20)
        #expect(await repo.searchSwissFoods(query: "pear", language: "en") == .unavailable)
        #expect(harness.recordedRequests == ["GET /api/swiss-foods/search"])

        repo.swissSearchPausedUntil = Date().addingTimeInterval(-1)
        harness.stub("GET", "/api/swiss-foods/search", json: Self.appleJSON)
        #expect(await repo.searchSwissFoods(query: "pear", language: "en").products.count == 2)
        #expect(harness.recordedRequests.count == 2)
    }

    @Test("A failure nothing explains is a quiet note too")
    func searchUnavailableOnUnexplainedFailure() async throws {
        let harness = try RepositoryHarness()
        harness.stubError("GET", "/api/swiss-foods/search", code: .secureConnectionFailed)

        #expect(await harness.foodRepository.searchSwissFoods(query: "apple", language: "en") == .unavailable)
    }

    @Test("The search field reads the store off the main actor and finds what the store search finds")
    func storeSearchInBackground() async throws {
        let harness = try RepositoryHarness()
        try harness.context.insert(LocalFood(food: harness.food(id: "f1", name: "Apple, raw")))
        try harness.context.insert(LocalFood(food: harness.food(id: "f2", name: "Apple pie")))
        try harness.context.insert(LocalFood(food: harness.food(id: "f3", name: "Pear")))
        try harness.context.save()
        let repo = harness.foodRepository

        let found = await repo.searchStore("apple")

        #expect(found.map(\.id) == repo.searchLocal("apple").map(\.id))
        #expect(Set(found.map(\.id)) == ["f1", "f2"])
    }

    @Test("Signed in, a failed server search answers nil, so the store is not searched twice")
    func serverSearchWithoutFallback() async throws {
        let harness = try RepositoryHarness()
        try harness.context.insert(LocalFood(food: harness.food(id: "f1", name: "Apple, raw")))
        try harness.context.save()
        harness.stubError("GET", "/api/foods", code: .notConnectedToInternet)
        let repo = harness.foodRepository

        #expect(await repo.searchServerFoods(query: "apple") == nil)
        #expect(await repo.searchFoods(query: "apple").map(\.id) == ["f1"])
        let local = try RepositoryHarness(mode: .local)
        #expect(await local.foodRepository.searchServerFoods(query: "apple") == nil)
        #expect(local.recordedRequests.isEmpty)
    }

    @Test("An answer the database could not give is a quiet note")
    func searchUnavailableAnswer() async throws {
        let harness = try RepositoryHarness()
        harness.stub("GET", "/api/swiss-foods/search", json: Self.searchJSON([], unavailable: true))

        #expect(await harness.foodRepository.searchSwissFoods(query: "apple", language: "en") == .unavailable)
    }

    @Test("Local mode never asks the server")
    func searchLocalMode() async throws {
        let harness = try RepositoryHarness(mode: .local)

        #expect(await harness.foodRepository.searchSwissFoods(query: "apple", language: "en") == .absent)
        #expect(harness.recordedRequests.isEmpty)
    }

    // MARK: - Adoption

    @Test("Adopting is one request; the copy joins the store and nothing is queued")
    func adoptStoresCopy() async throws {
        let harness = try RepositoryHarness()
        harness.stub("POST", "/api/swiss-foods/343/save", status: 201, json: Self.savedJSON(id: "f9", name: "Apple, raw"))
        let product = try #require(try Self.products().first)
        let repo = harness.foodRepository

        let food = try await repo.adoptSwissFood(product)

        #expect(food.id == "f9")
        #expect(repo.food(id: "f9")?.brand == Self.source)
        #expect(repo.food(id: "f9")?.vitaminC == 4.6)
        #expect(harness.recordedRequests == ["POST /api/swiss-foods/343/save"])
        #expect(harness.recordedQueries("POST", "/api/swiss-foods/343/save") == ["lang=en"])
        #expect(harness.syncManager.queuedRows().isEmpty)
    }

    @Test("A copy with changes waiting to upload stays as stored")
    func adoptKeepsPendingCopy() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.foodRepository
        try harness.context.insert(LocalFood(food: harness.food(id: "f9", name: "Apple, raw")))
        try harness.context.save()
        _ = try await repo.toggleFavorite(foodId: "f9", isFavorite: true)
        harness.stub("POST", "/api/swiss-foods/343/save", json: Self.savedJSON(id: "f9", name: "Apple, raw"))
        let product = try #require(try Self.products().first)

        let food = try await repo.adoptSwissFood(product)

        #expect(food.isFavorite)
        #expect(repo.food(id: "f9")?.isFavorite == true)
    }

    @Test("Two adoptions of one food at once send one request and get the same copy")
    func adoptSingleFlight() async throws {
        let harness = try RepositoryHarness()
        harness.stub(
            "POST",
            "/api/swiss-foods/343/save",
            status: 201,
            json: Self.savedJSON(id: "f9", name: "Apple, raw"),
            delayMs: 200
        )
        let product = try #require(try Self.products().first)
        let repo = harness.foodRepository

        async let first = repo.adoptSwissFood(product)
        async let second = repo.adoptSwissFood(product)
        let firstFood = try await first
        let secondFood = try await second

        #expect(firstFood.id == "f9")
        #expect(secondFood.id == "f9")
        #expect(harness.recordedRequests == ["POST /api/swiss-foods/343/save"])

        _ = try await repo.adoptSwissFood(product)
        #expect(harness.recordedRequests.count == 2)
    }

    @Test("A copy whose delete still waits to upload is not brought back")
    func adoptRefusesPendingDelete() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.foodRepository
        try harness.context.insert(LocalFood(food: harness.food(id: "f9", name: "Apple, raw")))
        try harness.context.save()
        try await repo.deleteFood(id: "f9")
        harness.stub("POST", "/api/swiss-foods/343/save", json: Self.savedJSON(id: "f9", name: "Apple, raw"))
        let product = try #require(try Self.products().first)

        await #expect(throws: SwissFoodFailure.deletePending) {
            try await repo.adoptSwissFood(product)
        }
        #expect(repo.food(id: "f9") == nil)
    }

    @Test("A refused adoption throws and stores nothing", arguments: [404, 429, 503])
    func adoptRefused(status: Int) async throws {
        let harness = try RepositoryHarness()
        harness.stub("POST", "/api/swiss-foods/343/save", status: status, json: #"{"error": "swiss_unavailable"}"#)
        let product = try #require(try Self.products().first)
        let repo = harness.foodRepository

        await #expect(throws: SwissFoodFailure(status: status)) {
            try await repo.adoptSwissFood(product)
        }
        #expect(repo.searchLocal("Apple").isEmpty)
    }

    // MARK: - Enhance Foods

    @Test("A status that splits its candidates also checks generic foods; an older one does not")
    func enrichmentStatusSplit() throws {
        let older = try JSONDecoder().decode(
            FoodEnrichmentStatus.self, from: Data(#"{"candidates": 4, "job": null}"#.utf8)
        )
        let split = try JSONDecoder().decode(
            FoodEnrichmentStatus.self,
            from: Data(#"{"candidates": 4, "barcodeCandidates": 4, "swissCandidates": 0, "job": null}"#.utf8)
        )

        #expect(!older.checksGenericFoods)
        #expect(split.checksGenericFoods)
        #expect(split.barcodeCandidates == 4)
        #expect(split.swissCandidates == 0)
    }

    @Test("Enhance Foods names generic foods once the server says it checks them, and remembers it")
    func enrichmentCopyFollowsServer() async throws {
        let harness = try RepositoryHarness()
        harness.stub(
            "GET",
            "/api/foods/enrichment",
            json: #"{"candidates": 3, "barcodeCandidates": 1, "swissCandidates": 2, "job": null}"#
        )
        let enrichment = enrichmentController(harness)
        #expect(!enrichment.checksGenericFoods)

        #expect(await enrichment.refreshStatus())

        #expect(enrichment.checksGenericFoods)
        #expect(enrichmentController(harness).checksGenericFoods)
        #expect(L10n.enhanceFoodsFooter(genericFoods: true) != L10n.enhanceFoodsFooter(genericFoods: false))
        #expect(L10n.enhanceFoodsExplanation(genericFoods: true) != L10n.enhanceFoodsExplanation(genericFoods: false))
        #expect(L10n.enhanceFoodsNone(genericFoods: true) != L10n.enhanceFoodsNone(genericFoods: false))
    }

    @Test("An older server and Local mode keep the barcode wording")
    func enrichmentCopyWithoutSplit() async throws {
        let harness = try RepositoryHarness()
        harness.stub("GET", "/api/foods/enrichment", json: #"{"candidates": 3, "job": null}"#)
        let enrichment = enrichmentController(harness)

        #expect(await enrichment.refreshStatus())
        #expect(!enrichment.checksGenericFoods)

        let local = try RepositoryHarness(mode: .local)
        #expect(!enrichmentController(local).checksGenericFoods)
    }

    private func enrichmentController(_ harness: RepositoryHarness) -> FoodEnrichmentController {
        FoodEnrichmentController(
            api: harness.api,
            appMode: harness.appMode,
            connectivity: harness.connectivity,
            syncManager: harness.syncManager,
            foodRepository: harness.foodRepository,
            container: harness.container,
            defaults: harness.defaults,
            delay: { _ in }
        )
    }
}

/// Holds a search's answer until the test lets it through.
@MainActor
private final class SwissSearchGate {
    private var waiting: CheckedContinuation<Void, Never>?
    private(set) var isWaiting = false

    func wait() async {
        await withCheckedContinuation { continuation in
            waiting = continuation
            isWaiting = true
        }
    }

    func open() {
        waiting?.resume()
        waiting = nil
    }
}
