import Foundation
import Observation
import SwiftData

/// The plan as it would be with the picks, beside what it is now.
struct FillSummary: Equatable {
    let calories: Double
    let protein: Double
    let changes: [PlanBalanceRow]
    let days: Int
}

/// The suggestion of "Fill the gaps": nothing is planned until it is accepted.
@MainActor
@Observable
final class FillGapsModel {
    static let rulesKey = "meal_plan_fill_rules"

    let weekStart: String
    private(set) var isLoading = true
    private(set) var week: MealPlanWeek?
    private(set) var mealTypes = WidgetSnapshotWriter.standardMealTypes
    private(set) var slots: [PlanSlot] = []
    private(set) var picks: [FillPick] = []
    private(set) var candidates: [FillCandidate] = []
    private(set) var summary: FillSummary?
    private(set) var rules: FillRules

    private var meals: [PlannedMeal] = []
    private var sources = PlanSourceLoader.Sources()
    private var calorieGoal: Double?
    private var seed = 0
    private var skip: [String: [String]] = [:]
    private var ids: [String] = []
    private var generation = 0
    private var context: ModelContext?
    private let defaults: UserDefaults

    init(weekStart: String, defaults: UserDefaults = .standard) {
        self.weekStart = weekStart
        self.defaults = defaults
        rules = Self.storedRules(defaults)
    }

    static func storedRules(_ defaults: UserDefaults = .standard) -> FillRules {
        var rules = defaults.data(forKey: rulesKey)
            .flatMap { LocalStoreCoding.decode(FillRules.self, from: $0) } ?? FillRules()
        if rules.mealTypes.isEmpty { rules.mealTypes = FillRules().mealTypes }
        return rules
    }

    /// The stored rules with only the meals the user still has.
    static func rules(_ defaults: UserDefaults = .standard, among mealTypes: [String]) -> FillRules {
        var rules = storedRules(defaults)
        let known = mealTypes.filter { type in
            rules.mealTypes.contains { MealPlanText.isSameMealType($0, type) }
        }
        rules.mealTypes = known.isEmpty ? FillRules().mealTypes : known
        return rules
    }

    static func hasGaps(in meals: [PlannedMeal], weekStart: String, mealTypes: [String]) -> Bool {
        let types = rules(among: mealTypes).mealTypes
        let slots = try? MealPlanRules.emptySlots(
            meals: named(meals, mealTypes: types), date: weekStart, today: DateFormatting.today, mealTypes: types
        )
        return !(slots ?? []).isEmpty
    }

    /// The planned meals leftovers may come from, and the week's own.
    static func planned(_ repository: MealPlanRepository, weekStart: String) -> [PlannedMeal] {
        repository.meals(
            from: MealPlanRepository.shifted(weekStart, by: -3),
            to: MealPlanRepository.shifted(weekStart, by: 6)
        )
    }

    /// `meals` with the meal types spelled as the user's, which the rules compare exactly.
    static func named(_ meals: [PlannedMeal], mealTypes: [String]) -> [PlannedMeal] {
        meals.map { meal in
            var meal = meal
            meal.mealType = name(meal.mealType, among: mealTypes)
            return meal
        }
    }

    static func name(_ mealType: String, among mealTypes: [String]) -> String {
        mealTypes.first { MealPlanText.isSameMealType($0, mealType) } ?? mealType
    }

    var leftoverDays: [String: String] {
        Dictionary(
            meals.map { ($0.id, $0.date) } + picks.map { ($0.id, $0.date) },
            uniquingKeysWith: { first, _ in first }
        )
    }

    func load(
        context: ModelContext,
        repository: MealPlanRepository,
        foods: FoodRepository,
        recipes: RecipeRepository,
        calorieGoal: Double?
    ) async {
        self.context = context
        self.calorieGoal = calorieGoal
        let types = WidgetSnapshotWriter.mealTypes(context: context)
        mealTypes = types
        rules = Self.rules(defaults, among: types)
        meals = Self.named(Self.planned(repository, weekStart: weekStart), mealTypes: types)
        let today = DateFormatting.today
        let data = await FillReader.read(
            container: context.container, from: DateFormatting.isoDay(daysBefore: 89), to: today
        )
        var history = data.history
        for index in history.indices {
            history[index].mealType = Self.name(history[index].mealType, among: types)
        }
        do {
            candidates = try MealPlanRules.fillCandidates(today: today, items: data.items, history: history)
        } catch {
            report(error)
        }
        let keys = candidates.map(\.key) + meals.compactMap {
            BudgetSuggestions.key(foodId: $0.foodId, recipeId: $0.recipeId)
        }
        sources = await PlanSourceLoader.load(
            foodIds: keys.compactMap { Self.id(of: $0, kind: "food:") },
            recipeIds: keys.compactMap { Self.id(of: $0, kind: "recipe:") },
            foods: foods,
            recipes: recipes
        )
        guard !Task.isCancelled else { return }
        await suggest()
        isLoading = false
    }

