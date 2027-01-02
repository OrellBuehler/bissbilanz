import SwiftUI

extension View {
    /// Opens the running workout over the screen, and a stored one, or the one just finished,
    /// on top of it.
    func opensWorkouts(isRunningShown: Binding<Bool>, opened: Binding<String?>) -> some View {
        modifier(WorkoutPresentation(isRunningShown: isRunningShown, opened: opened))
    }
}

private struct WorkoutPresentation: ViewModifier {
    @Binding var isRunningShown: Bool
    @Binding var opened: String?
    @State private var finished: String?

    func body(content: Content) -> some View {
        content
            .navigationDestination(item: $opened) { TrainingSessionView(sessionId: $0) }
            .fullScreenCover(isPresented: $isRunningShown, onDismiss: openFinished) {
                WorkoutView { finished = $0.id }
                    .ledgerSheet()
            }
    }

    private func openFinished() {
        guard let finished else { return }
        self.finished = nil
        opened = finished
    }
}

/// A workout of the past: its figures and every set of it, all of which can be corrected.
struct TrainingSessionView: View {
    let sessionId: String

    @Environment(TrainingRepository.self) private var trainingRepository
    @Environment(WorkoutStore.self) private var workoutStore
    @Environment(PreferencesRepository.self) private var preferencesRepository
    @Environment(\.dismiss) private var dismiss
    @State private var scale = EffortScale.left
    @State private var edited: TrainingSession?
    /// Set while the screen slides away after a delete, instead of "not on this device".
    @State private var isDeleted = false
    @State private var isRunningShown = false
    @State private var opened: String?
    @State private var openSet: String?
    @State private var addsExercise = false
    /// Named in the question, also while that closes.
    @State private var removed: TrainingItem?
    @State private var asksToRemove = false

    private var session: TrainingSession? {
        trainingRepository.sessions?.first { $0.id == sessionId }
    }

    private func isReadOnly(_ session: TrainingSession) -> Bool {
        session.endedAt == nil && (workoutStore.workout?.id == session.id || session.isLive(at: AppClock.now))
    }

    var body: some View {
        ScrollView {
            if let library = trainingRepository.library, trainingRepository.sessions != nil {
                if let session {
                    page(session, library: library)
                } else if !isDeleted {
                    LedgerEmptyState(title: L10n.trainingNotFound)
                        .ledgerScreenPadding()
                }
            } else {
                ProgressView()
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 48)
            }
        }
        .keyboardDismissable(withIcon: true)
        .ledgerScreenBackground()
        .navigationTitle("")
        .navigationBarTitleDisplayMode(.inline)
        .ledgerToolbarActions {
            if let session, !isReadOnly(session) {
                Button(L10n.trainingEdit) { edited = session }
                    .buttonStyle(.ledgerTertiary)
            }
        }
        .loadsTraining()
        .onAppear { scale = EffortScale(stored: preferencesRepository.preferences()?.effortScale) }
        .sheet(item: $edited, onDismiss: leaveIfDeleted) { editor(of: $0).ledgerSheet() }
        .sheet(isPresented: $addsExercise) { picker.ledgerSheet() }
        .alert(removeTitle, isPresented: $asksToRemove, presenting: removed) { item in
            Button(L10n.trainingRemoveExercise, role: .destructive) {
                trainingRepository.edit(sessionId: sessionId, item.removedFromPast)
            }
            Button(L10n.trainingKeep, role: .cancel) {}
        } message: { _ in
            Text(L10n.trainingRemoveExerciseDescription)
        }
        .opensWorkouts(isRunningShown: $isRunningShown, opened: $opened)
    }

    private func page(_ session: TrainingSession, library: TrainingLibrary) -> some View {
        let isReadOnly = isReadOnly(session)
        return VStack(alignment: .leading, spacing: Ledger.Metric.blockGap) {
            TrainingSessionHeader(session: session, library: library, isReadOnly: isReadOnly)
            TrainingSessionFigures(session: session)
            TrainingSessionExercises(
                session: session,
                library: library,
                scale: scale,
                isReadOnly: isReadOnly,
                openSet: $openSet,
                onRemove: askToRemove
            )
            if session.isStrength, !isReadOnly { addButton(isFirst: session.doc.items.isEmpty) }
            if let notes = session.doc.notes {
                TrainingSection(title: L10n.trainingNotes) {
                    Text(notes)
                        .ledgerType(.body)
                        .foregroundStyle(Ledger.ink)
                        .fixedSize(horizontal: false, vertical: true)
                        .padding(.top, 12)
                }
            }
            if session.isStrength, !session.doc.items.isEmpty, workoutStore.workout == nil {
                Button(L10n.trainingRepeat) { startAgain(session, library: library) }
                    .buttonStyle(.ledgerSecondaryWide)
                    .controlSize(.large)
            }
        }
        .padding(.bottom, Ledger.Metric.screenPadding)
        .ledgerScreenPadding()
    }

    @ViewBuilder
    private func addButton(isFirst: Bool) -> some View {
        let button = Button(L10n.trainingAddExercise) { addsExercise = true }
            .controlSize(.large)
            .accessibilityIdentifier("training.addExercise")
        if isFirst {
            button.buttonStyle(.ledgerPrimaryWide)
        } else {
            button.buttonStyle(.ledgerSecondaryWide)
        }
    }

    @ViewBuilder private var picker: some View {
        if let library = trainingRepository.library {
            ExercisePickerSheet(title: L10n.trainingAddExercise, library: library) { add($0, library: library) }
        }
    }

    private var removeTitle: String {
        L10n.trainingRemoveExerciseTitle(removed.map { trainingRepository.library?.name(of: $0) ?? $0.name } ?? "")
    }

    private func askToRemove(_ item: TrainingItem) {
        removed = item
        asksToRemove = true
    }

    /// Adds an exercise with the sets of last time and opens the first of them.
    private func add(_ info: TrainingExerciseInfo, library: TrainingLibrary) {
        let last = trainingRepository.lastTime(info.id, except: sessionId)
        let item = TrainingItem.new(info, last: last, rules: library.catalog.rules)
        trainingRepository.edit(sessionId: sessionId, item.addedToPast(needsWeight: info.needsWeight))
        openSet = item.sets.first?.id
        addsExercise = false
    }

    @ViewBuilder
    private func editor(of session: TrainingSession) -> some View {
        if session.isStrength {
            WorkoutDetailsSheet(session: session) { isDeleted = true }
        } else if let library = trainingRepository.library {
            CardioSheet(library: library, session: session) { isDeleted = true }
        }
    }

    private func leaveIfDeleted() {
        if isDeleted { dismiss() }
    }

    private func startAgain(_ session: TrainingSession, library: TrainingLibrary) {
        workoutStore.start(repeating: session, library: library, repository: trainingRepository)
        isRunningShown = true
    }
}

