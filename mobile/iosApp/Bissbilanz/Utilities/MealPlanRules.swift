import Foundation
import shared

struct MealPlanNutrition: Codable, Equatable {
    let calories: Double
    let protein: Double
    let carbs: Double
    let fat: Double
    let fiber: Double
}

struct MealPlanDay: Codable, Equatable, Identifiable {
    let date: String
    let meals: Int
    let calories: Double
    let protein: Double
    let carbs: Double
    let fat: Double
    let fiber: Double

    var id: String { date }
}

struct MealPlanWeek: Codable, Equatable {
    let start: String
    let end: String
    let isoWeek: Int
    let days: [MealPlanDay]
    let plannedDays: Int
    let average: MealPlanNutrition?
}

struct MealLeftover: Codable, Equatable {
    let mealId: String
    let servings: Double
}

struct OpenPlannedMeals: Codable, Equatable {
    let ids: [String]
    let calories: Double
}

struct PlannedEntryDraft: Codable, Equatable {
    let plannedMealId: String
    let date: String
    let mealType: String
    let servings: Double
    let foodId: String?
    let recipeId: String?
    let quickName: String?
    let quickCalories: Double?
    let quickProtein: Double?
    let quickCarbs: Double?
    let quickFat: Double?
    let quickFiber: Double?

    func entryCreate(eatenAt: String? = nil) -> EntryCreate {
        EntryCreate(
            foodId: foodId, recipeId: recipeId, mealType: mealType, servings: servings, date: date,
            quickName: quickName, quickCalories: quickCalories, quickProtein: quickProtein, quickCarbs: quickCarbs,
            quickFat: quickFat, quickFiber: quickFiber, eatenAt: eatenAt, plannedMealId: plannedMealId
        )
    }
}

struct MealCookingEater: Codable, Equatable {
    let date: String
    let mealType: String
    let servings: Double
}

struct MealCookingRow: Codable, Equatable, Identifiable {
    let mealId: String
    let recipeId: String
    let name: String
    let cooked: Double
    let eaten: [MealCookingEater]
    let rest: Double

    var id: String { mealId }
}

/// A food as the shopping rules read it.
struct ShoppingFood: Codable, Equatable {
    let id: String
    let name: String
    let brand: String?
    let servingSize: Double
    let servingUnit: String
    let labels: [String]
}

extension ShoppingFood {
    init(food: Food) {
        self.init(
            id: food.id, name: food.name, brand: food.brand, servingSize: food.servingSize,
            servingUnit: food.servingUnit.rawValue, labels: food.labels ?? []
        )
    }
}

struct ShoppingIngredient: Codable, Equatable {
    let foodId: String
    let quantity: Double
    let servingUnit: String
}

/// A recipe as the shopping rules read it.
struct ShoppingRecipe: Codable, Equatable {
    let id: String
    let name: String
    let totalServings: Double
    let ingredients: [ShoppingIngredient]
}

extension ShoppingRecipe {
    init(recipe: Recipe) {
        self.init(
            id: recipe.id, name: recipe.name, totalServings: recipe.totalServings,
            ingredients: (recipe.ingredients ?? []).map {
                ShoppingIngredient(foodId: $0.foodId, quantity: $0.quantity, servingUnit: $0.servingUnit.rawValue)
            }
        )
    }
}

struct ShoppingPlanInput: Codable {
    var from: String
    var to: String
    /// The planned meals of the period, and the ones that eat their leftovers.
    var meals: [PlannedMeal]
    var foods: [ShoppingFood] = []
    var recipes: [ShoppingRecipe] = []
    var prefs: [ShoppingPref] = []
}

struct ShoppingListNeed: Codable, Equatable, Identifiable {
    let key: String
    let name: String
    let category: String
    let unit: String?
    let amount: Double?
    let count: Double?
    let uses: [ShoppingUse]
    let staple: Bool
    let pantry: Bool

    var id: String { "\(key)|\(unit ?? "")|\(category)" }
}

struct ShoppingListChanges: Codable, Equatable {
    let create: [ShoppingItem]
    let update: [ShoppingItem]
    let remove: [String]
    /// How many items of the plan are open afterwards.
    let open: Int
}

struct ShoppingListSection: Codable, Equatable, Identifiable {
    let category: String
    let items: [ShoppingItem]

    var id: String { category }
}

struct ShoppingAmountParts: Codable, Equatable {
    let count: Double?
    let value: Double?
    let unit: String?
}

