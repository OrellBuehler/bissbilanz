@testable import Bissbilanz
import Foundation
import Testing

/// The same cases as the web's `tests/training/session.test.ts` and Kotlin's
/// `TrainingSessionsTest`.
@Suite("Training sessions")
struct TrainingSessionsTests {
    private static let bench = TrainingExerciseInfo(
        id: "bench-press", name: "Bench press", equipment: "barbell", mode: TrainingValue.Mode.reps,
        restSec: 120, weightStepKg: 2.5
    )
    private static let benchSets = [
        set("w1", kind: TrainingValue.Kind.warmup, kg: 40, reps: 10), set("a1"), set("a2", reps: 7),
    ]
    private static let benchDay = session("s1", [item("i1", "bench-press", benchSets)])

    private static func set(
        _ id: String, kind: String = TrainingValue.Kind.work, status: String = TrainingValue.Status.done,
        kg: Double = 80, reps: Int = 8
    ) -> TrainingSet {
        let done = status == TrainingValue.Status.done
        return TrainingSet(
            id: id, kind: kind, actual: done ? TrainingSetActual(kg: kg, reps: reps) : nil, status: status,
            doneAt: done ? "2026-03-02T17:05:00.000Z" : nil
        )
    }

    private static func item(_ id: String, _ exerciseId: String, _ sets: [TrainingSet]) -> TrainingItem {
        TrainingItem(
            id: id, exerciseId: exerciseId, name: exerciseId, mode: TrainingValue.Mode.reps, perSide: false,
            restSec: 90, sets: sets
        )
    }

    private static func session(
        _ id: String, _ items: [TrainingItem], activity: String = TrainingValue.strength
    ) -> TrainingSession {
        TrainingSession(
            id: id, date: "2026-03-02", startedAt: "2026-03-02T17:00:00.000Z", endedAt: "2026-03-02T18:00:00.000Z",
            doc: TrainingSessionDoc(activity: activity, items: items)
        )
    }

    private static func library(_ own: [TrainingExercise] = [], language: String = "de") async throws -> TrainingLibrary {
        try TrainingLibrary(catalog: await TrainingAssets.shared.catalog(), own: own, language: language)
    }

    @Test("A new exercise starts with the usual sets, a known one with those of last time")
    func newItems() async throws {
        let rules = try await TrainingAssets.shared.catalog().rules
        let fresh = TrainingItem.new(Self.bench, last: nil, rules: rules)
        #expect(fresh.sets.count == rules.defaults.sets)
        #expect(fresh.sets.first?.actual == TrainingSetActual(reps: rules.defaults.reps.first))
        #expect(Set(fresh.sets.map(\.id)).count == fresh.sets.count)

        let known = TrainingItem.new(Self.bench, last: Self.benchDay.lastSets(of: "bench-press"), rules: rules)
        #expect(known.sets.map(\.kind) == Self.benchSets.map(\.kind))
        #expect(known.sets.map(\.actual) == Self.benchSets.map(\.actual))
        #expect(known.sets.allSatisfy { $0.isOpen && $0.doneAt == nil })

        let rowing = TrainingExerciseInfo(id: "rowing-machine", name: "Rowing", mode: TrainingValue.Mode.cardio)
        let cardio = TrainingItem.new(rowing, last: nil, rules: rules)
        #expect(cardio.sets.count == 1)
        #expect(cardio.sets.first?.actual == nil)
    }

    @Test("An exercise keeps its rest, weight step and note from last time")
    func carriesSettings() async throws {
        let rules = try await TrainingAssets.shared.catalog().rules
        let fresh = TrainingItem.new(Self.bench, last: nil, rules: rules)
        #expect(fresh.restSec == 120)
        #expect(fresh.weightStepKg == nil)
        #expect(fresh.note == nil)

        var done = Self.item("i1", "bench-press", Self.benchSets)
        done.weightStepKg = 1.25
        done.note = "Bank Loch 4"
        let known = TrainingItem.new(
            Self.bench, last: Self.session("s", [done]).lastSets(of: "bench-press"), rules: rules
        )
        #expect(known.restSec == 90)
        #expect(known.weightStepKg == 1.25)
        #expect(known.note == "Bank Loch 4")
    }

    @Test("One tap on the weight adds the chosen step, else that of the exercise")
    func weightSteps() {
        var item = Self.item("i1", "bench-press", [])
        var bench = Self.bench
        bench.weightStepKg = 5
        #expect(item.weightStep(bench) == 5)
        #expect(item.weightStep(nil) == 2.5)
        item.weightStepKg = 1
        #expect(item.weightStep(bench) == 1)
    }

    @Test("Last time only counts finished workouts and done sets")
    func lastTime() {
        var running = Self.benchDay
        running.endedAt = nil
        #expect(running.lastSets(of: "bench-press") == nil)
        #expect(Self.benchDay.lastSets(of: "squat") == nil)
        let skipped = Self.item("i", "bench-press", [Self.set("a", status: TrainingValue.Status.skipped)])
        #expect(Self.session("s", [skipped]).lastSets(of: "bench-press") == nil)
    }