extension WorkoutStore {
    /// Starts the exercises of an earlier workout again, with last time's values.
    func start(repeating session: TrainingSession, library: TrainingLibrary, repository: TrainingRepository) {
        var lastTimes: [String: TrainingLastTime] = [:]
        for item in session.doc.items { lastTimes[item.exerciseId] = repository.lastTime(item.exerciseId) }
        start(name: session.doc.name, items: session.itemsToRepeat(library: library, lastTimes: lastTimes))
    }
}

private struct TrainingSessionHeader: View {
    let session: TrainingSession
    let library: TrainingLibrary
    let isReadOnly: Bool

    private var day: String {
        DateFormatting.date(from: session.date).map { LedgerDateFormat.weekdayDayMonth($0) } ?? session.date
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            VStack(alignment: .leading, spacing: 2) {
                Text(day)
                    .ledgerType(.eyebrow)
                    .foregroundStyle(Ledger.secondary)
                LedgerTitle(TrainingFormat.title(of: session, library: library), type: .titleLarge)
            }
            if session.endedAt == nil {
                LedgerFormNote(isReadOnly ? L10n.trainingOtherDevice : L10n.trainingNotFinished)
            } else {
                LedgerHeroNumber(
                    value: "\(session.durationMinutes)",
                    unit: L10n.trainingMinutesUnit,
                    valueColor: Ledger.ink,
                    type: .display
                )
            }
        }
    }
}

private struct TrainingSessionFigures: View {
    let session: TrainingSession

    private var time: String {
        let start = TrainingFormat.time(session.startedAt)
        return session.endedAt.map { "\(start) – \(TrainingFormat.time($0))" } ?? start
    }