struct PlanBalanceRow: Codable, Equatable, Identifiable {
    let group: String
    /// Portions a day (`produce`, `sweets`), meals a week (`legumes`, `meat`, `fish`) or days (`nuts`).
    let value: Double
    let verdict: String

    var id: String { group }
}

struct PlanBalanceResult: Codable, Equatable {
    let days: Int
    /// Meals without a known food.
    let uncounted: Int
    let groups: [PlanBalanceRow]
    let met: Int
}

struct PlanSlot: Codable, Hashable, Identifiable {
    let date: String
    let mealType: String

    var id: String { "\(date)|\(mealType)" }
}

struct FillPoolItem: Codable, Equatable {
    /// `food:<id>` or `recipe:<id>`
    let key: String
    let name: String
    let calories: Double
    let protein: Double
    var rating: Int?
}

struct FillHistoryEntry: Codable, Equatable {
    /// Nil for an estimate, which still counts for its meal's calories.
    var key: String?
    let date: String
    var mealType: String
    let servings: Double
    let calories: Double
}

struct FillCandidate: Codable, Equatable {
    let key: String
    let name: String
    let calories: Double
    let protein: Double
    var rating: Int?
    let servings: Double
    let meals: [String: Int]
}

struct FillRules: Codable, Equatable {
    var mealTypes = ["Lunch", "Dinner"]
    var onlyRated = false
    var maxPerWeek = 2
    var useLeftovers = true
}

struct FillPick: Codable, Equatable, Identifiable {
    let date: String
    let mealType: String
    var foodId: String?
    var recipeId: String?
    let name: String
    let servings: Double
    var cookedServings: Double?
    var leftoverOfId: String?
    var calories: Double?
    var rating: Int?
    let reasons: [String]
    let id: String

    var key: String? {
        BudgetSuggestions.key(foodId: foodId, recipeId: recipeId)
    }
}

struct FillInput: Codable {
    var date: String
    var today: String
    var meals: [PlannedMeal]
    var candidates: [FillCandidate]
    var foods: [ShoppingFood]
    var recipes: [ShoppingRecipe]
    var rules: FillRules
    var calorieGoal: Double?
    /// 0 for the first suggestion; any other number shuffles it.
    var seed = 0
    /// Dishes swapped away, by slot (`PlanSlot.id`).
    var skip: [String: [String]] = [:]
    var ids: [String]
}

/// The meal plan and shopping rules of the shared module (`MealPlanBridge`), which
/// takes and answers JSON.
enum MealPlanRules {
    private struct Week: Encodable {
        let meals: [PlannedMeal]
        let date: String
    }

    private struct Rest: Encodable {
        let meals: [PlannedMeal]
        let mealId: String
    }

    private struct Copy: Encodable {
        let meals: [PlannedMeal]
        let from: String
        let to: String
        let ids: [String]
    }

    private struct Open: Encodable {
        let meals: [PlannedMeal]
        let date: String
        let loggedMealIds: [String]
    }

    private struct Cooking: Encodable {
        let from: String
        let to: String
        let meals: [PlannedMeal]
    }

    private struct Rebuild: Encodable {
        let from: String
        let to: String
        let meals: [PlannedMeal]
        let foods: [ShoppingFood]
        let recipes: [ShoppingRecipe]
        let prefs: [ShoppingPref]
        let today: String
        let items: [ShoppingItem]
        let ids: [String]
    }

    private struct Balance: Encodable {
        let meals: [PlannedMeal]
        let date: String
        let foods: [ShoppingFood]
        let recipes: [ShoppingRecipe]
    }

    private struct Slots: Encodable {
        let meals: [PlannedMeal]
        let date: String
        let today: String
        let mealTypes: [String]
    }

    private struct Candidates: Encodable {
        let today: String
        let items: [FillPoolItem]
        let history: [FillHistoryEntry]
    }

    private struct Amount: Encodable {
        let amount: Double?
        let unit: String?
        let count: Double?
    }

    private struct Own: Encodable {
        let text: String
        let id: String
        let prefs: [ShoppingPref]
    }

    static func planWeek(meals: [PlannedMeal], date: String) throws -> MealPlanWeek {
        try call(Week(meals: meals, date: date)) { try MealPlanBridge.shared.planWeek(json: $0) }
    }

    static func openLeftovers(meals: [PlannedMeal], date: String) throws -> [MealLeftover] {
        try call(Week(meals: meals, date: date)) { try MealPlanBridge.shared.openLeftovers(json: $0) }
    }

