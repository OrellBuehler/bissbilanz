import SwiftUI

/// The picker in a sheet, over the running workout.
struct ExercisePickerSheet: View {
    let title: String
    let library: TrainingLibrary
    let onPick: (TrainingExerciseInfo) -> Void

    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            VStack(spacing: 14) {
                LedgerScreenHeader(title: title) {
                    Button(L10n.close) { dismiss() }
                        .buttonStyle(.ledgerQuiet)
                }
                .ledgerScreenPadding()
                .padding(.top, 14)
                ExercisePicker(library: library, showsCardio: true, onPick: onPick)
            }
            .ledgerScreenBackground()
            .toolbar(.hidden, for: .navigationBar)
        }
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
    }
}

/// What the exercises are narrowed to.
private struct ExerciseFilter: Equatable {
    enum Kind: Hashable {
        case strength
        case cardio
    }

    var kind = Kind.strength
    var query = ""
    var equipment: String?
    var muscle: String?

    var isActive: Bool {
        !query.trimmingCharacters(in: .whitespaces).isEmpty
            || (kind == .strength && (equipment != nil || muscle != nil))
    }

    func matches(_ entry: TrainingEntry) -> Bool {
        if entry.archived { return false }
        if let equipment, entry.info.equipment != equipment { return false }
        if let muscle, entry.muscles[muscle] == nil { return false }
        return true
    }
}

private struct ExerciseGroup: Identifiable {
    let id: String
    let title: String
    var total: String?
    let entries: [TrainingEntry]
}

/// A name for a new exercise, from what was searched.
private struct NewExerciseName: Identifiable {
    let id = UUID()
    let name: String
}

/// Search and filters over the exercises: the recently used first, then the own ones, then the
/// catalogue. `showsCardio` adds the activities on a second tab, `showsRemoved` the own
/// exercises that were taken off the list.
struct ExercisePicker: View {
    private static let recentSessions = 30
    private static let recentShown = 8
    private static let top = "top"

    let library: TrainingLibrary
    var showsCardio = false
    var showsRemoved = false
    let onPick: (TrainingExerciseInfo) -> Void

    @Environment(TrainingRepository.self) private var trainingRepository
    @State private var filter = ExerciseFilter()
    @State private var newExercise: NewExerciseName?
    /// Made just now; picked once its sheet is gone.
    @State private var created: String?

    var body: some View {
        VStack(spacing: 14) {
            ExerciseFilters(library: library, filter: $filter, showsCardio: showsCardio)
                .ledgerScreenPadding()
            ScrollViewReader { proxy in
                List {
                    let groups = self.groups
                    ForEach(groups) { group in
                        section(group, isFirst: group.id == groups.first?.id)
                    }
                    if filter.kind == .strength {
                        Button { newExercise = NewExerciseName(name: query) } label: {
                            LedgerAddRowLabel(title: newLabel)
                        }
                        .buttonStyle(.ledgerPress)
                        .ledgerListRow(top: 8)
                        .listRowSeparator(.hidden)
                        .accessibilityIdentifier("training.newExercise")
                    }
                }
                .ledgerList()
                .environment(\.defaultMinListRowHeight, 1)
                .scrollDismissesKeyboard(.immediately)
                .onChange(of: filter) { proxy.scrollTo(Self.top, anchor: .top) }
            }
        }
        .sheet(item: $newExercise, onDismiss: pickCreated) { new in
            OwnExerciseSheet(library: library, exercise: nil, name: new.name) { created = $0.id }
                .ledgerSheet()
        }
    }

    @ViewBuilder
    private func section(_ group: ExerciseGroup, isFirst: Bool) -> some View {
        LedgerSectionHeader(group.title) {
            if let total = group.total {
                LedgerSectionTotal(total)
            }
        }
        .id(isFirst ? Self.top : group.id)
        .ledgerBlockRow(top: isFirst ? 4 : 22)
        ForEach(group.entries) { entry in
            Button { onPick(entry.info) } label: {
                ExerciseRow(entry: entry, library: library, showsOwner: filter.isActive)
            }
            .buttonStyle(.ledgerPress)
            .ledgerListRow()
            .ledgerGroupEnd(entry.id == group.entries.last?.id)
        }
        if group.entries.isEmpty {
            LedgerFormNote(L10n.trainingSearchEmpty)
                .ledgerBlockRow(top: 14, bottom: 14)
        }
    }

