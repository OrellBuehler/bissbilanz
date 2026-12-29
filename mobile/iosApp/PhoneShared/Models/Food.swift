import Foundation

struct Food: Codable, Identifiable, Hashable {
    let id: String
    let userId: String
    let name: String
    let brand: String?
    let servingSize: Double
    let servingUnit: ServingUnit
    let calories: Double
    let protein: Double
    let carbs: Double
    let fat: Double
    let fiber: Double
    let saturatedFat: Double?
    let monounsaturatedFat: Double?
    let polyunsaturatedFat: Double?
    let transFat: Double?
    let cholesterol: Double?
    let omega3: Double?
    let omega6: Double?
    let sugar: Double?
    let addedSugars: Double?
    let sugarAlcohols: Double?
    let starch: Double?
    let sodium: Double?
    let potassium: Double?
    let calcium: Double?
    let iron: Double?
    let magnesium: Double?
    let phosphorus: Double?
    let zinc: Double?
    let copper: Double?
    let manganese: Double?
    let selenium: Double?
    let iodine: Double?
    let fluoride: Double?
    let chromium: Double?
    let molybdenum: Double?
    let chloride: Double?
    let vitaminA: Double?
    let vitaminC: Double?
    let vitaminD: Double?
    let vitaminE: Double?
    let vitaminK: Double?
    let vitaminB1: Double?
    let vitaminB2: Double?
    let vitaminB3: Double?
    let vitaminB5: Double?
    let vitaminB6: Double?
    let vitaminB7: Double?
    let vitaminB9: Double?
    let vitaminB12: Double?
    let caffeine: Double?
    let alcohol: Double?
    let water: Double?
    let salt: Double?
    let barcode: String?
    let isFavorite: Bool
    let nutriScore: String?
    let novaGroup: Int?
    let additives: [String]?
    let ingredientsText: String?
    let imageUrl: String?
    /// General en_US nouns for what the food physically is ("banana", "bottle"),
    /// always English whatever the food is named in — the vocabulary Visual
    /// Intelligence matches against. Server-aggregated; absent on older servers.
    let labels: [String]?
    let createdAt: String?
    let updatedAt: String?
    /// When the server last wrote the row — what delta sync is keyed on (unlike
    /// `updatedAt`, it never goes backwards). Absent on older servers and on
    /// foods built locally; `var` with a default so existing call sites keep
    /// compiling.
    var serverModifiedAt: String? = nil
    var offCheckedAt: String? = nil
    /// "food" or "supplement"; an open set (`x-extensible-enum`), so a String.
    var kind: String? = nil
    /// The user's stars (1 to 5, read through `Rating.stars(_:)`) and note; absent while
    /// unrated and in copies cached by older builds.
    var rating: Int? = nil
    var ratingNote: String? = nil

    /// The id alone is enough to hash. `==` compares every field: SwiftUI does not redraw for a
    /// state set to an equal value, so foods equal by id kept showing the old rating.
    func hash(into hasher: inout Hasher) {
        hasher.combine(id)
    }

    /// First element is the nutrient key; the app target localizes it with
    /// `nutrientDisplayName` (PhoneShared has no access to `L10n`).
    var fatBreakdownNutrients: [(String, Double, String)] {
        [
            ("saturatedFat", saturatedFat, "g"),
            ("monounsaturatedFat", monounsaturatedFat, "g"),
            ("polyunsaturatedFat", polyunsaturatedFat, "g"),
            ("transFat", transFat, "g"),
            ("cholesterol", cholesterol, "mg"),
            ("omega3", omega3, "g"),
            ("omega6", omega6, "g"),
        ].compactMap { key, val_, unit in
            guard let v = val_ else { return nil }
            return (key, v, unit)
        }
    }

    var sugarCarbNutrients: [(String, Double, String)] {
        [
            ("sugar", sugar, "g"),
            ("addedSugars", addedSugars, "g"),
            ("sugarAlcohols", sugarAlcohols, "g"),
            ("starch", starch, "g"),
        ].compactMap { key, val_, unit in
            guard let v = val_ else { return nil }
            return (key, v, unit)
        }
    }

