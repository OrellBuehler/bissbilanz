@testable import Bissbilanz
import Foundation
import Testing

/// The training rules with a Swift port against the cases the web and Kotlin suites assert too.
@Suite("Shared training fixtures")
struct SharedTrainingFixtureTests {
    private static let start = WorkoutInstant.millis("2026-03-02T17:00:00.000Z")

    @Test("The running workout matches the shared fixtures")
    func workoutSession() throws {
        let workouts = try Self.workouts()
        let failures = try SharedFixtures.check("workout-session") { fixtureCase in
            switch fixtureCase.fn {
            case "workoutSession": try Self.workout(fixtureCase.input, workouts: workouts)
            case "prefill": try Self.prefill(fixtureCase.input)
            default: throw SharedFixtureError.malformed("no Swift harness for fn \(fixtureCase.fn)")
            }
        }
        #expect(failures.isEmpty, "\(failures.joined(separator: "\n"))")
    }

    @Test("Effort matches the shared fixtures")
    func effort() throws {
        let failures = try SharedFixtures.check("training-effort") { fixtureCase in
            let input = fixtureCase.input
            let scale = EffortScale(stored: input["scale"] as? String)
            switch fixtureCase.fn {
            case "effortFromInput":
                return SharedFixtures.orNull(WorkoutEffort.fromInput(SharedFixtures.number(input["value"]) ?? .nan, scale: scale))
            case "effortLabel":
                return WorkoutEffort.label(SharedFixtures.number(input["effort"]) ?? .nan, scale: scale)
            default:
                throw SharedFixtureError.malformed("no Swift harness for fn \(fixtureCase.fn)")
            }
        }
        #expect(failures.isEmpty, "\(failures.joined(separator: "\n"))")
    }

    @Test("Cardio minutes and calories, worked out in Kotlin, match the shared fixtures")
    func cardio() throws {
        let failures = try SharedFixtures.check("training-cardio") { fixtureCase in
            let result = try TrainingResults.computed(for: Self.cardioSession(fixtureCase.input))
            switch fixtureCase.fn {
            case "cardioMinutes":
                return try result.doc.cardio.map(Self.json) ?? NSNull()
            case "sessionEnergy":
                guard let kcal = result.netKcal, let met = result.doc.energy?.met else { return NSNull() }
                return ["netKcal": Double(kcal), "met": met]
            default:
                throw SharedFixtureError.malformed("no Swift harness for fn \(fixtureCase.fn)")
            }
        }
        #expect(failures.isEmpty, "\(failures.joined(separator: "\n"))")
    }

    // MARK: - Harness

    private static func cardioSession(_ input: [String: Any]) throws -> TrainingSession {
        let items = try (input["items"] as? [[String: Any]] ?? []).enumerated().map { index, raw in
            let exerciseId = raw["exerciseId"] as? String ?? ""
            let sets = try (raw["sets"] as? [[String: Any]] ?? []).map(cardioSet)
            return TrainingItem(
                id: "\(index)", exerciseId: exerciseId, name: exerciseId, mode: raw["mode"] as? String ?? "",
                perSide: false, restSec: 0, sets: sets
            )
        }
        var doc = TrainingSessionDoc(activity: input["activity"] as? String ?? "", items: items)
        doc.distanceM = SharedFixtures.number(input["distanceM"])
        doc.workoutEffort = SharedFixtures.number(input["workoutEffort"])
        doc.bodyWeightKg = SharedFixtures.number(input["bodyWeightKg"])
        return TrainingSession(
            id: "w", date: "2026-03-02", startedAt: WorkoutInstant.string(start),
            endedAt: SharedFixtures.number(input["minutes"]).map { WorkoutInstant.string(at($0 * 60)) }, doc: doc
        )
    }

