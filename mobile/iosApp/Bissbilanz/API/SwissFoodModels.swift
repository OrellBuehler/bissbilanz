import Foundation

/// The Swiss Food Composition Database (naehrwertdaten.ch, FSVO/BLV), a source
/// the server queries for the apps. An adopted food is an ordinary food whose
/// brand is the source name, which is how it keeps its source.
enum SwissFoodSource {
    static let defaultURL = URL(string: "https://naehrwertdaten.ch")!
    static let names: Set<String> = ["Swiss Food Composition Database, FSVO", "Schweizer Nährwertdatenbank, BLV"]

    /// The source a food's values come from: its brand when that is one of the
    /// database's names (an adopted food, or one created from a Swiss result).
    static func source(of food: Food) -> String? {
        guard let brand = food.brand?.trimmingCharacters(in: .whitespacesAndNewlines), names.contains(brand) else {
            return nil
        }
        return brand
    }

    /// The database gives its values per 100 g; a food whose serving was
    /// changed since no longer shows them that way.
    static func isPerHundredGrams(_ food: Food) -> Bool {
        food.servingSize == 100 && food.servingUnit == .g
    }

    /// The attribution link: the product's `sourceUrl` when it is an https
    /// address, else naehrwertdaten.ch.
    static func url(_ value: String?) -> URL {
        guard let value, let url = URL(string: value), url.scheme == "https", url.host() != nil else {
            return defaultURL
        }
        return url
    }

    /// The database answers in German or English: German when the app is.
    static func language(_ locale: AppLocale) -> String {
        locale == .de ? "de" : "en"
    }

    /// The server searches once a query holds two letters or digits.
    static func isSearchable(_ query: String) -> Bool {
        query.unicodeScalars.filter { CharacterSet.alphanumerics.contains($0) }.count >= 2
    }

    /// The Foods tab asks below this many own matches, as on the web (the gap
    /// Open Food Facts fills too).
    static let catalogThreshold = 5

    /// Whether a food search asks the database: never in Local mode or
    /// offline, only for a query the server searches and only on the tab that
    /// shows the group (All); then as `listsGroup` decides for the own foods
    /// the search lists.
    static func shouldSearch(
        query: String,
        isLocalMode: Bool,
        isOnline: Bool,
        isLogMode: Bool,
        showsGroup: Bool,
        ownMatches: Int
    ) -> Bool {
        guard !isLocalMode, isOnline, showsGroup, isSearchable(query) else { return false }
        return listsGroup(isLogMode: isLogMode, ownListed: ownMatches)
    }

    /// Whether the group goes under the own foods listed: always in Log food,
    /// on the Foods tab only below `catalogThreshold` of them, so rows added
    /// to the list after the database was asked hide it again.
    static func listsGroup(isLogMode: Bool, ownListed: Int) -> Bool {
        isLogMode || ownListed < catalogThreshold
    }

    /// The servings of the user's copy that hold the amount picked on the
    /// database's food: the same when the copy kept its serving, else scaled
    /// to it when both measure in the same unit (a copy the user already had
    /// and changed since).
    static func servings(_ servings: Double, of product: Food, as copy: Food) -> Double {
        guard copy.servingUnit == product.servingUnit, copy.servingSize > 0, copy.servingSize != product.servingSize else {
            return servings
        }
        return servings * product.servingSize / copy.servingSize
    }
}

/// One food of `GET /api/swiss-foods/search`, per 100 g: every extended
/// nutrient the database has a value for (a null is no value, 0 is traces) and
/// the source to name wherever it is shown. `food` is the same as a food of its
/// serving, which is what the detail page draws and the new-food form starts
/// from; nothing of it is stored until the user adopts or saves it.
struct SwissFoodProduct: Decodable, Identifiable, Hashable {
    let id: String
    let language: String
    let sourceName: String
    let sourceUrl: String
    let food: Food

    var name: String {
        food.name
    }

    private struct Key: CodingKey {
        let stringValue: String
        var intValue: Int? { nil }

        init(_ name: String) {
            stringValue = name
        }

        init?(stringValue: String) {
            self.stringValue = stringValue
        }

        init?(intValue _: Int) {
            nil
        }
    }