    @Test("Repeating keeps the open sets, rests, notes and supersets, not the skipped sets")
    func repeating() async throws {
        var first = Self.item("i1", "barbell-bench-press", [
            Self.set("a"), Self.set("b", status: TrainingValue.Status.open),
            Self.set("c", status: TrainingValue.Status.open), Self.set("d", status: TrainingValue.Status.skipped),
        ])
        first.restSec = 200
        first.note = "Bank flach"
        first.group = "g"
        var second = Self.item("i2", "gone", [Self.set("e")])
        second.name = "An old one"
        second.group = "g"

        let last = Self.benchDay.lastSets(of: "bench-press")
        let items = try Self.session("s", [first, second]).itemsToRepeat(
            library: await Self.library(), lastTimes: last.map { ["barbell-bench-press": $0] } ?? [:]
        )

        #expect(items.count == 2)
        #expect(items[0].sets.map { $0.actual?.reps } == [8, 7, 7])
        #expect(items[0].restSec == 200)
        #expect(items[0].note == "Bank flach")
        #expect(items[0].group != nil && items[0].group != "g")
        #expect(items[0].group == items[1].group)
        #expect(items[1].name == "An old one")
    }

    @Test("Every set of exercises is offered once, every exercise is recent once")
    func distinct() {
        let other = Self.session("s2", [Self.item("x", "squat", [Self.set("y")])])
        let run = Self.session("s3", [], activity: "running")
        let again = Self.session("old", Self.benchDay.doc.items)
        #expect([Self.benchDay, run, other, again].distinctWorkouts.map(\.id) == ["s1", "s2"])
        #expect([Self.benchDay, run, other, again].recentExerciseIds == ["bench-press", "running", "squat"])
    }

    @Test("A run gets its end from its minutes")
    func cardioEntry() {
        let run = TrainingCardioEntry(
            activity: "running", date: "2026-03-02", startedAt: "2026-03-02T17:00:00.000Z", minutes: 30, distanceM: 5000
        ).session()
        #expect(run.endedAt == "2026-03-02T17:30:00.000Z")
        #expect(run.durationMinutes == 30)
        #expect(!run.isStrength)
    }

    @Test("Changing a run keeps what the form does not show")
    func cardioEdit() {
        var entry = TrainingCardioEntry(
            activity: "running", date: "2026-03-02", startedAt: "2026-03-02T17:00:12.000Z", minutes: 30, distanceM: 5000
        )
        var known = entry.session()
        known.endedAt = "2026-03-02T17:30:31.000Z"
        known.netKcal = 321
        known.doc.name = "Evening run"
        entry.notes = "Windy"

        let edited = entry.session(changing: known)
        #expect(edited.endedAt == known.endedAt)
        #expect(edited.netKcal == 321)
        #expect(edited.doc.name == "Evening run")
        #expect(edited.doc.notes == "Windy")
        #expect(edited.doc.rev == known.doc.rev + 1)
        entry.minutes = 45
        #expect(entry.session(changing: known).endedAt == "2026-03-02T17:45:12.000Z")
    }

    @Test("Editing a past workout keeps its end; one without an end gets that of its last set")
    func editing() {
        let edited = Self.benchDay.applying([.edit(setId: "a2", values: [.reps: 9])])
        #expect(edited.endedAt == Self.benchDay.endedAt)
        #expect(edited.doneSets.map { $0.actual?.reps } == [10, 8, 9])
        var quiet = Self.benchDay
        quiet.endedAt = nil
        #expect(quiet.applying([]).endedAt == "2026-03-02T17:05:00.000Z")
    }

    @Test("A set taken back in a past workout keeps its values and can be counted again")
    func takingBack() {
        let skipped = Self.benchDay.applying([.undo(setId: "a2"), .skipSet(setId: "a2")])
        #expect(skipped.doneSets.map { $0.actual?.reps } == [10, 8])
        let events: [WorkoutEvent] = [
            .undo(setId: "a2"), .edit(setId: "a2", values: [.reps: 6]), .done(setId: "a2", needsWeight: true),
        ]
        let counted = events.reduce(skipped) { $0.applying([$1]) }
        #expect(counted.doneSets.map { $0.actual?.reps } == [10, 8, 6])
        #expect(counted.doneSets.map { $0.actual?.kg } == Self.benchDay.doneSets.map { $0.actual?.kg })
    }

    @Test("A set counts only with its repetitions")
    func countable() {
        let item = Self.item("i1", "bench-press", Self.benchSets)
        #expect(item.canBeDone(Self.set("a1")))
        #expect(!item.canBeDone(Self.set("a1", status: TrainingValue.Status.skipped)))
    }

    @Test("A set counts only with its weight where the exercise is done with one")
    func countableWithWeight() {
        let item = Self.item("i1", "bench-press", Self.benchSets)
        var set = Self.set("a1")
        #expect(item.canBeDone(set, needsWeight: true))
        set.actual?.kg = nil
        #expect(item.canBeDone(set))
        #expect(!item.canBeDone(set, needsWeight: true))
    }

