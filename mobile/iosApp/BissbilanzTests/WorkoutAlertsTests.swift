@testable import Bissbilanz
import Foundation
import Testing

/// What the lock screen is to say about a running workout, and when.
@Suite("Workout alerts")
struct WorkoutAlertsTests {
    private static let start = WorkoutInstant.millis("2026-03-02T17:00:00.000Z")
    private static let second: Int64 = 1000

    private static func workout(_ items: [TrainingItem]) -> WorkoutState {
        .new(at: start, date: "2026-03-02", bodyWeightKg: nil, items: items)
    }

    private static func item(
        _ id: String, mode: String = TrainingValue.Mode.reps, perSide: Bool = false, sets: Int = 2
    ) -> TrainingItem {
        TrainingItem(
            id: id, exerciseId: id, name: id, mode: mode, perSide: perSide, restSec: 90,
            sets: (1 ... sets).map { number in
                TrainingSet(
                    id: "\(id)\(number)", kind: TrainingValue.Kind.work,
                    actual: mode == TrainingValue.Mode.reps
                        ? TrainingSetActual(kg: 80, reps: 8) : TrainingSetActual(seconds: 40),
                    status: TrainingValue.Status.open
                )
            }
        )
    }

    @Test("Nothing is told while nothing runs")
    func quiet() {
        #expect(Self.workout([]).alerts(at: Self.start).isEmpty)
        #expect(Self.workout([Self.item("squat")]).alerts(at: Self.start).isEmpty)
    }

    @Test("The end of a rest names the next set")
    func rest() {
        let resting = Self.workout([Self.item("squat")]).apply(.done(setId: "squat1"), at: Self.start)
        let alerts = resting.alerts(at: Self.start)
        #expect(alerts.map(\.kind) == [.rest])
        #expect(alerts.first?.at == Self.start + 90 * Self.second)
        #expect(alerts.first?.text == "squat · \(L10n.trainingSetOf(2, 2))")
        #expect(resting.alerts(at: Self.start + 90 * Self.second).isEmpty)

        let longer = resting.apply(.extendRest(seconds: 30), at: Self.start)
        #expect(longer.alerts(at: Self.start).first?.at == Self.start + 120 * Self.second)
        #expect(resting.apply(.skipRest, at: Self.start).alerts(at: Self.start).isEmpty)
    }

    @Test("A timed set is told, and the rest after it")
    func hold() {
        let plank = Self.item("plank", mode: TrainingValue.Mode.seconds)
        let held = Self.workout([plank]).apply(.startHold(setId: "plank1"), at: Self.start)
        let alerts = held.alerts(at: Self.start + Self.second)
        #expect(alerts.map(\.kind) == [.hold, .rest])
        #expect(alerts.map(\.at) == [Self.start + 40 * Self.second, Self.start + 130 * Self.second])
        #expect(alerts.first?.text == "plank · \(L10n.trainingSetOf(1, 2))")
        #expect(alerts.last?.text == "plank · \(L10n.trainingSetOf(2, 2))")
    }

    @Test("There is no rest after the left side, nor after the last set")
    func holdWithoutRest() {
        let side = Self.item("side", mode: TrainingValue.Mode.seconds, perSide: true)
        let left = Self.workout([side]).apply(.startHold(setId: "side1"), at: Self.start)
        #expect(left.alerts(at: Self.start).map(\.kind) == [.hold])

        let last = Self.item("plank", mode: TrainingValue.Mode.seconds, sets: 1)
        let held = Self.workout([last]).apply(.startHold(setId: "plank1"), at: Self.start)
        #expect(held.alerts(at: Self.start).map(\.kind) == [.hold])
    }
}