    private static func cardioSet(_ raw: [String: Any]) throws -> TrainingSet {
        TrainingSet(
            id: "s", kind: TrainingValue.Kind.work, target: TrainingSetTarget(intensity: raw["intensity"] as? String),
            actual: TrainingSetActual(
                seconds: SharedFixtures.number(raw["seconds"]).map { Int($0) }, meters: SharedFixtures.number(raw["meters"])
            ),
            status: raw["status"] as? String ?? ""
        )
    }

    private static func workouts() throws -> [String: [TrainingItem]] {
        let raw = try SharedFixtures.root("workout-session")["workouts"] as? [String: Any] ?? [:]
        return try raw.mapValues { try SharedFixtures.decode([TrainingItem].self, from: $0) }
    }

    private static func workout(_ input: [String: Any], workouts: [String: [TrainingItem]]) throws -> Any {
        guard let name = input["workout"] as? String, let items = workouts[name],
              let steps = input["steps"] as? [[String: Any]]
        else { throw SharedFixtureError.malformed("a case without a workout or steps") }
        var state = WorkoutState(
            id: "w", date: "2026-03-02", startedAt: WorkoutInstant.string(start),
            doc: TrainingSessionDoc(activity: TrainingValue.strength, items: items)
        )
        var now = start
        for step in steps {
            guard let seconds = SharedFixtures.number(step["at"]), let raw = step["event"] as? [String: Any] else {
                throw SharedFixtureError.malformed("a step without a time or an event")
            }
            now = at(seconds)
            state = state.apply(try event(raw), at: now)
        }
        if let seconds = SharedFixtures.number(input["now"]) { now = at(seconds) }
        return try view(state.settled(at: now), at: now)
    }

    private static func view(_ state: WorkoutState, at now: Int64) throws -> [String: Any] {
        var view: [String: Any] = [:]
        view["phase"] = state.phase(at: now).rawValue
        view["next"] = state.nextSetId ?? NSNull()
        view["rev"] = state.doc.rev
        view["endedAt"] = seconds(state.endedAt)
        view["picked"] = state.pickedItemId ?? NSNull()
        view["rest"] = state.rest.map {
            ["setId": $0.setId, "startedAt": seconds($0.startedAt), "endsAt": seconds($0.endsAt)] as [String: Any]
        } ?? NSNull()
        view["hold"] = state.hold.map {
            [
                "setId": $0.setId,
                "side": $0.side?.rawValue ?? NSNull(),
                "startedAt": seconds($0.startedAt),
                "endsAt": seconds($0.endsAt),
            ] as [String: Any]
        } ?? NSNull()
        view["leftDone"] = state.leftDone.map { ["setId": $0.setId, "seconds": $0.seconds] as [String: Any] } ?? NSNull()
        view["effortAskedFor"] = state.effortAskedFor ?? NSNull()
        view["suggestedEnd"] = seconds(state.suggestedEnd)
        view["unanswered"] = state.unansweredEffort(.last)
        view["items"] = try state.doc.items.map { item -> [String: Any] in
            var row = try json(item)
            row["sets"] = item.sets.map(\.id)
            return row
        }
        var sets: [String: Any] = [:]
        for set in state.doc.items.flatMap(\.sets) {
            var row = try json(set)
            if let actual = set.actual { row.merge(try json(actual)) { _, new in new } }
            row["startedAt"] = seconds(set.startedAt)
            row["doneAt"] = seconds(set.doneAt)
            sets[set.id] = row
        }
        view["sets"] = sets
        return view
    }