    @Test("A past workout is entered with its exercises, whose sets count at once")
    func enteringPast() async throws {
        let rules = try await TrainingAssets.shared.catalog().rules
        let past = TrainingSession.past(
            date: "2026-03-01", startedAt: "2026-03-01T17:00:00.000Z", endedAt: "2026-03-01T18:00:00.000Z",
            bodyWeightKg: 80
        )
        #expect(past.isStrength)
        #expect(past.durationMinutes == 60)
        #expect(past.doc.bodyWeightKg == 80)

        let item = TrainingItem.new(Self.bench, last: Self.benchDay.lastSets(of: "bench-press"), rules: rules)
        let entered = past.applying(item.addedToPast(needsWeight: true))
        #expect(entered.endedAt == past.endedAt)
        #expect(entered.doneSets.map(\.actual) == Self.benchSets.map(\.actual))
        #expect(entered.doneSets.allSatisfy { $0.doneAt == past.endedAt })

        // Without a last time the weight is missing, so nothing counts yet.
        let fresh = TrainingItem.new(Self.bench, last: nil, rules: rules)
        #expect(past.applying(fresh.addedToPast(needsWeight: true)).doneSets.isEmpty)
        let added = try #require(entered.doc.items.first)
        #expect(entered.applying(added.removedFromPast).doc.items.isEmpty)
    }

    @Test("Removing an exercise of a past workout takes its done sets along and ends its superset")
    func removingFromPast() {
        var first = Self.item("i1", "bench-press", Self.benchSets)
        first.group = "g"
        var second = Self.item("i2", "row", [Self.set("b1")])
        second.group = "g"

        let left = Self.session("s", [first, second]).applying(first.removedFromPast)

        #expect(left.doc.items.map(\.id) == ["i2"])
        #expect(left.doc.items.first?.group == nil)
        #expect(left.doneSets.map(\.id) == ["b1"])
    }

    @Test("A workout that ended just now has the day it started on")
    func startDay() {
        var form = CardioForm(activity: "running", minutes: 2 * 24 * 60, day: AppClock.now)
        #expect(form.startDay == DateFormatting.isoDay(daysBefore: 2))
        form.time = AppClock.now
        #expect(form.startDay == DateFormatting.today)
    }

    @Test("Search finds names in both languages, own exercises first")
    func search() async throws {
        let own = TrainingExercise(
            id: "own-1", name: "Bankdrücken eng", archived: false,
            doc: TrainingExerciseDoc(
                equipment: "barbell", mode: TrainingValue.Mode.reps, perSide: false, contributions: ["chest": 1],
                alsoInvolved: [], weightStepKg: 1.25
            )
        )
        let library = try await Self.library([own])
        #expect(library.exercises.first?.id == "own-1")
        #expect(library["own-1"]?.info.weightStepKg == 1.25)
        #expect(library["own-1"]?.info.needsWeight == true)
        #expect(library["farmers-carry"]?.info.needsWeight == false)
        #expect(library["farmers-carry"]?.info.extraWeight == false)
        #expect(library["plank"]?.info.extraWeight == true)
        #expect(library.exercises.matching("bankdrucken e").first?.id == "own-1")
        #expect(library.exercises.matching("back squat").first?.id == "barbell-back-squat")
        #expect(library.exercises.matching("zzzz").isEmpty)
        #expect(library.exercises.matching("").count == library.exercises.count)
        #expect(library["running"]?.info.name == "Laufen")
        #expect(library.name(of: "unknown", fallback: "fallback") == "fallback")
        #expect(library.muscleNames(["quads", "quads-rectus"]) == library.muscleName("quads"))
    }

    @Test("Every exercise has instructions and the stored texts are complete")
    func assets() async throws {
        let catalog = try await TrainingAssets.shared.catalog()
        let howTo = try await TrainingAssets.shared.howTo()
        #expect(catalog.exercises.allSatisfy { howTo[$0.id] != nil })
        #expect(TrainingIntensity.allCases.allSatisfy { catalog.rules.cardio.ratings[$0.rawValue] != nil })
        #expect(TrainingIntensity.allCases.allSatisfy { intensity in
            catalog.rules.cardio.ratings[intensity.rawValue].map(catalog.rules.intensity(ofRating:)) == intensity
        })
    }

    @Test("A document keeps its values through JSON, and one without the optional fields can be read")
    func coding() throws {
        let data = try JSONEncoder().encode(Self.benchDay)
        #expect(try JSONDecoder().decode(TrainingSession.self, from: data) == Self.benchDay)
        #expect(WorkoutInstant.string(WorkoutInstant.millis("2026-03-02T17:00:00Z")) == "2026-03-02T17:00:00.000Z")
        #expect(WorkoutInstant.millis("2026-03-02T17:00:00.250Z") - WorkoutInstant.millis("2026-03-02T17:00:00Z") == 250)
    }

    @Test("A time stays the same millisecond when it is written and read again")
    func instants() {
        let start = WorkoutInstant.millis("2026-12-26T23:11:05Z")
        let moved = (start ..< start + 1000).filter { WorkoutInstant.millis(WorkoutInstant.string($0)) != $0 }
        #expect(moved.isEmpty)
        #expect(WorkoutInstant.string(start + 448) == "2026-12-26T23:11:05.448Z")
    }
}
