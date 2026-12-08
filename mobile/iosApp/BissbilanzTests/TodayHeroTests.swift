@testable import Bissbilanz
import Foundation
import Testing

@Suite("Today's big number")
struct TodayHeroTests {
    @Test("Whole kcal round half up like the web's Math.round")
    func wholeKcalRoundsHalfUp() {
        #expect(TodayHero.wholeKcal(1234.4) == 1234)
        #expect(TodayHero.wholeKcal(1234.5) == 1235)
        #expect(TodayHero.wholeKcal(2000.4) == 2000)
        #expect(TodayHero.wholeKcal(0) == 0)
        #expect(TodayHero.wholeKcal(-0.5) == 0)
        #expect(TodayHero.wholeKcal(-1.5) == -1)
        #expect(TodayHero.wholeKcal(-1.6) == -2)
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