    static func leftoverRest(meals: [PlannedMeal], mealId: String) throws -> Double {
        try call(Rest(meals: meals, mealId: mealId)) { try MealPlanBridge.shared.leftoverRest(json: $0) }
    }

    static func copyWeek(
        meals: [PlannedMeal], from: String, to: String, ids: [String]
    ) throws -> [PlannedMealUpsert] {
        try call(Copy(meals: meals, from: from, to: to, ids: ids)) {
            try MealPlanBridge.shared.copyWeek(json: $0)
        }
    }

    static func openPlannedMeals(
        meals: [PlannedMeal], date: String, loggedMealIds: [String] = []
    ) throws -> OpenPlannedMeals {
        try call(Open(meals: meals, date: date, loggedMealIds: loggedMealIds)) {
            try MealPlanBridge.shared.openPlannedMeals(json: $0)
        }
    }

    /// Nil for a keyword, whose calories the user has to give.
    static func plannedEntry(_ meal: PlannedMeal) throws -> PlannedEntryDraft? {
        try call(meal) { try MealPlanBridge.shared.plannedEntry(json: $0) }
    }

    static func cookingRows(from: String, to: String, meals: [PlannedMeal]) throws -> [MealCookingRow] {
        try call(Cooking(from: from, to: to, meals: meals)) { try MealPlanBridge.shared.cookingRows(json: $0) }
    }

    static func shoppingNeeds(_ input: ShoppingPlanInput) throws -> [ShoppingListNeed] {
        try call(input) { try MealPlanBridge.shared.shoppingNeeds(json: $0) }
    }

    static func rebuildShoppingList(
        _ input: ShoppingPlanInput, today: String, items: [ShoppingItem], ids: [String]
    ) throws -> ShoppingListChanges {
        let rebuild = Rebuild(
            from: input.from, to: input.to, meals: input.meals, foods: input.foods, recipes: input.recipes,
            prefs: input.prefs, today: today, items: items, ids: ids
        )
        return try call(rebuild) { try MealPlanBridge.shared.rebuildShoppingList(json: $0) }
    }

    static func groupShoppingItems(_ items: [ShoppingItem]) throws -> [ShoppingListSection] {
        try call(items) { try MealPlanBridge.shared.groupShoppingItems(json: $0) }
    }

    static func shoppingAmount(amount: Double?, unit: String?, count: Double?) throws -> ShoppingAmountParts {
        try call(Amount(amount: amount, unit: unit, count: count)) {
            try MealPlanBridge.shared.shoppingAmount(json: $0)
        }
    }

    /// Nil when there is nothing to add.
    static func ownShoppingItem(text: String, id: String, prefs: [ShoppingPref]) throws -> ShoppingItem? {
        try call(Own(text: text, id: id, prefs: prefs)) { try MealPlanBridge.shared.ownShoppingItem(json: $0) }
    }

    static func planBalance(
        meals: [PlannedMeal], date: String, foods: [ShoppingFood], recipes: [ShoppingRecipe]
    ) throws -> PlanBalanceResult {
        try call(Balance(meals: meals, date: date, foods: foods, recipes: recipes)) {
            try MealPlanBridge.shared.planBalance(json: $0)
        }
    }

    static func emptySlots(
        meals: [PlannedMeal], date: String, today: String, mealTypes: [String]
    ) throws -> [PlanSlot] {
        try call(Slots(meals: meals, date: date, today: today, mealTypes: mealTypes)) {
            try MealPlanBridge.shared.emptySlots(json: $0)
        }
    }

    static func fillCandidates(
        today: String, items: [FillPoolItem], history: [FillHistoryEntry]
    ) throws -> [FillCandidate] {
        try call(Candidates(today: today, items: items, history: history)) {
            try MealPlanBridge.shared.fillCandidates(json: $0)
        }
    }

    static func suggestFill(_ input: FillInput) throws -> [FillPick] {
        try call(input) { try MealPlanBridge.shared.suggestFill(json: $0) }
    }

    static func fillDrafts(_ picks: [FillPick]) throws -> [PlannedMealUpsert] {
        try call(picks) { try MealPlanBridge.shared.fillDrafts(json: $0) }
    }

    private static func call<Output: Decodable>(
        _ input: some Encodable,
        _ rule: (String) throws -> String
    ) throws -> Output {
        let data = try JSONEncoder().encode(input)
        let result = try rule(String(decoding: data, as: UTF8.self))
        return try JSONDecoder().decode(Output.self, from: Data(result.utf8))
    }
}