    var mineralNutrients: [(String, Double, String)] {
        [
            ("sodium", sodium, "mg"),
            ("potassium", potassium, "mg"),
            ("calcium", calcium, "mg"),
            ("iron", iron, "mg"),
            ("magnesium", magnesium, "mg"),
            ("phosphorus", phosphorus, "mg"),
            ("zinc", zinc, "mg"),
            ("copper", copper, "mg"),
            ("manganese", manganese, "mg"),
            ("selenium", selenium, "\u{00B5}g"),
            ("iodine", iodine, "\u{00B5}g"),
            ("fluoride", fluoride, "mg"),
            ("chromium", chromium, "\u{00B5}g"),
            ("molybdenum", molybdenum, "\u{00B5}g"),
            ("chloride", chloride, "mg"),
        ].compactMap { key, val_, unit in
            guard let v = val_ else { return nil }
            return (key, v, unit)
        }
    }

    var vitaminNutrients: [(String, Double, String)] {
        [
            ("vitaminA", vitaminA, "\u{00B5}g"),
            ("vitaminC", vitaminC, "mg"),
            ("vitaminD", vitaminD, "\u{00B5}g"),
            ("vitaminE", vitaminE, "mg"),
            ("vitaminK", vitaminK, "\u{00B5}g"),
            ("vitaminB1", vitaminB1, "mg"),
            ("vitaminB2", vitaminB2, "mg"),
            ("vitaminB3", vitaminB3, "mg"),
            ("vitaminB5", vitaminB5, "mg"),
            ("vitaminB6", vitaminB6, "mg"),
            ("vitaminB7", vitaminB7, "\u{00B5}g"),
            ("vitaminB9", vitaminB9, "\u{00B5}g"),
            ("vitaminB12", vitaminB12, "\u{00B5}g"),
        ].compactMap { key, val_, unit in
            guard let v = val_ else { return nil }
            return (key, v, unit)
        }
    }

    var otherNutrients: [(String, Double, String)] {
        [
            ("caffeine", caffeine, "mg"),
            ("alcohol", alcohol, "g"),
            ("water", water, "g"),
            ("salt", salt, "g"),
        ].compactMap { key, val_, unit in
            guard let v = val_ else { return nil }
            return (key, v, unit)
        }
    }
}

struct FoodCreate: Codable, Equatable {
    let name: String
    var brand: String?
    let servingSize: Double
    let servingUnit: ServingUnit
    let calories: Double
    let protein: Double
    let carbs: Double
    let fat: Double
    let fiber: Double
    var saturatedFat: Double?
    var monounsaturatedFat: Double?
    var polyunsaturatedFat: Double?
    var transFat: Double?
    var cholesterol: Double?
    var omega3: Double?
    var omega6: Double?
    var sugar: Double?
    var addedSugars: Double?
    var sugarAlcohols: Double?
    var starch: Double?
    var sodium: Double?
    var potassium: Double?
    var calcium: Double?
    var iron: Double?
    var magnesium: Double?
    var phosphorus: Double?
    var zinc: Double?
    var copper: Double?
    var manganese: Double?
    var selenium: Double?
    var iodine: Double?
    var fluoride: Double?
    var chromium: Double?
    var molybdenum: Double?
    var chloride: Double?
    var vitaminA: Double?
    var vitaminC: Double?
    var vitaminD: Double?
    var vitaminE: Double?
    var vitaminK: Double?
    var vitaminB1: Double?
    var vitaminB2: Double?
    var vitaminB3: Double?
    var vitaminB5: Double?
    var vitaminB6: Double?
    var vitaminB7: Double?
    var vitaminB9: Double?
    var vitaminB12: Double?
    var caffeine: Double?
    var alcohol: Double?
    var water: Double?
    var salt: Double?
    var barcode: String?
    var isFavorite: Bool?
    var nutriScore: String?
    var novaGroup: Int?
    var additives: [String]?
    var ingredientsText: String?
    var imageUrl: String?
    /// Raw Open Food Facts `categories_tags` from the proxy, forwarded verbatim
    /// so the server can seed the food's labels. Never stored on the food.
    var categoriesTags: [String]?
    /// Only a create carries the verdict (a food rated before its upload). An edit never
    /// sends it, which keeps the server's; `RatingPatch` changes it.
    var rating: Int? = nil
    var ratingNote: String? = nil
    /// Fields an edit emptied. A nil optional is left out of the body, which a
    /// PATCH reads as "keep it"; these go out as an explicit null instead, and
    /// decoding reads a null back into this set, so a queued edit keeps them.
    var clearedKeys: Set<String> = []
}