    private static func event(_ raw: [String: Any]) throws -> WorkoutEvent {
        func text(_ key: String) -> String {
            raw[key] as? String ?? ""
        }
        func field(_ name: String) throws -> WorkoutField {
            guard let field = WorkoutField(rawValue: name) else { throw SharedFixtureError.malformed("no set field \(name)") }
            return field
        }
        func item() throws -> TrainingItem {
            try SharedFixtures.decode(TrainingItem.self, from: raw["item"] ?? NSNull())
        }
        func whole(_ key: String) -> Int {
            (raw[key] as? NSNumber)?.intValue ?? 0
        }
        switch text("type") {
        case "done":
            return .done(
                setId: text("setId"),
                needsWeight: raw["needsWeight"] as? Bool ?? false,
                effortPrompt: EffortPrompt(stored: raw["effortPrompt"] as? String),
                remote: raw["remote"] as? Bool ?? false
            )
        case "adjust":
            return try .adjust(
                setId: text("setId"), field: field(text("field")), delta: SharedFixtures.number(raw["delta"]) ?? 0,
                signed: raw["signed"] as? Bool ?? false
            )
        case "edit":
            var values: [WorkoutField: Double?] = [:]
            for (key, value) in raw["patch"] as? [String: Any] ?? [:] {
                values[try field(key)] = .some(SharedFixtures.number(value))
            }
            return .edit(setId: text("setId"), values: values)
        case "skipSet": return .skipSet(setId: text("setId"))
        case "skipItem": return .skipItem(itemId: text("itemId"))
        case "undo": return .undo(setId: text("setId"))
        case "addSet": return .addSet(itemId: text("itemId"), setId: text("setId"), kind: raw["kind"] as? String)
        case "removeSet": return .removeSet(setId: text("setId"))
        case "addItem": return try .addItem(item())
        case "removeItem": return .removeItem(itemId: text("itemId"))
        case "moveItem": return .moveItem(itemId: text("itemId"), toIndex: whole("toIndex"))
        case "swapItem": return try .swapItem(itemId: text("itemId"), item: item())
        case "setGroup": return .setGroup(itemId: text("itemId"), group: raw["group"] as? String)
        case "configureItem":
            if raw["restSec"] != nil { return .setRest(itemId: text("itemId"), restSec: whole("restSec")) }
            if raw["note"] != nil { return .setNote(itemId: text("itemId"), note: raw["note"] as? String) }
            return .setWeightStep(itemId: text("itemId"), kg: SharedFixtures.number(raw["weightStepKg"]))
        case "pick": return .pick(itemId: text("itemId"))
        case "extendRest": return .extendRest(seconds: whole("seconds"))
        case "skipRest": return .skipRest
        case "startHold": return .startHold(setId: text("setId"))
        case "stopHold": return .stopHold
        case "effort": return .effort(setId: text("setId"), value: SharedFixtures.number(raw["value"]))
        case "finish": return .finish(at: SharedFixtures.number(raw["at"]).map { WorkoutInstant.string(at($0)) })
        default: throw SharedFixtureError.malformed("no Swift event for \(text("type"))")
        }
    }

    private static func prefill(_ input: [String: Any]) throws -> Any {
        let last = try (input["last"] as? [[String: Any]] ?? []).map {
            try SharedFixtures.decode(WorkoutLastSet.self, from: $0)
        }
        let values = WorkoutPrefill(
            index: (input["index"] as? NSNumber)?.intValue ?? 0,
            kind: input["kind"] as? String ?? "",
            range: (input["range"] as? [NSNumber])?.map(\.intValue),
            plannedKg: SharedFixtures.number(input["plannedKg"]),
            plannedSeconds: (input["plannedSeconds"] as? NSNumber)?.intValue,
            suggestedKg: SharedFixtures.number(input["suggestedKg"]),
            last: last
        ).values
        return [
            "kg": SharedFixtures.orNull(values.kg),
            "reps": SharedFixtures.orNull(values.reps.map(Double.init)),
            "seconds": SharedFixtures.orNull(values.seconds.map(Double.init)),
        ] as [String: Any]
    }

    private static func at(_ seconds: Double) -> Int64 {
        start + Int64(seconds * 1000)
    }

    private static func seconds(_ iso: String?) -> Any {
        guard let iso else { return NSNull() }
        return Double(WorkoutInstant.millis(iso) - start) / 1000
    }

    private static func json(_ value: some Encodable) throws -> [String: Any] {
        try JSONSerialization.jsonObject(with: JSONEncoder().encode(value)) as? [String: Any] ?? [:]
    }
}
