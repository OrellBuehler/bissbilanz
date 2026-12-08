@testable import Bissbilanz
import Foundation
import Testing

@Suite("Today's big number")
struct TodayHeroTests {
    @Test("Whole kcal round half up like the web's Math.round")
    func wholeKcalRoundsHalfUp() {
        #expect(CaloriesLeft.whole(1234.4) == 1234)
        #expect(CaloriesLeft.whole(1234.5) == 1235)
        #expect(CaloriesLeft.whole(2000.4) == 2000)
        #expect(CaloriesLeft.whole(0) == 0)
        #expect(CaloriesLeft.whole(-0.5) == 0)
        #expect(CaloriesLeft.whole(-1.5) == -1)
        #expect(CaloriesLeft.whole(-1.6) == -2)
        #expect(CaloriesLeft.whole(.nan) == 0)
        #expect(CaloriesLeft.whole(.infinity) == 0)
    }

    @Test("Only the three known spellings pick a figure")
    func storedFigureIsMatchedExactly() {
        #expect(TodayHeroFigure(stored: "remaining") == .remaining)
        #expect(TodayHeroFigure(stored: "eaten") == .eaten)
        #expect(TodayHeroFigure(stored: "budget") == .budget)
        #expect(TodayHeroFigure(stored: nil) == .remaining)
        #expect(TodayHeroFigure(stored: "") == .remaining)
        #expect(TodayHeroFigure(stored: "Eaten") == .remaining)
        #expect(TodayHeroFigure(stored: "zz_future") == .remaining)
    }

    @Test("The rounded difference the old headline showed is gone")
    func figureComesFromRoundedEatenAndGoal() {
        let hero = TodayHero.resolve(mode: nil, eaten: 1234.5, goal: 2000, activityBonus: 0)
        #expect(hero.figure == 765)
        #expect(hero.leftCaption == TodayHero.Caption(kind: .eaten, value: 1235))

        let onGoal = TodayHero.resolve(mode: "remaining", eaten: 2000.4, goal: 2000, activityBonus: 0)
        #expect(onGoal.over == false)
        #expect(onGoal.label == .left)
        #expect(onGoal.figure == 0)
    }
}

@Suite("Calories left on the widgets and the watch")
struct WidgetCaloriesLeftTests {
    private func snapshot(calories: Double, goal: Double) -> WidgetSnapshot {
        WidgetSnapshot(
            date: "2026-06-10",
            localeCode: "en",
            calories: calories,
            protein: 96,
            carbs: 152,
            fat: 48,
            fiber: 21,
            calorieGoal: goal,
            proteinGoal: 150,
            carbGoal: 250,
            fatGoal: 70,
            fiberGoal: 30,
            meals: [],
            latestWeightKg: nil,
            latestWeightDate: nil,
            favorites: [],
            generatedAt: Date(timeIntervalSince1970: 1_781_000_000)
        )
    }

    @Test("Half a kcal below the next one reads as Today reads it")
    func halfKcalMatchesToday() {
        let day = snapshot(calories: 1234.5, goal: 2000)
        let today = TodayHero.resolve(mode: nil, eaten: 1234.5, goal: 2000, activityBonus: 0)
        let widget = WidgetCaloriesLeft(day)

        #expect(day.caloriesLeft.left == 765)
        #expect(!day.caloriesLeft.isOver)
        #expect(widget.figure(day.strings) == "\(today.figure)")
        #expect(widget.figure(day.strings) == "765")
        #expect(!widget.isOver)
        #expect(widget.meta(day.strings) == "1235 / 2000 kcal")
        #expect(day.complicationSignature.hasPrefix("2026-06-10|en|765|left|"))
    }

    @Test("A fraction over the goal that rounds onto it is 0 left, not over")
    func fractionOverGoalIsNotOver() {
        let day = snapshot(calories: 2000.4, goal: 2000)
        let widget = WidgetCaloriesLeft(day)

        #expect(day.caloriesLeft.left == 0)
        #expect(!day.caloriesLeft.isOver)
        #expect(widget.figure(day.strings) == "0")
        #expect(!widget.isOver)
        #expect(widget.unit(day.strings) == day.strings.kcalLeft)
        #expect(day.complicationSignature.hasPrefix("2026-06-10|en|0|left|"))

        let over = snapshot(calories: 2000.5, goal: 2000)
        #expect(WidgetCaloriesLeft(over).isOver)
        #expect(WidgetCaloriesLeft(over).figure(over.strings) == "1")
        #expect(over.complicationSignature.hasPrefix("2026-06-10|en|1|over|"))
    }

    @Test("A goal that rounds to 0 is no goal")
    func goalUnderHalfIsNone() {
        let day = snapshot(calories: 812, goal: 0.4)
        #expect(!day.caloriesLeft.hasGoal)
        #expect(!day.caloriesLeft.isOver)
        #expect(WidgetCaloriesLeft(day).figure(day.strings) == "–")
    }
}