/// Declared in an extension so the memberwise initializer survives.
extension FoodCreate {
    private enum CodingKeys: String, CodingKey {
        case name, brand, servingSize, servingUnit, calories, protein, carbs, fat, fiber
        case saturatedFat, monounsaturatedFat, polyunsaturatedFat, transFat, cholesterol, omega3, omega6
        case sugar, addedSugars, sugarAlcohols, starch
        case sodium, potassium, calcium, iron, magnesium, phosphorus, zinc, copper, manganese, selenium
        case iodine, fluoride, chromium, molybdenum, chloride
        case vitaminA, vitaminC, vitaminD, vitaminE, vitaminK
        case vitaminB1, vitaminB2, vitaminB3, vitaminB5, vitaminB6, vitaminB7, vitaminB9, vitaminB12
        case caffeine, alcohol, water, salt
        case barcode, isFavorite, nutriScore, novaGroup, additives, ingredientsText, imageUrl, categoriesTags
        case rating, ratingNote
    }

    private static var textFields: [(CodingKeys, WritableKeyPath<FoodCreate, String?>)] {
        [
            (.brand, \.brand), (.barcode, \.barcode), (.nutriScore, \.nutriScore),
            (.ingredientsText, \.ingredientsText), (.imageUrl, \.imageUrl), (.ratingNote, \.ratingNote)
        ]
    }

    private static var nutrientFields: [(CodingKeys, WritableKeyPath<FoodCreate, Double?>)] {
        [
            (.saturatedFat, \.saturatedFat), (.monounsaturatedFat, \.monounsaturatedFat),
            (.polyunsaturatedFat, \.polyunsaturatedFat), (.transFat, \.transFat), (.cholesterol, \.cholesterol),
            (.omega3, \.omega3), (.omega6, \.omega6), (.sugar, \.sugar), (.addedSugars, \.addedSugars),
            (.sugarAlcohols, \.sugarAlcohols), (.starch, \.starch), (.sodium, \.sodium), (.potassium, \.potassium),
            (.calcium, \.calcium), (.iron, \.iron), (.magnesium, \.magnesium), (.phosphorus, \.phosphorus),
            (.zinc, \.zinc), (.copper, \.copper), (.manganese, \.manganese), (.selenium, \.selenium),
            (.iodine, \.iodine), (.fluoride, \.fluoride), (.chromium, \.chromium), (.molybdenum, \.molybdenum),
            (.chloride, \.chloride), (.vitaminA, \.vitaminA), (.vitaminC, \.vitaminC), (.vitaminD, \.vitaminD),
            (.vitaminE, \.vitaminE), (.vitaminK, \.vitaminK), (.vitaminB1, \.vitaminB1), (.vitaminB2, \.vitaminB2),
            (.vitaminB3, \.vitaminB3), (.vitaminB5, \.vitaminB5), (.vitaminB6, \.vitaminB6),
            (.vitaminB7, \.vitaminB7), (.vitaminB9, \.vitaminB9), (.vitaminB12, \.vitaminB12),
            (.caffeine, \.caffeine), (.alcohol, \.alcohol), (.water, \.water), (.salt, \.salt)
        ]
    }

    /// The keys a food edit can empty: the brand, the barcode and the nutrients. The
    /// Nutri-Score, NOVA group, additives, ingredients text and photo are not on the
    /// edit form, so a null for one of them is never read as a clear.
    private static var clearableKeys: [CodingKeys] {
        [.brand, .barcode] + nutrientFields.map(\.0)
    }