    private var query: String {
        filter.query.trimmingCharacters(in: .whitespaces)
    }

    private var newLabel: String {
        query.isEmpty ? L10n.trainingNewExercise : "\(L10n.trainingNewExercise): \(query)"
    }

    private var groups: [ExerciseGroup] {
        let isCardio = filter.kind == .cardio
        let pool = isCardio ? library.activities : library.exercises.filter { filter.matches($0) }
        let results = pool.matching(filter.query)
        let title = isCardio ? L10n.trainingActivity : L10n.trainingCatalog
        if filter.isActive {
            return [ExerciseGroup(id: "all", title: title, total: "\(results.count)", entries: results)]
        }
        let others = results.filter { !$0.info.own }
        let removed = showsRemoved ? library.exercises.filter(\.archived) : []
        let all = [
            ExerciseGroup(id: "recent", title: L10n.trainingRecent, entries: recent(in: pool)),
            ExerciseGroup(id: "own", title: L10n.trainingOwnExercises, entries: results.filter(\.info.own)),
            ExerciseGroup(id: "all", title: title, total: "\(others.count)", entries: others),
            ExerciseGroup(id: "removed", title: L10n.trainingRemoved, entries: removed),
        ]
        return all.filter { $0.id == "all" || !$0.entries.isEmpty }
    }

    private func recent(in pool: [TrainingEntry]) -> [TrainingEntry] {
        let known = Set(pool.map(\.id))
        let ids = Array((trainingRepository.sessions ?? []).prefix(Self.recentSessions)).recentExerciseIds
        return Array(ids.filter { known.contains($0) }.prefix(Self.recentShown).compactMap { library[$0] })
    }

    private func pickCreated() {
        guard let id = created, let entry = trainingRepository.library?[id] else { return }
        created = nil
        onPick(entry.info)
    }
}

private struct ExerciseFilters: View {
    let library: TrainingLibrary
    @Binding var filter: ExerciseFilter
    let showsCardio: Bool

    private var muscles: [String?] {
        let whole = library.catalog.muscles.filter { $0.parent == nil }.map(\.id)
        let sorted = whole.sorted {
            library.muscleName($0).localizedStandardCompare(library.muscleName($1)) == .orderedAscending
        }
        return [nil] + sorted.map(Optional.some)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            if showsCardio {
                LedgerUnderlineTabs(
                    selection: $filter.kind,
                    tabs: [ExerciseFilter.Kind.strength, .cardio],
                    label: { $0 == .strength ? L10n.trainingTabStrength : L10n.trainingTabCardio }
                )
            }
            RecipeSearchField(query: $filter.query, prompt: L10n.trainingSearch)
            if filter.kind == .strength {
                HStack(spacing: 10) {
                    LedgerMenuField(
                        label: L10n.trainingFilterEquipment,
                        selection: $filter.equipment,
                        options: [nil] + TrainingFormat.equipmentIds.map(Optional.some),
                        title: { id in id.map { TrainingFormat.equipment($0) } ?? all(L10n.trainingFilterEquipment) }
                    )
                    LedgerMenuField(
                        label: L10n.trainingFilterMuscle,
                        selection: $filter.muscle,
                        options: muscles,
                        title: { id in id.map { library.muscleName($0) } ?? all(L10n.trainingFilterMuscle) }
                    )
                    Spacer(minLength: 0)
                }
            }
        }
    }

    private func all(_ name: String) -> String {
        "\(name): \(L10n.trainingFilterAll)"
    }
}

private struct ExerciseRow: View {
    let entry: TrainingEntry
    let library: TrainingLibrary
    /// Says which ones are the user's own, where they are not in a group of their own.
    let showsOwner: Bool

    private var subtitle: String? {
        guard entry.info.mode != TrainingValue.Mode.cardio else { return nil }
        let muscles = library.muscleNames(of: entry, main: true)
        return [TrainingFormat.equipment(entry.info.equipment), muscles].filter { !$0.isEmpty }.joined(separator: " · ")
    }

    var body: some View {
        TrainingRow(
            title: entry.info.name,
            suffix: showsOwner && entry.info.own ? L10n.trainingOwn : nil,
            subtitle: subtitle,
            divider: false
        )
    }
}
