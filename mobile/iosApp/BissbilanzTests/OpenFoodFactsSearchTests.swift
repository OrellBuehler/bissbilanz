@testable import Bissbilanz
import Foundation
import os
import Testing

/// The Open Food Facts text search of a food search: when it is asked, how Local mode's direct
/// searches are paced and remembered, and how a failure reads apart from "nothing found".
@Suite("Open Food Facts search")
@MainActor
struct OpenFoodFactsSearchTests {
    private static let path = "/api/openfoodfacts/search"

    private static let productsJSON = """
    {"products": [
        {"code": "7610000000011", "product_name": "Oat drink", "nutriments": {"energy-kcal_100g": 45}},
        {"code": "", "product_name": "No code", "nutriments": {}},
        {"code": "7610000000012", "product_name": "", "nutriments": {}}
    ]}
    """

    private static func searchJSON(_ names: [String], unavailable: Bool? = nil) -> String {
        let results = names.enumerated().map { index, name in
            """
            {"barcode": "761000000002\(index)", "name": "\(name)", "brand": null, "imageUrl": null,
             "calories": 100, "protein": 1, "carbs": 2, "fat": 3}
            """
        }
        let flag = unavailable.map { #", "unavailable": \#($0)"# } ?? ""
        return #"{"results": [\#(results.joined(separator: ","))]\#(flag)}"#
    }

    private static func outcome(_ json: String) throws -> OpenFoodFactsSearchOutcome {
        try OpenFoodFactsSearchOutcome(
            JSONDecoder().decode(BissbilanzAPI.OpenFoodFactsSearchResponse.self, from: Data(json.utf8))
        )
    }

    /// A direct client on a host of its own, so tests running beside each other don't share stubs.
    private func makeClient(_ clock: PacerClock) -> (client: OpenFoodFactsClient, url: String) {
        let url = "https://off-\(UUID().uuidString.lowercased()).local/cgi/search.pl"
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [StubURLProtocol.self]
        let client = OpenFoodFactsClient(
            session: URLSession(configuration: configuration),
            pacer: OpenFoodFactsSearchPacer(now: { clock.now }),
            searchURL: url
        )
        return (client, url)
    }

    // MARK: - When to ask

    @Test("Asked online, below five own matches, for three characters or more")
    func searchRule() {
        func asks(_ query: String = "apple", online: Bool = true, own: Int = 0) -> Bool {
            OpenFoodFactsSearchRule.shouldSearch(query: query, isOnline: online, ownMatches: own)
        }

        #expect(asks())
        #expect(asks(own: 4))
        #expect(asks("oat"))
        #expect(!asks(own: 5))
        #expect(!asks(online: false))
        #expect(!asks("ei"))
        #expect(!asks("  ei  "))
        #expect(OpenFoodFactsSearchRule.typingPause == .seconds(1))
    }

    @Test("Only an answer with nothing to list reads as unavailable; an older server sends no flag")
    func outcomeOfResponse() throws {
        #expect(try Self.outcome(Self.searchJSON([], unavailable: true)) == .unavailable)
        #expect(try Self.outcome(Self.searchJSON([], unavailable: false)) == .found([]))
        #expect(try Self.outcome(Self.searchJSON([])) == .found([]))
        #expect(try Self.outcome(Self.searchJSON(["Oats"], unavailable: true)).hits.map(\.name) == ["Oats"])
        #expect(OpenFoodFactsSearchOutcome.unavailable.showsGroup)
        #expect(!OpenFoodFactsSearchOutcome.found([]).showsGroup)
        #expect(!OpenFoodFactsSearchOutcome.absent.showsGroup)
    }

    @Test("Refusals and what the device explains are not reported; an unreadable answer is")
    func failureReporting() {
        #expect(!OpenFoodFactsLookupFailure.needsReport(OpenFoodFactsLookupFailure.unavailable(retryAfter: nil)))
        #expect(!OpenFoodFactsLookupFailure.needsReport(URLError(.notConnectedToInternet)))
        #expect(!OpenFoodFactsLookupFailure.needsReport(URLError(.timedOut)))
        #expect(!OpenFoodFactsLookupFailure.needsReport(CancellationError()))
        #expect(!OpenFoodFactsLookupFailure.needsReport(APIError.networkError(URLError(.cancelled))))
        #expect(!OpenFoodFactsLookupFailure.needsReport(APIError.unauthorized))
        #expect(!OpenFoodFactsLookupFailure.needsReport(APIError.serverError(500, nil)))
        #expect(!OpenFoodFactsLookupFailure.needsReport(
            APIError.decodingError(CocoaError(.coderReadCorrupt), statusCode: 200, body: nil)
        ))
        #expect(OpenFoodFactsLookupFailure.needsReport(OpenFoodFactsLookupFailure.invalidResponse))
        #expect(OpenFoodFactsLookupFailure.needsReport(URLError(.secureConnectionFailed)))
    }

    // MARK: - Pacing

    @Test("A query is sent trimmed, with its whitespace collapsed")
    func term() {
        #expect(OpenFoodFactsSearchPacer.term("  Apple \n  pie ") == "Apple pie")
    }

    @Test("Nine searches a minute, then none until they are a minute old")
    func perMinuteLimit() async {
        let clock = PacerClock()
        let pacer = OpenFoodFactsSearchPacer(now: { clock.now })

        for _ in 0 ..< 9 {
            #expect(await pacer.admit())
        }
        #expect(await pacer.admit() == false)
        clock.advance(59)
        #expect(await pacer.admit() == false)
        clock.advance(1)
        #expect(await pacer.admit())
    }

    @Test("A refusal pauses for a minute, or longer when Retry-After asks")
    func pause() async {
        let clock = PacerClock()
        let pacer = OpenFoodFactsSearchPacer(now: { clock.now })

        await pacer.pause(retryAfter: 1)
        clock.advance(59)
        #expect(await pacer.admit() == false)
        clock.advance(1)
        #expect(await pacer.admit())

        await pacer.pause(retryAfter: 300)
        clock.advance(299)
        #expect(await pacer.admit() == false)
        clock.advance(1)
        #expect(await pacer.admit())
    }

    @Test("An answer is remembered for a day, for the last fifty queries")
    func rememberedAnswers() async throws {
        let clock = PacerClock()
        let pacer = OpenFoodFactsSearchPacer(now: { clock.now })
        let food = try RepositoryHarness().food(id: "1", name: "Oats")

        await pacer.remember([food], for: "oats")
        clock.advance(24 * 60 * 60 - 1)
        #expect(await pacer.answer(for: "oats")?.map(\.id) == ["1"])
        clock.advance(1)
        #expect(await pacer.answer(for: "oats") == nil)

        for index in 0 ... 50 {
            await pacer.remember([], for: "q\(index)")
        }
        #expect(await pacer.answer(for: "q0") == nil)
        #expect(await pacer.answer(for: "q1") != nil)
        #expect(await pacer.answer(for: "q50") != nil)
    }

    // MARK: - Direct search

    @Test("A direct search keeps the named products and answers a repeated query without a request")
    func directSearch() async throws {
        let (client, url) = makeClient(PacerClock())
        StubURLProtocol.stub("GET", url, json: Self.productsJSON)

        let first = try await client.searchProducts(query: "  Oat   drink ")
        let again = try await client.searchProducts(query: "oat drink")

        #expect(first.map(\.name) == ["Oat drink"])
        #expect(again == first)
        let sent = StubURLProtocol.recordedQueries("GET", url)
        #expect(sent.count == 1)
        #expect(sent.first?.removingPercentEncoding?.contains("search_terms=Oat drink&") == true)
    }

    @Test("A refusal pauses the direct searches; a remembered answer is still given", arguments: [429, 403, 503])
    func directRefusal(status: Int) async throws {
        let clock = PacerClock()
        let (client, url) = makeClient(clock)
        StubURLProtocol.stub("GET", url, json: Self.productsJSON)
        _ = try await client.searchProducts(query: "oat")
        StubURLProtocol.stub("GET", url, status: status, headers: ["Retry-After": "120"])

        await #expect(throws: OpenFoodFactsLookupFailure.unavailable(retryAfter: 120)) {
            try await client.searchProducts(query: "rye")
        }
        await #expect(throws: OpenFoodFactsLookupFailure.unavailable(retryAfter: nil)) {
            try await client.searchProducts(query: "spelt")
        }
        #expect(try await client.searchProducts(query: "oat").count == 1)
        #expect(StubURLProtocol.recordedQueries("GET", url).count == 2)

        clock.advance(120)
        StubURLProtocol.stub("GET", url, json: Self.productsJSON)
        #expect(try await client.searchProducts(query: "spelt").count == 1)
        #expect(StubURLProtocol.recordedQueries("GET", url).count == 3)
    }

    @Test("Over nine searches in a minute a direct search is held back without a request")
    func directLimit() async throws {
        let (client, url) = makeClient(PacerClock())
        StubURLProtocol.stub("GET", url, json: #"{"products": []}"#)

        for index in 0 ..< 9 {
            _ = try await client.searchProducts(query: "query \(index)")
        }
        await #expect(throws: OpenFoodFactsLookupFailure.unavailable(retryAfter: nil)) {
            try await client.searchProducts(query: "one more")
        }
        #expect(StubURLProtocol.recordedQueries("GET", url).count == 9)
    }

    @Test("An answer that cannot be read is not an empty result, and is not remembered")
    func directUnreadable() async throws {
        let (client, url) = makeClient(PacerClock())
        StubURLProtocol.stub("GET", url, json: "<html>busy</html>")
        await #expect(throws: OpenFoodFactsLookupFailure.invalidResponse) {
            try await client.searchProducts(query: "oat")
        }
        StubURLProtocol.stub("GET", url, status: 404)
        await #expect(throws: OpenFoodFactsLookupFailure.invalidResponse) {
            try await client.searchProducts(query: "oat")
        }
        StubURLProtocol.stub("GET", url, json: Self.productsJSON)

        #expect(try await client.searchProducts(query: "oat").count == 1)
        #expect(StubURLProtocol.recordedQueries("GET", url).count == 3)
    }

    // MARK: - Repository search

    @Test("Signed in, the server's flag is the line only when nothing came with it")
    func serverFlag() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.foodRepository

        harness.stub("GET", Self.path, json: Self.searchJSON([], unavailable: true))
        #expect(await repo.searchOpenFoodFacts(query: "oats") == .unavailable)
        harness.stub("GET", Self.path, json: Self.searchJSON(["Oats"], unavailable: true))
        #expect(await repo.searchOpenFoodFacts(query: "oats").hits.map(\.name) == ["Oats"])
        harness.stub("GET", Self.path, json: Self.searchJSON([]))
        #expect(await repo.searchOpenFoodFacts(query: "oats") == .found([]))
        #expect(harness.recordedQueries("GET", Self.path).first == "q=oats&limit=10")
    }

    @Test("After our server's rate limit no search is sent until its Retry-After has passed")
    func serverRateLimit() async throws {
        let harness = try RepositoryHarness()
        let repo = harness.foodRepository
        harness.stub(
            "GET",
            Self.path,
            status: 429,
            json: #"{"error": "Too many requests"}"#,
            headers: ["Retry-After": "30"]
        )

        #expect(await repo.searchOpenFoodFacts(query: "oats") == .unavailable)
        let pausedUntil = try #require(repo.openFoodFactsSearchPausedUntil)
        #expect(pausedUntil.timeIntervalSinceNow > 20)
        #expect(await repo.searchOpenFoodFacts(query: "rye") == .unavailable)
        #expect(harness.recordedRequests == ["GET \(Self.path)"])

        repo.openFoodFactsSearchPausedUntil = Date().addingTimeInterval(-1)
        harness.stub("GET", Self.path, json: Self.searchJSON(["Rye"]))
        #expect(await repo.searchOpenFoodFacts(query: "rye").hits.map(\.name) == ["Rye"])
        #expect(harness.recordedRequests.count == 2)
    }

    @Test("A refused or failed request is a quiet line, never nothing found", arguments: [403, 500, 502, 503])
    func serverFailure(status: Int) async throws {
        let harness = try RepositoryHarness()
        let repo = harness.foodRepository
        harness.stub("GET", Self.path, status: status, json: #"{"error": "boom"}"#)

        #expect(await repo.searchOpenFoodFacts(query: "oats") == .unavailable)
        #expect(repo.openFoodFactsSearchPausedUntil == nil)
    }

    @Test("Offline, timed out and unreadable answers are a quiet line too")
    func serverUnreachable() async throws {
        for code in [URLError.Code.notConnectedToInternet, .timedOut] {
            let harness = try RepositoryHarness()
            harness.stubError("GET", Self.path, code: code)

            #expect(await harness.foodRepository.searchOpenFoodFacts(query: "oats") == .unavailable)
        }
        let harness = try RepositoryHarness()
        harness.stub("GET", Self.path, json: "not json")

        #expect(await harness.foodRepository.searchOpenFoodFacts(query: "oats") == .unavailable)
    }

    @Test("Local mode asks Open Food Facts itself, never the server")
    func localMode() async throws {
        let harness = try RepositoryHarness(mode: .local)
        let (client, url) = makeClient(PacerClock())
        let repo = FoodRepository(
            context: harness.context,
            api: harness.api,
            appMode: harness.appMode,
            syncManager: harness.syncManager,
            defaults: harness.defaults,
            openFoodFacts: client
        )
        StubURLProtocol.stub("GET", url, json: Self.productsJSON)

        let found = await repo.searchOpenFoodFacts(query: "oat")

        #expect(found.hits.map(\.barcode) == ["7610000000011"])
        #expect(found.hits.first?.calories == 45)
        StubURLProtocol.stub("GET", url, status: 503)
        #expect(await repo.searchOpenFoodFacts(query: "rye") == .unavailable)
        #expect(repo.openFoodFactsSearchPausedUntil == nil)
        #expect(harness.recordedRequests.isEmpty)
    }
}

/// A clock the test moves.
private struct PacerClock: Sendable {
    private let time = OSAllocatedUnfairLock(initialState: Date(timeIntervalSince1970: 1_000_000))

    var now: Date {
        time.withLock { $0 }
    }

    func advance(_ seconds: TimeInterval) {
        time.withLock { $0 += seconds }
    }
}
