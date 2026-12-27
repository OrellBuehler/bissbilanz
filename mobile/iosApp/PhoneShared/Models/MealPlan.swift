import Foundation

/// A planned meal as `/api/meal-plan` answers it: exactly one of `foodId`, `recipeId`
/// or `quickName` is its source. Nutrition is per serving and nil when unknown.
/// `servings` is what the user eats; only cooking and shopping multiply it by `people`.
struct PlannedMeal: Codable, Identifiable, Equatable {
    var id: String
    var date: String
    var mealType: String
    var foodId: String?
    var recipeId: String?
    var servings: Double
    var people: Int
    var cookedServings: Double?
    var leftoverOfId: String?
    var quickName: String?
    var quickCalories: Double?
    var quickProtein: Double?
    var quickCarbs: Double?
    var quickFat: Double?
    var quickFiber: Double?
    var name: String
    var brand: String?
    var calories: Double?
    var protein: Double?
    var carbs: Double?
    var fat: Double?
    var fiber: Double?
    var servingSize: Double?
    var servingUnit: ServingUnit?
    var recipeServings: Double?
    var imageUrl: String?
    var rating: Int?
    var logged: Bool
    var createdAt: String?
    var updatedAt: String?

    /// Calories of the user's own servings, nil when unknown.
    var totalCalories: Double? {
        calories.map { $0 * servings }
    }
}

struct MealPlanResponse: Codable {
    let meals: [PlannedMeal]
}

struct PlannedMealResponse: Codable {
    let meal: PlannedMeal
}

/// Body of `POST /api/meal-plan`, an upsert under the client's id.
struct PlannedMealUpsert: Codable, Equatable {
    var id: String
    var date: String
    var mealType: String
    var foodId: String?
    var recipeId: String?
    var servings: Double
    var people: Int
    var cookedServings: Double?
    var leftoverOfId: String?
    var quickName: String?
    var quickCalories: Double?
    var quickProtein: Double?
    var quickCarbs: Double?
    var quickFat: Double?
    var quickFiber: Double?
}

/// Partial `PATCH /api/meal-plan/{id}` body: nil omits the key, `.some(nil)` clears it.
struct PlannedMealUpdate: Codable {
    var date: String?
    var mealType: String?
    var foodId: String??
    var recipeId: String??
    var servings: Double?
    var people: Int?
    var cookedServings: Double??
    var leftoverOfId: String??
    var quickName: String??
    var quickCalories: Double??
    var quickProtein: Double??
    var quickCarbs: Double??
    var quickFat: Double??
    var quickFiber: Double??
}

extension PlannedMealUpdate {
    private enum CodingKeys: String, CodingKey {
        case date, mealType, foodId, recipeId, servings, people, cookedServings, leftoverOfId
        case quickName, quickCalories, quickProtein, quickCarbs, quickFat, quickFiber
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        date = try container.decodeIfPresent(String.self, forKey: .date)
        mealType = try container.decodeIfPresent(String.self, forKey: .mealType)
        foodId = try container.decodeNullable(String.self, forKey: .foodId)
        recipeId = try container.decodeNullable(String.self, forKey: .recipeId)
        servings = try container.decodeIfPresent(Double.self, forKey: .servings)
        people = try container.decodeIfPresent(Int.self, forKey: .people)
        cookedServings = try container.decodeNullable(Double.self, forKey: .cookedServings)
        leftoverOfId = try container.decodeNullable(String.self, forKey: .leftoverOfId)
        quickName = try container.decodeNullable(String.self, forKey: .quickName)
        quickCalories = try container.decodeNullable(Double.self, forKey: .quickCalories)
        quickProtein = try container.decodeNullable(Double.self, forKey: .quickProtein)
        quickCarbs = try container.decodeNullable(Double.self, forKey: .quickCarbs)
        quickFat = try container.decodeNullable(Double.self, forKey: .quickFat)
        quickFiber = try container.decodeNullable(Double.self, forKey: .quickFiber)
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encodeIfPresent(date, forKey: .date)
        try container.encodeIfPresent(mealType, forKey: .mealType)
        try container.encodeNullable(foodId, forKey: .foodId)
        try container.encodeNullable(recipeId, forKey: .recipeId)
        try container.encodeIfPresent(servings, forKey: .servings)
        try container.encodeIfPresent(people, forKey: .people)
        try container.encodeNullable(cookedServings, forKey: .cookedServings)
        try container.encodeNullable(leftoverOfId, forKey: .leftoverOfId)
        try container.encodeNullable(quickName, forKey: .quickName)
        try container.encodeNullable(quickCalories, forKey: .quickCalories)
        try container.encodeNullable(quickProtein, forKey: .quickProtein)
        try container.encodeNullable(quickCarbs, forKey: .quickCarbs)
        try container.encodeNullable(quickFat, forKey: .quickFat)
        try container.encodeNullable(quickFiber, forKey: .quickFiber)
    }
}

