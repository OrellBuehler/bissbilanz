@testable import Bissbilanz
import Foundation
import Testing

/// How the training screens write sets and times, and what their number fields take.
@Suite("Training format")
struct TrainingFormatTests {
    private typealias Mode = TrainingValue.Mode

    @Test("Neighbours with the same weight share it")
    func setsInOneLine() {
        let sets = [
            TrainingSetActual(kg: 80, reps: 8), TrainingSetActual(kg: 80, reps: 7), TrainingSetActual(kg: 75, reps: 8),
        ]
        #expect(TrainingFormat.sets(sets, mode: Mode.reps) == "80 kg × 8, 7 · 75 kg × 8")
        let free = [TrainingSetActual(reps: 12), TrainingSetActual(reps: 10)]
        #expect(TrainingFormat.sets(free, mode: Mode.reps) == L10n.trainingReps("12, 10"))
    }

    @Test("Extra weight has a sign, and none is left out")
    func extraWeight() {
        func text(_ kg: Double) -> String {
            TrainingFormat.sets([TrainingSetActual(kg: kg, reps: 6)], mode: Mode.reps, isExtra: true)
        }
        #expect(text(10) == "+10 kg × 6")
        #expect(text(-15) == "−15 kg × 6")
        #expect(text(0) == L10n.trainingReps("6"))
    }

    @Test("Holds and cardio show their time")
    func timedSets() {
        func text(_ actual: TrainingSetActual, _ mode: String) -> String {
            TrainingFormat.sets([actual], mode: mode)
        }
        #expect(text(TrainingSetActual(seconds: 45), Mode.seconds) == "0:45")
        #expect(text(TrainingSetActual(seconds: 45, secondsRight: 40), Mode.seconds) == "0:45 / 0:40")
        #expect(text(TrainingSetActual(seconds: 45, secondsRight: 45), Mode.seconds) == "0:45")
        #expect(text(TrainingSetActual(seconds: 1200), Mode.cardio) == L10n.trainingMinutes("20"))
        #expect(text(TrainingSetActual(seconds: 1200, meters: 4000), Mode.cardio) == "\(L10n.trainingMinutes("20")) · 4 km")
    }

    @Test("Clock and duration")
    func times() {
        #expect(TrainingFormat.clock(65) == "1:05")
        #expect(TrainingFormat.clock(3725) == "1:02:05")
        #expect(TrainingFormat.clock(-3) == "0:00")
        #expect(TrainingFormat.duration(minutes: 89) == L10n.trainingMinutes("89"))
        #expect(TrainingFormat.duration(minutes: 95) == L10n.trainingHoursMinutes(1, 35))
    }

    @Test("Every kind of equipment has a name of its own, an unknown one reads as other")
    func equipment() {
        let names = TrainingFormat.equipmentIds.map { TrainingFormat.equipment($0) }
        #expect(Set(names).count == names.count)
        #expect(TrainingFormat.equipment("sled") == TrainingFormat.equipment("other"))
    }

    @Test("Main muscles and helpers are listed apart, a part never beside its whole")
    func muscles() async throws {
        let library = try TrainingLibrary(catalog: await TrainingAssets.shared.catalog(), own: [], language: "en")
        let part = try #require(library.catalog.muscles.first { $0.parent != nil })
        let whole = try #require(part.parent)
        #expect(library.muscleNames([whole, part.id]) == library.muscleName(whole))

        let press = try #require(library["barbell-bench-press"])
        let main = library.muscleNames(of: press, main: true)
        let helpers = library.muscleNames(of: press, main: false)
        #expect(main.contains(library.muscleName("chest")))
        #expect(!helpers.contains(library.muscleName("chest")))
        #expect(!helpers.isEmpty)
    }

    @Test("A number field takes what a workout can hold")
    func typedNumbers() {
        #expect(TypedNumber(" ") == .empty)
        #expect(TypedNumber("82.5") == .value(82.5))
        #expect(TypedNumber("82,5") == .value(82.5))
        #expect(TypedNumber("−15", isSigned: true) == .value(-15))
        for text in ["-", "abc", "-5", "20000", "nan", "inf"] {
            #expect(TypedNumber(text) == .invalid, "\(text)")
        }
        #expect(TypedNumber("-1001", isSigned: true) == .invalid)
        #expect(TypedNumber("1001", largest: 1000) == .invalid)
    }
}

@Suite("Times of a workout")
struct WorkoutTimesTests {
    private static let calendar: Calendar = {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "Europe/Zurich") ?? .gmt
        return calendar
    }()

    /// 18:00:12 to 19:00:47 in Zurich.
    private static let session = TrainingSession(
        id: "s", date: "2026-03-02", startedAt: "2026-03-02T17:00:12.000Z", endedAt: "2026-03-02T18:00:47.000Z",
        doc: TrainingSessionDoc(activity: TrainingValue.strength, items: [])
    )

    private static func at(_ day: Int, _ hour: Int, _ minute: Int) -> Date {
        calendar.date(from: DateComponents(year: 2026, month: 3, day: day, hour: hour, minute: minute)) ?? .distantPast
    }

    private static func resolve(day: Int = 2, start: Date, end: Date) -> [String]? {
        WorkoutTimes.resolve(session, day: at(day, 12, 0), start: start, end: end, calendar: calendar)
            .map { [$0.startedAt, $0.endedAt] }
    }

    @Test("Times nobody touched keep their seconds")
    func untouched() {
        #expect(Self.resolve(start: Self.at(2, 18, 0), end: Self.at(2, 19, 0)) == [
            "2026-03-02T17:00:12.000Z", "2026-03-02T18:00:47.000Z",
        ])
        #expect(Self.resolve(start: Self.at(2, 18, 0), end: Self.at(2, 19, 30)) == [
            "2026-03-02T17:00:12.000Z", "2026-03-02T18:30:00.000Z",
        ])
    }

    @Test("Another day moves both times")
    func otherDay() {
        #expect(Self.resolve(day: 1, start: Self.at(2, 18, 0), end: Self.at(2, 19, 0)) == [
            "2026-03-01T17:00:00.000Z", "2026-03-01T18:00:00.000Z",
        ])
    }

    @Test("An end before the start is on the next day, unless that is a slip")
    func overMidnight() {
        #expect(Self.resolve(start: Self.at(2, 23, 0), end: Self.at(2, 0, 30)) == [
            "2026-03-02T22:00:00.000Z", "2026-03-02T23:30:00.000Z",
        ])
        #expect(Self.resolve(start: Self.at(2, 18, 0), end: Self.at(2, 17, 0)) == nil)
    }
}
