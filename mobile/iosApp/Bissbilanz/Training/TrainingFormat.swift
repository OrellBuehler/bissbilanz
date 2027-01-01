import Foundation

/// How the training screens write weights, sets, times and distances. The same texts as
/// Android's `TrainingFormat.kt`.
enum TrainingFormat {
    private static let minutesAsHours = 90
    private static let namesShown = 3

    static let equipmentIds = ["barbell", "dumbbell", "machine", "cable", "bodyweight", "kettlebell", "band", "other"]

    /// At most two decimals, whole numbers bare.
    static func number(_ value: Double) -> String {
        MacroFormat.editable((value * 100).rounded() / 100)
    }

    /// "1:05", "1:02:05".
    static func clock(_ seconds: Int) -> String {
        let total = max(0, seconds)
        let minutes = total % 3600 / 60
        let rest = String(format: "%02d", total % 60)
        guard total >= 3600 else { return "\(minutes):\(rest)" }
        return "\(total / 3600):\(String(format: "%02d", minutes)):\(rest)"
    }

    /// The time of day of an instant the server wrote.
    static func time(_ iso: String) -> String {
        DateFormatting.timeString(from: WorkoutInstant.date(iso))
    }

    static func duration(minutes: Int) -> String {
        minutes < minutesAsHours
            ? L10n.trainingMinutes("\(minutes)")
            : L10n.trainingHoursMinutes(minutes / 60, minutes % 60)
    }

    static func distance(meters: Double) -> String {
        "\(number(meters / 1000)) km"
    }

    /// "80 kg", or "+10 kg" and "−15 kg" where the weight is extra.
    static func weight(_ kg: Double, isExtra: Bool) -> String {
        guard isExtra else { return "\(number(kg)) kg" }
        return "\(kg > 0 ? "+" : "−")\(number(abs(kg))) kg"
    }

    private static func withoutWeight(_ actual: TrainingSetActual, mode: String) -> String {
        let seconds = actual.seconds ?? 0
        switch mode {
        case TrainingValue.Mode.cardio:
            let minutes = L10n.trainingMinutes("\(Int((Double(seconds) / 60).rounded()))")
            guard let meters = actual.meters, meters > 0 else { return minutes }
            return "\(minutes) · \(distance(meters: meters))"
        case TrainingValue.Mode.seconds:
            guard let right = actual.secondsRight, right != seconds else { return clock(seconds) }
            return "\(clock(seconds)) / \(clock(right))"
        default:
            return "\(actual.reps ?? 0)"
        }
    }

    /// Sets in one line, the weight once for neighbours that share it: "80 kg × 8, 8, 7",
    /// "+10 kg × 6", "0:30", "20 min · 4.2 km".
    static func sets(_ sets: [TrainingSetActual], mode: String, isExtra: Bool = false) -> String {
        var groups: [(kg: Double?, values: [String])] = []
        for actual in sets {
            let kg = isExtra && actual.kg == 0 ? nil : actual.kg
            let value = withoutWeight(actual, mode: mode)
            if let last = groups.last, last.kg == kg {
                groups[groups.count - 1].values.append(value)
            } else {
                groups.append((kg, [value]))
            }
        }
        return groups.map { group in
            let text = group.values.joined(separator: ", ")
            if let kg = group.kg { return "\(weight(kg, isExtra: isExtra)) × \(text)" }
            return mode == TrainingValue.Mode.reps ? L10n.trainingReps(text) : text
        }
        .joined(separator: " · ")
    }

    /// The name of a workout: its own, else that of its activity.
    static func title(of session: TrainingSession, library: TrainingLibrary) -> String {
        if let name = session.doc.name { return name }
        if session.isStrength { return L10n.trainingWorkout }
        return library.name(of: session.doc.activity, fallback: session.doc.activity)
    }

    /// "Bench press, Row, Squat +2".
    static func exerciseNames(_ items: [TrainingItem], library: TrainingLibrary) -> String {
        var names: [String] = []
        for item in items {
            let name = library.name(of: item)
            if !names.contains(name) { names.append(name) }
        }
        let more = names.count - namesShown
        return names.prefix(namesShown).joined(separator: ", ") + (more > 0 ? " +\(more)" : "")
    }

    /// What a workout was, in one line: its exercises, or how far it went.
    static func summary(of session: TrainingSession, library: TrainingLibrary) -> String? {
        guard session.isStrength else {
            return session.doc.distanceM.flatMap { $0 > 0 ? distance(meters: $0) : nil }
        }
        let names = exerciseNames(session.doc.items, library: library)
        return names.isEmpty ? "\(L10n.trainingExerciseCount(0)) · \(L10n.trainingSetCount(0))" : names
    }