    func setRules(_ rules: FillRules) async {
        var rules = rules
        if rules.mealTypes.isEmpty { rules.mealTypes = self.rules.mealTypes }
        rules.mealTypes.sort { MealPlanText.rank($0, in: mealTypes) < MealPlanText.rank($1, in: mealTypes) }
        self.rules = rules
        // A meal this device does not know now, such as one not logged for long, stays stored.
        var stored = rules
        stored.mealTypes += Self.storedRules(defaults).mealTypes.filter { type in
            !mealTypes.contains { MealPlanText.isSameMealType($0, type) }
        }
        defaults.set(LocalStoreCoding.encode(stored), forKey: Self.rulesKey)
        await suggest()
    }

    func swap(_ pick: FillPick) async {
        skip[PlanSlot(date: pick.date, mealType: pick.mealType).id, default: []].append(pick.key ?? "")
        await suggest()
    }

    func shuffle() async {
        seed = Int.random(in: 1 ... Int(Int32.max))
        skip = [:]
        await suggest()
    }

    /// Plans the picks in their order, so a leftover's cook is there before it.
    func accept(into repository: MealPlanRepository) throws {
        for draft in try MealPlanRules.fillDrafts(picks) {
            repository.add(draft)
        }
    }

    private static func id(of key: String, kind: String) -> String? {
        key.hasPrefix(kind) ? String(key.dropFirst(kind.count)) : nil
    }

    private func suggest() async {
        let today = DateFormatting.today
        generation += 1
        let current = generation
        do {
            let week = try MealPlanRules.planWeek(meals: meals, date: weekStart)
            let slots = try MealPlanRules.emptySlots(
                meals: meals, date: weekStart, today: today, mealTypes: rules.mealTypes
            )
            while ids.count < slots.count {
                ids.append(UUID().uuidString.lowercased())
            }
            let input = FillInput(
                date: weekStart, today: today, meals: meals, candidates: candidates, foods: sources.foods,
                recipes: sources.recipes, rules: rules, calorieGoal: calorieGoal, seed: seed, skip: skip, ids: ids
            )
            let picks = try await Task.detached(priority: .userInitiated) {
                try MealPlanRules.suggestFill(input)
            }.value
            // A later change of the rules or a swap has its own answer coming.
            guard current == generation else { return }
            self.week = week
            self.slots = slots
            self.picks = picks
            summary = try summarize()
        } catch {
            report(error)
        }
    }

    private func summarize() throws -> FillSummary? {
        guard let context, !picks.isEmpty else { return nil }
        let added = try MealPlanRules.fillDrafts(picks).map { draft in
            PlanStore.describing(
                PlannedMeal(
                    id: draft.id, date: draft.date, mealType: draft.mealType, foodId: draft.foodId,
                    recipeId: draft.recipeId, servings: draft.servings, people: draft.people, name: "",
                    logged: false
                ),
                in: context
            )
        }
        let all = meals + added
        guard let average = try MealPlanRules.planWeek(meals: all, date: weekStart).average else { return nil }
        let before = try MealPlanRules.planBalance(
            meals: meals, date: weekStart, foods: sources.foods, recipes: sources.recipes
        )
        let after = try MealPlanRules.planBalance(
            meals: all, date: weekStart, foods: sources.foods, recipes: sources.recipes
        )
        return FillSummary(
            calories: average.calories, protein: average.protein,
            changes: BalanceText.changes(from: before, to: after), days: after.days
        )
    }

    private func report(_ error: Error) {
        ErrorReporter.capture(error, context: ["operation": "FillGapsModel"])
    }
}
