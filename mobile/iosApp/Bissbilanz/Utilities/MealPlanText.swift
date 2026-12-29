import Foundation

/// What a new or swapped planned meal is planned for.
struct PlanRequest: Identifiable, Equatable {
    let id = UUID()
    var date: String
    var mealType: String
    /// The planned meal whose dish is swapped; nil plans a new one.
    var swapMealId: String?
}

struct MealPlanRow: Identifiable, Equatable {
    enum Content: Equatable {
        case meal(PlannedMeal, caption: String)
        case empty
    }

    let id: String
    let mealType: String
    /// The meal type is written on the first row of its group only.
    let showsMealType: Bool
    let content: Content
}

struct MealPlanDaySection: Identifiable, Equatable {
    let date: String
    let calories: Double
    let rows: [MealPlanRow]

    var id: String { date }
}

/// The wording and order of the week, without any view.
enum MealPlanText {
    static let defaultSlots = ["Breakfast", "Lunch", "Dinner"]

    static func weekday(_ isoDate: String) -> String {
        guard let date = DateFormatting.date(from: isoDate) else { return isoDate }
        return date.formatted(.dateTime.weekday(.abbreviated).locale(LedgerDateFormat.locale))
            .trimmingCharacters(in: CharacterSet(charactersIn: "."))
    }

    static func dayMonth(_ isoDate: String) -> String {
        guard let date = DateFormatting.date(from: isoDate) else { return isoDate }
        return date.formatted(.dateTime.day().month(.abbreviated).locale(LedgerDateFormat.locale))
    }

    /// "Fri 1 Jan"
    static func day(_ isoDate: String) -> String {
        "\(weekday(isoDate)) \(dayMonth(isoDate))"
    }

    /// "8 Jun to 14 Jun", one day alone when both are the same.
    static func range(from: String, to: String) -> String {
        from == to ? dayMonth(from) : L10n.mealPlanRange(from: dayMonth(from), to: dayMonth(to))
    }

    static func weekEyebrow(_ week: MealPlanWeek) -> String {
        L10n.mealPlanWeekEyebrow(week.isoWeek, from: dayMonth(week.start), to: dayMonth(week.end))
    }

    static func servings(_ value: Double) -> String {
        MacroFormat.servings(value)
    }

    static func isSameMealType(_ lhs: String, _ rhs: String) -> Bool {
        MealGrouping.canonicalKey(lhs) == MealGrouping.canonicalKey(rhs)
    }

    /// The position of a meal type in the user's order; unknown ones come last.
    static func rank(_ mealType: String, in order: [String]) -> Int {
        order.firstIndex { isSameMealType($0, mealType) } ?? order.count
    }

    static func sorted(_ meals: [PlannedMeal], mealOrder: [String]) -> [PlannedMeal] {
        meals.sorted { lhs, rhs in
            let left = rank(lhs.mealType, in: mealOrder)
            let right = rank(rhs.mealType, in: mealOrder)
            if left != right { return left < right }
            let leftType = MealGrouping.canonicalKey(lhs.mealType)
            let rightType = MealGrouping.canonicalKey(rhs.mealType)
            if leftType != rightType { return leftType < rightType }
            return (lhs.createdAt ?? "", lhs.id) < (rhs.createdAt ?? "", rhs.id)
        }
    }

    /// The second line of a row. `rest` is what the meal leaves over, `leftoverDay`
    /// the day of the meal whose leftovers it eats.
    static func caption(_ meal: PlannedMeal, rest: Double, leftoverDay: String?) -> String {
        var parts: [String] = []
        if abs(meal.servings - 1) > 0.001 { parts.append(L10n.mealPlanServings(servings(meal.servings))) }
        if meal.people > 1 { parts.append(L10n.mealPlanForPeople(meal.people)) }
        if let cooked = meal.cookedServings, cooked > meal.servings * Double(meal.people) + 0.001 {
            parts.append(L10n.mealPlanCooks(servings(cooked)))
        }
        if rest > 0 { parts.append(L10n.mealPlanLeftOver(servings(rest))) }
        if meal.leftoverOfId != nil, let leftoverDay {
            parts.append(L10n.mealPlanLeftoversFrom(weekday(leftoverDay)))
        }
        if meal.quickName != nil, meal.quickCalories != nil { parts.append(L10n.mealPlanEstimated) }
        if meal.logged { parts.append(L10n.mealPlanLogged) }
        return parts.joined(separator: ", ")
    }

    /// The days of the week `week` with their rows. `meals` also holds the weeks
    /// around it, where leftovers come from.
    static func sections(
        week: MealPlanWeek, meals: [PlannedMeal], today: String, mealOrder: [String]
    ) -> [MealPlanDaySection] {
        let byId = Dictionary(meals.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        return week.days.map { day in
            let planned = meals.filter { $0.date == day.date }
            var slots = planned.map(\.mealType)
            if day.date >= today {
                for slot in defaultSlots where !slots.contains(where: { isSameMealType($0, slot) }) {
                    slots.append(slot)
                }
            }
            let types = slots
                .map { MealGrouping.canonicalKey($0) }
                .reduce(into: [String]()) { if !$0.contains($1) { $0.append($1) } }
                .sorted { (rank($0, in: mealOrder), $0) < (rank($1, in: mealOrder), $1) }
            var rows: [MealPlanRow] = []
            for type in types {
                let ofType = sorted(planned.filter { isSameMealType($0.mealType, type) }, mealOrder: mealOrder)
                if ofType.isEmpty {
                    rows.append(MealPlanRow(
                        id: "\(day.date)-\(type)", mealType: type, showsMealType: true, content: .empty
                    ))
                }
                for (index, meal) in ofType.enumerated() {
                    let text = caption(
                        meal,
                        rest: rest(meal, meals: meals),
                        leftoverDay: meal.leftoverOfId.flatMap { byId[$0]?.date }
                    )
                    rows.append(MealPlanRow(
                        id: meal.id, mealType: meal.mealType, showsMealType: index == 0,
                        content: .meal(meal, caption: text)
                    ))
                }
            }
            return MealPlanDaySection(date: day.date, calories: day.calories, rows: rows)
        }
    }

    static func rest(_ meal: PlannedMeal, meals: [PlannedMeal]) -> Double {
        guard meal.cookedServings != nil, meal.leftoverOfId == nil else { return 0 }
        return (try? MealPlanRules.leftoverRest(meals: meals, mealId: meal.id)) ?? 0
    }

    /// Servings eaten of what a meal cooks: its own and those of its leftovers.
    static func eaten(of meal: PlannedMeal, servings: Double, people: Int, meals: [PlannedMeal]) -> Double {
        meals.filter { $0.leftoverOfId == meal.id }
            .reduce(servings * Double(people)) { $0 + $1.servings * Double($1.people) }
    }

    /// Calories the planned meals still open hold, against what is left of the day.
    static func thenLeft(left: Int, planned: Double) -> Int {
        left - CaloriesLeft.whole(planned)
    }
}