    /// The clearable keys `before` holds a value for and this body leaves empty. A blank
    /// string is empty: the web stores a food without a brand as "".
    func clearedKeys(since before: FoodCreate) -> Set<String> {
        func holdsValue(_ text: String?) -> Bool {
            !(text?.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ?? true)
        }
        var keys: Set<String> = []
        for (key, path) in Self.textFields where Self.clearableKeys.contains(key) {
            if holdsValue(before[keyPath: path]), !holdsValue(self[keyPath: path]) {
                keys.insert(key.stringValue)
            }
        }
        for (key, path) in Self.nutrientFields where before[keyPath: path] != nil && self[keyPath: path] == nil {
            keys.insert(key.stringValue)
        }
        return keys
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        name = try container.decode(String.self, forKey: .name)
        servingSize = try container.decode(Double.self, forKey: .servingSize)
        servingUnit = try container.decode(ServingUnit.self, forKey: .servingUnit)
        calories = try container.decode(Double.self, forKey: .calories)
        protein = try container.decode(Double.self, forKey: .protein)
        carbs = try container.decode(Double.self, forKey: .carbs)
        fat = try container.decode(Double.self, forKey: .fat)
        fiber = try container.decode(Double.self, forKey: .fiber)
        for (key, path) in Self.textFields {
            self[keyPath: path] = try container.decodeIfPresent(String.self, forKey: key)
        }
        for (key, path) in Self.nutrientFields {
            self[keyPath: path] = try container.decodeIfPresent(Double.self, forKey: key)
        }
        isFavorite = try container.decodeIfPresent(Bool.self, forKey: .isFavorite)
        novaGroup = try container.decodeIfPresent(Int.self, forKey: .novaGroup)
        rating = try container.decodeIfPresent(Int.self, forKey: .rating)
        additives = try container.decodeIfPresent([String].self, forKey: .additives)
        categoriesTags = try container.decodeIfPresent([String].self, forKey: .categoriesTags)
        for key in Self.clearableKeys where container.contains(key) {
            if try container.decodeNil(forKey: key) {
                clearedKeys.insert(key.stringValue)
            }
        }
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(name, forKey: .name)
        try container.encode(servingSize, forKey: .servingSize)
        try container.encode(servingUnit, forKey: .servingUnit)
        try container.encode(calories, forKey: .calories)
        try container.encode(protein, forKey: .protein)
        try container.encode(carbs, forKey: .carbs)
        try container.encode(fat, forKey: .fat)
        try container.encode(fiber, forKey: .fiber)
        for (key, path) in Self.textFields {
            try encodeClearable(self[keyPath: path], forKey: key, in: &container)
        }
        for (key, path) in Self.nutrientFields {
            try encodeClearable(self[keyPath: path], forKey: key, in: &container)
        }
        try container.encodeIfPresent(isFavorite, forKey: .isFavorite)
        try encodeClearable(novaGroup, forKey: .novaGroup, in: &container)
        try encodeClearable(additives, forKey: .additives, in: &container)
        try container.encodeIfPresent(categoriesTags, forKey: .categoriesTags)
        try container.encodeIfPresent(rating, forKey: .rating)
    }

    private func encodeClearable<Value: Encodable>(
        _ value: Value?,
        forKey key: CodingKeys,
        in container: inout KeyedEncodingContainer<CodingKeys>
    ) throws {
        if let value {
            try container.encode(value, forKey: key)
        } else if clearedKeys.contains(key.stringValue), Self.clearableKeys.contains(key) {
            try container.encodeNil(forKey: key)
        }
    }
}

/// `POST /api/images/upload` — the stored `/uploads/<uuid>.webp` path.
struct ImageUploadResponse: Codable {
    let imageUrl: String
}

/// Partial PATCH carrying only the image — the body of both
/// `setFoodImage` and `setRecipeImage`, since `/api/foods/{id}` and
/// `/api/recipes/{id}` read the same field. Distinct from `FoodCreate` /
/// `RecipeUpdate` because those omit nil optionals, which would silently
/// swallow a removal; here `imageUrl` is encoded even when nil.
struct ImagePatch: Codable {
    let imageUrl: String?

