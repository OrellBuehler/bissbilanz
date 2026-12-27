import Foundation
import SwiftData

/// SwiftData access to the meal plan and shopping documents, shared by their
/// repositories, the entry log, the sync queue's remapping and the migrator.
@MainActor
enum PlanStore {
    enum Kind: String {
        case meal
        case item
        case pref
    }

    // MARK: - Meals

    static func meals(in context: ModelContext) -> [PlannedMeal] {
        sorted(decode(PlannedMeal.self, rows(.meal, in: context)))
    }

    static func meals(from: String, to: String, in context: ModelContext) -> [PlannedMeal] {
        let kind = Kind.meal.rawValue
        let descriptor = FetchDescriptor<LocalPlanDocument>(
            predicate: #Predicate { $0.kind == kind && $0.date >= from && $0.date <= to }
        )
        return sorted(decode(PlannedMeal.self, (try? context.fetch(descriptor)) ?? []))
    }

    static func meal(id: String, in context: ModelContext) -> PlannedMeal? {
        row(.meal, key: id, in: context).flatMap { LocalStoreCoding.decode(PlannedMeal.self, from: $0.jsonData) }
    }

    static func put(_ meal: PlannedMeal, in context: ModelContext) {
        put(.meal, key: meal.id, date: meal.date, data: LocalStoreCoding.encode(meal), in: context)
    }

    static func setLogged(_ logged: Bool, mealId: String, in context: ModelContext) {
        guard var meal = meal(id: mealId, in: context), meal.logged != logged else { return }
        meal.logged = logged
        put(meal, in: context)
    }

    /// Rewrites planned meals pointing at a food or recipe that got a new id.
    static func remapSource(from oldId: String, to newId: String, in context: ModelContext) {
        for var meal in meals(in: context) where meal.foodId == oldId || meal.recipeId == oldId {
            if meal.foodId == oldId { meal.foodId = newId }
            if meal.recipeId == oldId { meal.recipeId = newId }
            put(meal, in: context)
        }
    }

    /// `meal` with the name, nutrition and picture of its source as this device has it,
    /// which is what the server would answer. A source that is not cached keeps what
    /// the meal already says.
    static func describing(_ meal: PlannedMeal, in context: ModelContext) -> PlannedMeal {
        var meal = meal
        if let foodId = meal.foodId {
            guard let food = LocalRemap.foodRow(id: foodId, in: context)?.toFood() else { return meal }
            meal.name = food.name
            meal.brand = food.brand
            meal.calories = food.calories
            meal.protein = food.protein
            meal.carbs = food.carbs
            meal.fat = food.fat
            meal.fiber = food.fiber
            meal.servingSize = food.servingSize
            meal.servingUnit = food.servingUnit
            meal.recipeServings = nil
            meal.imageUrl = food.imageUrl
            meal.rating = food.rating
        } else if let recipeId = meal.recipeId {
            guard let recipe = LocalRemap.recipeRow(id: recipeId, in: context)?.toRecipe() else { return meal }
            meal.name = recipe.name
            meal.brand = nil
            meal.calories = recipe.caloriesPerServing
            meal.protein = recipe.protein.map { $0 / recipe.perServingDivisor }
            meal.carbs = recipe.carbs.map { $0 / recipe.perServingDivisor }
            meal.fat = recipe.fat.map { $0 / recipe.perServingDivisor }
            meal.fiber = recipe.fiber.map { $0 / recipe.perServingDivisor }
            meal.servingSize = nil
            meal.servingUnit = nil
            meal.recipeServings = recipe.totalServings
            meal.imageUrl = recipe.imageUrl
            meal.rating = recipe.rating
        } else {
            meal.name = meal.quickName ?? ""
            meal.brand = nil
            meal.calories = meal.quickCalories
            meal.protein = meal.quickProtein
            meal.carbs = meal.quickCarbs
            meal.fat = meal.quickFat
            meal.fiber = meal.quickFiber
            meal.servingSize = nil
            meal.servingUnit = nil
            meal.recipeServings = nil
            meal.imageUrl = nil
            meal.rating = nil
        }
        return meal
    }

    private static func sorted(_ meals: [PlannedMeal]) -> [PlannedMeal] {
        meals.sorted { lhs, rhs in
            (lhs.date, lhs.createdAt ?? "", lhs.id) < (rhs.date, rhs.createdAt ?? "", rhs.id)
        }
    }

    // MARK: - Shopping

    static func items(in context: ModelContext) -> [ShoppingItem] {
        decode(ShoppingItem.self, rows(.item, in: context)).sorted { lhs, rhs in
            (lhs.name.lowercased(), lhs.id) < (rhs.name.lowercased(), rhs.id)
        }
    }

    static func item(id: String, in context: ModelContext) -> ShoppingItem? {
        row(.item, key: id, in: context).flatMap { LocalStoreCoding.decode(ShoppingItem.self, from: $0.jsonData) }
    }

    static func put(_ item: ShoppingItem, in context: ModelContext) {
        put(.item, key: item.id, date: "", data: LocalStoreCoding.encode(item), in: context)
    }

    static func prefs(in context: ModelContext) -> [ShoppingPref] {
        decode(ShoppingPref.self, rows(.pref, in: context)).sorted { $0.key < $1.key }
    }

    static func pref(key: String, in context: ModelContext) -> ShoppingPref? {
        row(.pref, key: key, in: context).flatMap { LocalStoreCoding.decode(ShoppingPref.self, from: $0.jsonData) }
    }

    static func put(_ pref: ShoppingPref, in context: ModelContext) {
        put(.pref, key: pref.key, date: "", data: LocalStoreCoding.encode(pref), in: context)
    }

    // MARK: - Documents

    static func delete(_ kind: Kind, key: String, in context: ModelContext) {
        if let row = row(kind, key: key, in: context) {
            context.delete(row)
        }
    }

    private static func put(_ kind: Kind, key: String, date: String, data: Data, in context: ModelContext) {
        if let row = row(kind, key: key, in: context) {
            row.update(date: date, jsonData: data)
        } else {
            context.insert(LocalPlanDocument(kind: kind.rawValue, key: key, date: date, jsonData: data))
        }
    }

    private static func rows(_ kind: Kind, in context: ModelContext) -> [LocalPlanDocument] {
        let raw = kind.rawValue
        let descriptor = FetchDescriptor<LocalPlanDocument>(predicate: #Predicate { $0.kind == raw })
        return (try? context.fetch(descriptor)) ?? []
    }

    private static func row(_ kind: Kind, key: String, in context: ModelContext) -> LocalPlanDocument? {
        let raw = kind.rawValue
        var descriptor = FetchDescriptor<LocalPlanDocument>(
            predicate: #Predicate { $0.kind == raw && $0.key == key }
        )
        descriptor.fetchLimit = 1
        return (try? context.fetch(descriptor))?.first
    }

    private static func decode<T: Decodable>(_ type: T.Type, _ rows: [LocalPlanDocument]) -> [T] {
        rows.compactMap { LocalStoreCoding.decode(type, from: $0.jsonData) }
    }
}
