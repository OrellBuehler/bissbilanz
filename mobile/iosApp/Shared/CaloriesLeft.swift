import Foundation

/// Calories left in the order Today takes them (`TodayHero`): eaten and goal
/// rounded half up first, then left = goal − eaten and over = eaten > goal on
/// those whole numbers, so the widgets, the watch and its complications never
/// differ from Today by a kcal or on "over". A goal that rounds to 0 is none.
struct CaloriesLeft: Equatable, Sendable {
    let eaten: Int
    let goal: Int

    init(eaten: Double, goal: Double) {
        self.eaten = Self.whole(eaten)
        self.goal = Self.whole(goal)
    }

    var hasGoal: Bool {
        goal > 0
    }

    var left: Int {
        goal - eaten
    }

    var isOver: Bool {
        hasGoal && eaten > goal
    }

    /// Half up, as the web's `Math.round`: 1234.5 is 1235 and -0.5 is 0. A
    /// value that is not a number counts as 0.
    static func whole(_ value: Double) -> Int {
        guard value.isFinite else { return 0 }
        let down = value.rounded(.down)
        return Int(value - down >= 0.5 ? down + 1 : down)
    }
}

extension WidgetSnapshot {
    var caloriesLeft: CaloriesLeft {
        CaloriesLeft(eaten: calories, goal: calorieGoal)
    }
}