/// What one planned meal needs of a shopping item.
struct ShoppingUse: Codable, Equatable {
    var date: String
    var mealType: String
    /// The recipe it is for; nil for a food planned as such.
    var name: String?
    var amount: Double?
    var count: Double?
}

struct ShoppingItem: Codable, Identifiable, Equatable {
    var id: String
    var name: String
    var key: String
    var amount: Double?
    var unit: String?
    var count: Double?
    var category: String
    var fromPlan: Bool
    var uses: [ShoppingUse]
    var checked: Bool
    var createdAt: String?
    var updatedAt: String?
}

/// What the list remembers about a food or brand (`name:…` or `brand:…`).
struct ShoppingPref: Codable, Identifiable, Equatable {
    var key: String
    var name: String?
    var category: String?
    var pantry: Bool?

    var id: String { key }
}

struct ShoppingListResponse: Codable {
    let items: [ShoppingItem]
    let prefs: [ShoppingPref]
}

struct ShoppingItemResponse: Codable {
    let item: ShoppingItem
}

struct ShoppingPrefResponse: Codable {
    let pref: ShoppingPref
}

/// Body of `POST /api/shopping/items`, an upsert under the client's id.
struct ShoppingItemUpsert: Codable, Equatable {
    var id: String
    var name: String
    var key: String
    var amount: Double?
    var unit: String?
    var count: Double?
    var category: String
    var fromPlan: Bool
    var uses: [ShoppingUse]
    var checked: Bool
}

extension ShoppingItemUpsert {
    init(item: ShoppingItem) {
        self.init(
            id: item.id, name: item.name, key: item.key, amount: item.amount, unit: item.unit,
            count: item.count, category: item.category, fromPlan: item.fromPlan, uses: item.uses,
            checked: item.checked
        )
    }
}

/// Partial `PATCH /api/shopping/items/{id}` body: nil omits the key, `.some(nil)` clears it.
struct ShoppingItemUpdate: Codable {
    var name: String?
    var key: String?
    var amount: Double??
    var unit: String??
    var count: Double??
    var category: String?
    var fromPlan: Bool?
    var uses: [ShoppingUse]?
    var checked: Bool?
}

extension ShoppingItemUpdate {
    private enum CodingKeys: String, CodingKey {
        case name, key, amount, unit, count, category, fromPlan, uses, checked
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        name = try container.decodeIfPresent(String.self, forKey: .name)
        key = try container.decodeIfPresent(String.self, forKey: .key)
        amount = try container.decodeNullable(Double.self, forKey: .amount)
        unit = try container.decodeNullable(String.self, forKey: .unit)
        count = try container.decodeNullable(Double.self, forKey: .count)
        category = try container.decodeIfPresent(String.self, forKey: .category)
        fromPlan = try container.decodeIfPresent(Bool.self, forKey: .fromPlan)
        uses = try container.decodeIfPresent([ShoppingUse].self, forKey: .uses)
        checked = try container.decodeIfPresent(Bool.self, forKey: .checked)
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encodeIfPresent(name, forKey: .name)
        try container.encodeIfPresent(key, forKey: .key)
        try container.encodeNullable(amount, forKey: .amount)
        try container.encodeNullable(unit, forKey: .unit)
        try container.encodeNullable(count, forKey: .count)
        try container.encodeIfPresent(category, forKey: .category)
        try container.encodeIfPresent(fromPlan, forKey: .fromPlan)
        try container.encodeIfPresent(uses, forKey: .uses)
        try container.encodeIfPresent(checked, forKey: .checked)
    }
}

/// `PUT /api/shopping/prefs`: an absent field keeps its stored value, null clears it.
struct ShoppingPrefSet: Codable {
    var key: String
    var name: String??
    var category: String??
    var pantry: Bool??
}

extension ShoppingPrefSet {
    private enum CodingKeys: String, CodingKey {
        case key, name, category, pantry
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        key = try container.decode(String.self, forKey: .key)
        name = try container.decodeNullable(String.self, forKey: .name)
        category = try container.decodeNullable(String.self, forKey: .category)
        pantry = try container.decodeNullable(Bool.self, forKey: .pantry)
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(key, forKey: .key)
        try container.encodeNullable(name, forKey: .name)
        try container.encodeNullable(category, forKey: .category)
        try container.encodeNullable(pantry, forKey: .pantry)
    }
}