    var body: some View {
        TrainingSection(title: L10n.trainingSummary) {
            LedgerRow(label: L10n.trainingTime, value: time, valueColor: Ledger.ink)
            if session.isStrength {
                LedgerRow(label: L10n.trainingSets, value: "\(session.doneSets.count)", valueColor: Ledger.ink)
            }
            if let meters = session.doc.distanceM, meters > 0 {
                LedgerRow(
                    label: L10n.trainingDistance,
                    value: TrainingFormat.distance(meters: meters),
                    valueColor: Ledger.ink
                )
            }
            if let cardio = session.doc.cardio {
                TrainingCardioMinutesRow(cardio: cardio)
            }
            if let kcal = session.netKcal {
                LedgerRow(
                    label: L10n.trainingKcal,
                    suffix: session.doc.energy?.source == TrainingValue.Energy.manual ? nil : L10n.trainingEstimated,
                    value: "\(kcal) kcal",
                    valueColor: Ledger.ink
                )
            }
        }
    }
}

private struct TrainingCardioMinutesRow: View {
    let cardio: TrainingCardioMinutes

    private var minutes: String {
        [
            (L10n.trainingEasy, cardio.easyMin),
            (L10n.trainingModerate, cardio.moderateMin),
            (L10n.trainingHard, cardio.hardMin),
        ]
        .filter { $0.1 > 0 }
        .map { "\($0.0) \(Int($0.1.rounded()))" }
        .joined(separator: ", ")
    }

    private var source: String? {
        switch cardio.source {
        case "rating": L10n.trainingFromRating
        case "type": L10n.trainingFromType
        case "heart": L10n.trainingFromHeart
        default: nil
        }
    }

    var body: some View {
        if !minutes.isEmpty {
            TrainingRow(title: L10n.trainingCardioMinutes, subtitle: source, value: minutes, valueColor: Ledger.ink)
        }
    }
}

/// Every set, exercise by exercise.
private struct TrainingSessionExercises: View {
    let session: TrainingSession
    let library: TrainingLibrary
    let scale: EffortScale
    let isReadOnly: Bool
    @Binding var openSet: String?
    let onRemove: (TrainingItem) -> Void

    @Environment(TrainingRepository.self) private var trainingRepository

    var body: some View {
        ForEach(session.doc.items) { item in
            VStack(alignment: .leading, spacing: 0) {
                LedgerSectionHeader(library.name(of: item)) {
                    if item.group != nil {
                        LedgerSectionStatus(text: L10n.trainingSuperset)
                    }
                }
                if let note = item.note {
                    LedgerFormNote(note)
                        .padding(.top, 10)
                }
                ForEach(item.sets) { set in
                    TrainingSetRow(
                        set: set,
                        item: item,
                        isExtraWeight: library.hasExtraWeight(item),
                        scale: scale,
                        isOpen: !isReadOnly && openSet == set.id,
                        onToggle: isReadOnly ? nil : { openSet = openSet == set.id ? nil : set.id },
                        onEvent: { edit([$0]) },
                        actions: { actions(for: set, of: item) }
                    )
                }
                if !isReadOnly {
                    HStack(spacing: 12) {
                        Button { addSet(to: item) } label: { LedgerAddRowLabel(title: L10n.trainingAddSet) }
                            .buttonStyle(.ledgerPress)
                        Button(L10n.trainingRemoveExercise, role: .destructive) { onRemove(item) }
                            .buttonStyle(.ledgerTertiary)
                    }
                }
            }
        }
    }

    @ViewBuilder
    private func actions(for set: TrainingSet, of item: TrainingItem) -> some View {
        if set.isDone {
            // It stays listed as skipped, so a slip can be taken back.
            Button(L10n.trainingNotDone) { edit([.undo(setId: set.id), .skipSet(setId: set.id)]) }
                .buttonStyle(.ledgerSecondary)
        } else {
            Button(L10n.trainingDone) {
                edit(set.isOpen ? [.done(setId: set.id)] : [.undo(setId: set.id), .done(setId: set.id)])
                // On to the next one that is not counted yet.
                openSet = item.sets.first { $0.id != set.id && $0.isOpen }?.id
            }
            .buttonStyle(.ledgerSecondary)
            .disabled(!item.canBeDone(set, needsWeight: needsWeight(item)))
            Button(L10n.trainingRemoveSet, role: .destructive) { edit([.removeSet(setId: set.id)]) }
                .buttonStyle(.ledgerSecondary)
        }
    }

    private func addSet(to item: TrainingItem) {
        let setId = TrainingValue.newId()
        edit([.addSet(itemId: item.id, setId: setId), .done(setId: setId, needsWeight: needsWeight(item))])
        openSet = setId
    }

    private func needsWeight(_ item: TrainingItem) -> Bool {
        library[item.exerciseId]?.info.needsWeight ?? false
    }

    private func edit(_ events: [WorkoutEvent]) {
        trainingRepository.edit(sessionId: session.id, events)
    }
}
