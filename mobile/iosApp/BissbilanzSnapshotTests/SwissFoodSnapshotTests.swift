@testable import Bissbilanz
import SwiftUI
import Testing
import UIKit

extension SnapshotTests {
    /// The Swiss Food Composition Database in Log food, as an account sees it
    /// (Synced mode on the demo data): the user's own food first, then the
    /// Swiss group with its source under it (the Swiss food named like the own
    /// one left out), light and dark, and in German. And a Swiss food's page
    /// with its whole nutrient profile as Log food opens it, whole in light and
    /// at phone height in dark.
    @MainActor
    @Suite
    struct SwissFoods {
        @Test func logFoodSwiss() async throws {
            try await snapshot(mode: .synced) { SwissLogFoodHost(query: "apple") }
        }

        @Test func logFoodSwissGerman() async throws {
            try await snapshot(locale: .de, mode: .synced, styles: [.light]) { SwissLogFoodHost(query: "apfel") }
        }

        @Test func swissFoodDetail() async throws {
            let product = try #require(try SwissFoodURLProtocol.products(german: false).first { $0.id == "101" })
            try await snapshot(whole: true) {
                SwissFoodDetailView(
                    product: product,
                    mealName: L10n.mealName("Lunch"),
                    onLog: { _ in nil },
                    onCreate: {}
                )
            }
        }

        /// A fresh seeded app per image, as the screens get.
        private func snapshot<Content: View>(
            locale: AppLocale = .en,
            mode: AppMode = .local,
            styles: [UIUserInterfaceStyle] = [.light, .dark],
            whole: Bool = false,
            fileID: StaticString = #fileID,
            filePath: StaticString = #filePath,
            testName: String = #function,
            line: UInt = #line,
            column: UInt = #column,
            @ViewBuilder content: () -> Content
        ) async throws {
            try SnapshotEnvironment.require()
            defer { L10n.currentLocale = .en }
            for style in styles {
                let app = try SnapshotApp(locale: locale, mode: mode, urlProtocol: SwissFoodURLProtocol.self)
                let isWhole = whole && style == .light
                // Log food asks Open Food Facts a second after the query is set.
                let image = try await SnapshotRenderer.screen(
                    app.host(content()),
                    style: style,
                    whole: isWhole,
                    after: .seconds(2)
                )
                assertImageSnapshot(
                    image,
                    named: isWhole ? "\(style.snapshotName)-full" : style.snapshotName,
                    fileID: fileID,
                    filePath: filePath,
                    testName: testName,
                    line: line,
                    column: column
                )
            }
        }
    }
}

/// Log food opened with a search typed in, as the Visual Intelligence
/// hand-off opens it: a sheet over the screen, on Lunch at 12:30.
private struct SwissLogFoodHost: View {
    let query: String
    @State private var isPresented = true

    var body: some View {
        Ledger.ground
            .ignoresSafeArea()
            .sheet(isPresented: $isPresented) {
                NavigationStack {
                    FoodSearchView(date: DateFormatting.today, initialQuery: query)
                }
                .ledgerSheet()
            }
    }
}

/// The server of a signed-in snapshot: it answers the Swiss Food Composition
/// Database search with four foods per 100 g, in the language asked for, and
/// the Open Food Facts search with nothing, and fails every other request at
/// once, as `OfflineURLProtocol` does.
final class SwissFoodURLProtocol: URLProtocol {
    override class func canInit(with _: URLRequest) -> Bool {
        true
    }

    override class func canonicalRequest(for request: URLRequest) -> URLRequest {
        request
    }

    override func startLoading() {
        guard let url = request.url,
              ["/api/swiss-foods/search", "/api/openfoodfacts/search"].contains(url.path),
              let response = HTTPURLResponse(
                  url: url,
                  statusCode: 200,
                  httpVersion: nil,
                  headerFields: ["Content-Type": "application/json"]
              )
        else {
            client?.urlProtocol(self, didFailWithError: URLError(.notConnectedToInternet))
            return
        }
        let language = URLComponents(url: url, resolvingAgainstBaseURL: false)?
            .queryItems?
            .first { $0.name == "lang" }?
            .value
        let json = url.path == "/api/swiss-foods/search"
            ? Self.searchJSON(german: language == "de")
            : #"{"results": [], "unavailable": false}"#
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: Data(json.utf8))
        client?.urlProtocolDidFinishLoading(self)
    }

    override func stopLoading() {}

    static func products(german: Bool) throws -> [SwissFoodProduct] {
        try JSONDecoder().decode(SwissFoodSearchResponse.self, from: Data(searchJSON(german: german).utf8)).results
    }

    private static let appleValues = #""calories": 52, "protein": 0.3, "carbs": 11.4, "fat": 0.2, "fiber": 2.4"#
    /// Every group of the food page gets a row or two: the food the detail image shows.
    private static let rawAppleValues = """
    "calories": 54, "protein": 0.3, "carbs": 11.4, "fat": 0.4, "fiber": 2.3, "sugar": 10.3, "saturatedFat": 0.1,
    "potassium": 119, "calcium": 5, "magnesium": 5, "vitaminC": 11.3, "vitaminE": 0.5, "water": 85.3
    """
    private static let driedAppleValues = #""calories": 276, "protein": 1.4, "carbs": 58.4, "fat": 1.6, "fiber": 10.7"#
    private static let appleJuiceValues = #""calories": 46, "protein": 0.1, "carbs": 10.6, "fat": 0.1, "fiber": 0.1"#

    /// "Apple" is named like the demo diary's own food, so the search leaves it out.
    static func searchJSON(german: Bool) -> String {
        let source = german ? "Schweizer Nährwertdatenbank, BLV" : "Swiss Food Composition Database, FSVO"
        let foods: [(id: String, en: String, de: String, values: String)] = [
            ("100", "Apple", "Apfel", Self.appleValues),
            ("101", "Apple, raw", "Apfel, roh", Self.rawAppleValues),
            ("102", "Apple, dried", "Apfel, getrocknet", Self.driedAppleValues),
            ("103", "Apple juice", "Apfelsaft", Self.appleJuiceValues),
        ]
        let results = foods.map { food in
            """
            {"id": "\(food.id)", "language": "\(german ? "de" : "en")", "name": "\(german ? food.de : food.en)",
             "brand": null, "category": null, "generic": true, "sourceName": "\(source)",
             "sourceUrl": "https://naehrwertdaten.ch", "servingSize": 100, "servingUnit": "g", \(food.values)}
            """
        }
        return #"{"results": [\#(results.joined(separator: ","))], "unavailable": false}"#
    }
}