    private static let macroKeys = ["calories", "protein", "carbs", "fat", "fiber"]

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: Key.self)
        id = try container.decode(String.self, forKey: Key("id"))
        language = try container.decode(String.self, forKey: Key("language"))
        sourceName = try container.decode(String.self, forKey: Key("sourceName"))
        sourceUrl = try container.decode(String.self, forKey: Key("sourceUrl"))
        let name = try container.decode(String.self, forKey: Key("name"))
        let servingSize = try container.decodeIfPresent(Double.self, forKey: Key("servingSize")) ?? 100
        let unitName = try container.decodeIfPresent(String.self, forKey: Key("servingUnit"))
        let unit = unitName.flatMap(ServingUnit.init(rawValue:)) ?? .g
        var values: [String: Any] = [
            "id": "swiss:\(id)",
            "userId": "",
            "isFavorite": false,
            "name": name,
            "brand": sourceName,
            "servingSize": servingSize,
            "servingUnit": unit.rawValue,
        ]
        for key in Self.macroKeys {
            values[key] = try container.decode(Double.self, forKey: Key(key))
        }
        for spec in NutrientCatalog.all {
            if let value = try container.decodeIfPresent(Double.self, forKey: Key(spec.key)) {
                values[spec.key] = value
            }
        }
        food = try JSONPatch.decode(Food.self, from: values)
    }
}

struct SwissFoodSearchResponse: Decodable {
    let results: [SwissFoodProduct]
    let unavailable: Bool?
}

/// What a food search shows of the Swiss database.
enum SwissFoodSearchOutcome: Equatable {
    /// No group: Local mode, offline, a dead session or a server without the
    /// route.
    case absent
    /// The database could not answer and nothing was found (an outage or the
    /// rate limit): a quiet note, never an alert.
    case unavailable
    case found([SwissFoodProduct])

    init(_ response: SwissFoodSearchResponse) {
        if response.results.isEmpty, response.unavailable == true {
            self = .unavailable
        } else {
            self = .found(response.results)
        }
    }

    var products: [SwissFoodProduct] {
        if case let .found(products) = self { return products }
        return []
    }
}

/// A refused `/api/swiss-foods` request, or an adoption the store refuses.
enum SwissFoodFailure: Error, Equatable {
    /// 404: no such food, or a server that predates the routes.
    case notFound
    /// 429 `rate_limited`, with the seconds its `Retry-After` asks to wait.
    case rateLimited(retryAfter: TimeInterval)
    /// 503 `swiss_unavailable`: the database could not be reached.
    case unavailable
    case failed(status: Int)
    /// The server answered with the user's copy, whose delete is still
    /// waiting to upload: storing it again would bring the food back.
    case deletePending

    init(status: Int, retryAfter: String? = nil) {
        switch status {
        case 404: self = .notFound
        case 429: self = .rateLimited(retryAfter: AiTaskRequestInProgress.retryDelay(header: retryAfter))
        case 503: self = .unavailable
        default: self = .failed(status: status)
        }
    }

    var isExpected: Bool {
        if case .failed = self { return false }
        return true
    }

    /// Whether a failed Swiss request is still worth a warning: not a refusal
    /// the server explains, not a status or an answer the API layer already
    /// reported, not a failure the device or session explains.
    static func needsReport(_ error: Error) -> Bool {
        if error is SwissFoodFailure { return false }
        if let apiError = error as? APIError, case .decodingError = apiError { return false }
        return !ErrorReporter.isExpectedFailureReason(ErrorReporter.reason(for: error))
    }

    /// What to tell the user about an adoption that failed, after it left a breadcrumb and, when
    /// nothing explains it, a warning.
    static func adoptionMessage(for error: Error) -> String {
        let reason = ErrorReporter.reason(for: error)
        ErrorReporter.addBreadcrumb("Swiss food adoption failed", category: "swiss-foods", data: ["reason": reason])
        if needsReport(error) {
            ErrorReporter.captureWarning("Swiss food adoption failed", context: ["reason": reason])
        }
        if let failure = error as? SwissFoodFailure, failure == .deletePending {
            return L10n.swissFoodsDeletePending
        }
        return L10n.swissFoodsAddFailed
    }
}
