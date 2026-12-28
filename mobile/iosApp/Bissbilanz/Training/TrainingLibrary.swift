import Foundation

/// What the logging needs to know of an exercise, from the catalogue or an own one.
struct TrainingExerciseInfo: Equatable, Sendable {
    private static let weighted: Set<String> = ["barbell", "dumbbell", "kettlebell", "machine", "cable"]

    let id: String
    let name: String
    var equipment = "other"
    let mode: String
    var perSide = false
    var restSec = 0
    var weightStepKg = 0.0
    var own = false

    /// The set cannot be closed without one.
    var needsWeight: Bool {
        mode == TrainingValue.Mode.reps && Self.weighted.contains(equipment)
    }

    /// A weight comes on top and may be negative (bodyweight, bands), not the load itself.
    var extraWeight: Bool {
        !Self.weighted.contains(equipment)
    }
}

/// One exercise or activity a screen can name, search and add.
struct TrainingEntry: Identifiable, Equatable, Sendable {
    static let mainShare = 1.0
    static let helperShare = 0.5

    let info: TrainingExerciseInfo
    /// Muscle ids with their share, 1 or 0.5.
    var muscles: [String: Double] = [:]
    var alsoInvolved: [String] = []
    var archived = false
    /// Names to search in, folded: the shown one first, then the other language and aliases.
    let terms: [String]

    var id: String {
        info.id
    }
}

/// The shipped exercises and activities with the user's own ones, in the language of the app.
struct TrainingLibrary: Sendable {
    let catalog: TrainingCatalog
    let language: String
    /// Own exercises first, archived ones included.
    let exercises: [TrainingEntry]
    let activities: [TrainingEntry]
    private let byId: [String: TrainingEntry]

    init(catalog: TrainingCatalog, own: [TrainingExercise], language: String) {
        self.catalog = catalog
        self.language = language
        let rules = catalog.rules
        let ownEntries = own.map { exercise in
            TrainingEntry(
                info: TrainingExerciseInfo(
                    id: exercise.id,
                    name: exercise.name,
                    equipment: exercise.doc.equipment,
                    mode: exercise.doc.mode,
                    perSide: exercise.doc.perSide,
                    restSec: rules.rest(for: nil),
                    weightStepKg: exercise.doc.weightStepKg ?? rules.weightStep(exercise.doc.equipment),
                    own: true
                ),
                muscles: exercise.doc.contributions,
                alsoInvolved: exercise.doc.alsoInvolved,
                archived: exercise.archived,
                terms: [Self.fold(exercise.name)]
            )
        }
        let shipped = catalog.exercises.map { exercise in
            TrainingEntry(
                info: TrainingExerciseInfo(
                    id: exercise.id,
                    name: exercise.name.text(language),
                    equipment: exercise.equipment,
                    mode: exercise.mode,
                    perSide: exercise.perSide,
                    restSec: rules.rest(for: exercise.pattern),
                    weightStepKg: rules.weightStep(exercise.equipment)
                ),
                muscles: exercise.muscles,
                alsoInvolved: exercise.alsoInvolved ?? [],
                terms: Self.terms(exercise.name, exercise.aka, language)
            )
        }
        exercises = ownEntries + shipped
        activities = catalog.activities.map { activity in
            TrainingEntry(
                info: TrainingExerciseInfo(
                    id: activity.id, name: activity.name.text(language), mode: TrainingValue.Mode.cardio
                ),
                terms: Self.terms(activity.name, activity.aka, language)
            )
        }
        byId = Dictionary((activities + exercises).map { ($0.id, $0) }, uniquingKeysWith: { _, last in last })
    }

    subscript(id: String) -> TrainingEntry? {
        byId[id]
    }

    /// The name in the app language, the one stored with the workout when it is unknown.
    func name(of id: String, fallback: String) -> String {
        byId[id]?.info.name ?? fallback
    }

    func muscleName(_ id: String) -> String {
        catalog.muscleById[id]?.name.text(language) ?? id
    }

    /// Muscle names in a row; a part is left out next to its whole.
    func muscleNames(_ ids: [String]) -> String {
        ids.filter { id in !ids.contains { $0 == catalog.muscleById[id]?.parent } }
            .map { muscleName($0) }
            .joined(separator: ", ")
    }

    /// The main muscles of an exercise, or its helpers, in the order of the catalogue.
    func muscleNames(of entry: TrainingEntry, main: Bool) -> String {
        muscleNames(catalog.muscles.map(\.id).filter { id in
            entry.muscles[id].map { ($0 == TrainingEntry.mainShare) == main } ?? false
        })
    }

    private static func terms(_ name: TrainingText, _ aka: [String]?, _ language: String) -> [String] {
        ([name.text(language), name.en, name.de] + (aka ?? [])).map(fold)
    }

    static func fold(_ text: String) -> String {
        text.folding(options: [.caseInsensitive, .diacriticInsensitive], locale: Locale(identifier: "en_US_POSIX"))
            .replacingOccurrences(of: "ß", with: "ss")
    }
}

extension [TrainingEntry] {
    /// Best matches first; everything by name without a query.
    func matching(_ query: String) -> [TrainingEntry] {
        let wanted = TrainingLibrary.fold(query.trimmingCharacters(in: .whitespacesAndNewlines))
        return compactMap { entry in (wanted.isEmpty ? 0 : entry.rank(wanted)).map { (rank: $0, entry: entry) } }
            .sorted { ($0.rank, $0.entry.terms[0]) < ($1.rank, $1.entry.terms[0]) }
            .map(\.entry)
    }
}

extension TrainingEntry {
    /// 0 for the best match, nil for none.
    fileprivate func rank(_ query: String) -> Int? {
        func words(_ text: String) -> [Substring] {
            text.split { $0.isWhitespace || $0 == "-" }
        }
        let name = terms[0]
        let others = terms.dropFirst()
        let wanted = words(query)
        if name.hasPrefix(query) { return 0 }
        if words(name).contains(where: { $0.hasPrefix(query) }) { return 1 }
        if name.contains(query) { return 2 }
        if others.contains(where: { $0.hasPrefix(query) }) { return 3 }
        if others.contains(where: { $0.contains(query) }) { return 4 }
        let everyWord = wanted.count > 1 && wanted.allSatisfy { word in terms.contains { $0.contains(word) } }
        return everyWord ? 5 : nil
    }
}