    /// "Set 3", "Warm-up 1".
    static func setLabel(_ set: TrainingSet, in item: TrainingItem) -> String {
        "\(set.isWarmup ? L10n.trainingWarmup : L10n.trainingSet) \(position(of: set, in: item).number)"
    }

    /// Which one of the sets of its kind it is, and how many of them there are.
    static func position(of set: TrainingSet, in item: TrainingItem) -> (number: Int, count: Int) {
        let sameKind = item.sets.filter { $0.kind == set.kind }
        return ((sameKind.firstIndex { $0.id == set.id } ?? 0) + 1, sameKind.count)
    }

    static func effort(_ effort: Double, scale: EffortScale) -> String {
        let label = WorkoutEffort.label(effort, scale: scale)
        return scale == .rpe ? "\(L10n.trainingRpe) \(label)" : "\(L10n.trainingRepsLeft): \(label)"
    }

    static func equipment(_ id: String) -> String {
        switch id {
        case "barbell": L10n.trainingEquipmentBarbell
        case "dumbbell": L10n.trainingEquipmentDumbbell
        case "machine": L10n.trainingEquipmentMachine
        case "cable": L10n.trainingEquipmentCable
        case "bodyweight": L10n.trainingEquipmentBodyweight
        case "kettlebell": L10n.trainingEquipmentKettlebell
        case "band": L10n.trainingEquipmentBand
        default: L10n.trainingEquipmentOther
        }
    }
}

extension TrainingLibrary {
    func name(of item: TrainingItem) -> String {
        name(of: item.exerciseId, fallback: item.name)
    }

    /// The weight of this exercise is extra and optional (bodyweight, bands).
    func hasExtraWeight(_ item: TrainingItem) -> Bool {
        self[item.exerciseId]?.info.extraWeight ?? false
    }
}

/// What a number field reports while it is typed.
enum TypedNumber: Equatable {
    case empty
    case value(Double)
    /// Not a number yet, or one no workout can have.
    case invalid

    /// The largest amount the server stores for a weight; the other fields hold less.
    static let maxKg = 2000.0

    init(_ text: String, isSigned: Bool = false, largest: Double = TypedNumber.maxKg) {
        let trimmed = text.trimmingCharacters(in: .whitespaces)
        guard !trimmed.isEmpty else {
            self = .empty
            return
        }
        let plain = trimmed.replacingOccurrences(of: "−", with: "-")
        guard let value = Double.parseUserInput(plain), value.isFinite, value <= largest,
              value >= (isSigned ? -largest / 2 : 0)
        else {
            self = .invalid
            return
        }
        self = .value(value)
    }
}

/// The times of a workout as its form shows them.
enum WorkoutTimes {
    /// An end before the start is on the next day; longer than this it is taken for a slip.
    private static let longest: TimeInterval = 12 * 60 * 60

    /// Times nobody touched keep their seconds. nil when the end cannot be right.
    static func resolve(
        _ session: TrainingSession, day: Date, start: Date, end: Date, calendar: Calendar = .current
    ) -> (startedAt: String, endedAt: String)? {
        func clock(_ date: Date) -> String {
            DateFormatting.clockTime(from: date, calendar: calendar)
        }
        func instant(_ time: Date, on day: Date) -> Date {
            let parts = calendar.dateComponents([.hour, .minute], from: time)
            return DateFormatting.replacingClock(of: day, hour: parts.hour, minute: parts.minute, calendar: calendar)
        }
        let oldEnd = session.endedAt ?? session.suggestedEnd
        let sameStart = DateFormatting.isoDay(of: day, calendar: calendar) == session.date
            && clock(start) == clock(WorkoutInstant.date(session.startedAt))
        if sameStart, clock(end) == clock(WorkoutInstant.date(oldEnd)) { return (session.startedAt, oldEnd) }

        let startedAt = sameStart ? WorkoutInstant.date(session.startedAt) : instant(start, on: day)
        let isNextDay = instant(end, on: day) < instant(start, on: day)
        let endDay = isNextDay ? calendar.date(byAdding: .day, value: 1, to: day) ?? day : day
        let endedAt = max(startedAt, instant(end, on: endDay))
        guard endedAt.timeIntervalSince(startedAt) <= longest else { return nil }
        return (WorkoutInstant.string(startedAt), WorkoutInstant.string(endedAt))
    }
}