    func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(imageUrl, forKey: .imageUrl)
    }
}

struct FoodsResponse: Codable {
    let foods: [Food]
    /// Delta mode only (`modifiedSince` / `after`): pass as `after` for the next
    /// page; nil once exhausted, and always nil outside delta mode.
    var nextCursor: String? = nil
}

struct FoodIdsResponse: Codable {
    let ids: [String]
}

struct FoodResponse: Codable {
    let food: Food
}

/// The server's `favoritesResponseSchema` marks both fields `.optional()` —
/// the same route answers `?type=foods` and `?type=recipes` with only the
/// matching key present, even though the default (no `type`) call this app
/// makes always sends both.
struct FavoritesResponse: Codable {
    let foods: [Food]?
    let recipes: [Recipe]?
}

/// Response of `PUT /api/foods/{id}/labels`: the labels now stored, plus any
/// that did not fit under the per-food cap (never silently trimmed).
struct FoodLabelsSetResponse: Codable {
    let labels: [String]
    let dropped: [String]
}

/// Body of `PUT /api/foods/{id}/labels`. `source`/`mode` are Optional
/// properties, so the compiler-synthesized `Encodable` omits them from the
/// JSON entirely when nil (`foodLabelsSetSchema` on the server treats an
/// absent `source` as `user` and an absent `mode` as `replace`) rather than
/// encoding an explicit `null`.
struct FoodLabelsSetBody: Encodable {
    let labels: [String]
    let source: String?
    let mode: String?
}

/// Body of `POST /api/foods/merge`. Without `overrides` the server keeps the
/// keeper's values and fills its empty fields from the sources; `overrides`
/// carries the per-field picks from the merge review's diff view and is left
/// out of the JSON entirely when nil.
struct FoodMergeRequest: Encodable {
    let keeperId: String
    let sourceIds: [String]
    var overrides: [String: FoodMergeValue]?
}

/// One field's value in a merge preview, normalized from the food's JSON form
/// so every mergeable field compares the same way. `empty` covers null, blank
/// strings and empty lists — exactly what `isEmpty` in the server's
/// `food-merge.ts` treats as eligible for backfill.
enum FoodMergeValue: Hashable, Encodable {
    case empty
    case number(Double)
    case text(String)
    case flag(Bool)
    case list([String])

    init(json: Any?, isFlag: Bool) {
        switch json {
        case let number as NSNumber where isFlag:
            self = .flag(number.boolValue)
        case let number as NSNumber:
            self = .number(number.doubleValue)
        case let string as String:
            self = string.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? .empty : .text(string)
        case let array as [Any]:
            let strings = array.compactMap { $0 as? String }
            self = strings.isEmpty ? .empty : .list(strings)
        default:
            self = .empty
        }
    }

    var isEmpty: Bool { self == .empty }

    func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        switch self {
        case .empty: try container.encodeNil()
        case let .number(value): try container.encode(value)
        case let .text(value): try container.encode(value)
        case let .flag(value): try container.encode(value)
        case let .list(value): try container.encode(value)
        }
    }
}

/// Why `GET /api/foods/duplicates` flagged a group: same barcode, same
/// normalized name + brand, or a similar name with near-identical
/// per-serving macros.
enum FoodDuplicateReason: String, Codable {
    case barcode
    case nameBrand = "name_brand"
    case similar
}

/// One food inside a `FoodDuplicateGroup` — enough to render a duplicate
/// candidate row and merge it (as source or keeper).
struct FoodDuplicateFood: Codable, Identifiable, Hashable {
    let id: String
    let name: String
    let brand: String?
    let barcode: String?
}

/// One candidate group from `GET /api/foods/duplicates`. A food can appear in
/// more than one group; `key` is unique only within a given `reason`, so the
/// pair together identifies the group.
struct FoodDuplicateGroup: Codable, Identifiable {
    let reason: FoodDuplicateReason
    let key: String
    let foods: [FoodDuplicateFood]

    var id: String { "\(reason.rawValue):\(key)" }
}

struct FoodDuplicatesResponse: Codable {
    let groups: [FoodDuplicateGroup]
}
