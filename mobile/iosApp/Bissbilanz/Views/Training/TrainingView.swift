import SwiftUI

/// The training tab: the running workout, the way into a new one, and everything done so far.
struct TrainingView: View {
    private static let repeatableShown = 6

    @Environment(TrainingRepository.self) private var trainingRepository
    @Environment(WorkoutStore.self) private var workoutStore
    /// Pushed from Settings rather than a tab root: the native bar stays then.
    @Environment(\.isPresented) private var isPresented
    @Environment(\.scenePhase) private var scenePhase

    @State private var now = AppClock.now
    @State private var opened: String?
    @State private var isRunningShown = false
    @State private var showsExercises = false
    @State private var showsStart = false
    @State private var showsCardio = false
    @State private var showsPast = false
    /// Entered in its sheet, which has to go first.
    @State private var entered: String?
    @State private var toastMessage: String?
    /// Started from the sheet, which has to go first.
    @State private var startedFromSheet = false

    private var others: [TrainingSession] {
        (trainingRepository.sessions ?? []).filter { $0.id != workoutStore.workout?.id }
    }

    var body: some View {
        List {
            if !isPresented {
                LedgerScreenHeader(title: L10n.trainingTitle) { exercisesButton }
                    .ledgerBlockRow(top: 8)
            }
            if let library = trainingRepository.library, trainingRepository.sessions != nil {
                content(library)
            } else {
                ProgressView()
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 48)
                    .ledgerBlockRow()
            }
        }
        .ledgerList()
        .environment(\.defaultMinListRowHeight, 0)
        .ledgerStatusBarBackground()
        .navigationTitle(L10n.trainingTitle)
        .ledgerNavigationBar(isRoot: !isPresented)
        .ledgerToolbarActions {
            if isPresented { exercisesButton }
        }
        .navigationDestination(isPresented: $showsExercises) { TrainingExercisesView() }
        .opensWorkouts(isRunningShown: $isRunningShown, opened: $opened)
        .sheet(isPresented: $showsStart, onDismiss: openStarted) { startSheet.ledgerSheet() }
        .sheet(isPresented: $showsCardio) { cardioSheet.ledgerSheet() }
        .sheet(isPresented: $showsPast, onDismiss: openEntered) {
            WorkoutDetailsSheet { entered = $0 }.ledgerSheet()
        }
        .loadsTraining()
        .toast(message: $toastMessage)
        .refreshable { await refresh() }
        .task { await refresh() }
        .onChange(of: scenePhase, initial: true) { _, phase in
            guard phase == .active else { return }
            now = AppClock.now
            Task { await workoutStore.closeForgotten() }
        }
    }

    private var exercisesButton: some View {
        Button(L10n.trainingExercises) { showsExercises = true }
            .buttonStyle(.ledgerTertiary)
            .accessibilityIdentifier("training.exercises")
    }

    @ViewBuilder
    private func content(_ library: TrainingLibrary) -> some View {
        let others = self.others
        let elsewhere = others.filter { $0.isLive(at: now) }
        let history = others.filter { !$0.isLive(at: now) }
        if let workout = workoutStore.workout {
            TrainingRunning(
                workout: workout, library: library, now: now, onOpen: { isRunningShown = true }, onFinish: finishForgotten
            )
                .ledgerBlockRow(top: isPresented ? 12 : 18)
        }
        VStack(spacing: 10) {
            Button(workoutStore.workout == nil ? L10n.trainingStart : L10n.trainingContinue) { start(from: history) }
                .buttonStyle(.ledgerPrimaryWide)
                .accessibilityIdentifier("training.start")
            Button(L10n.trainingLogCardio) { showsCardio = true }
                .buttonStyle(.ledgerSecondaryWide)
                .accessibilityIdentifier("training.logCardio")
            Button { showsPast = true } label: { LedgerAddRowLabel(title: L10n.trainingEnterPast) }
                .buttonStyle(.ledgerPress)
                .accessibilityIdentifier("training.enterPast")
        }
        .controlSize(.large)
        .ledgerBlockRow(top: 18)
        if !elsewhere.isEmpty {
            LedgerSectionHeader(L10n.trainingOtherDevice)
                .ledgerBlockRow(top: 26)
            ForEach(elsewhere) { session in
                TrainingElsewhereRow(session: session, library: library) { opened = session.id }
                    .ledgerListRow()
                    .ledgerGroupEnd(session.id == elsewhere.last?.id)
            }
        }
        TrainingHistory(sessions: history, library: library) { opened = $0 }
        Color.clear
            .ledgerBlockRow(top: 0, bottom: Ledger.Metric.screenPadding)
    }

    private func finishForgotten() {
        Task {
            if await !workoutStore.finishForgotten() { toastMessage = L10n.trainingServerUnreachable }
        }
    }

    private func start(from history: [TrainingSession]) {
        if workoutStore.workout != nil {
            isRunningShown = true
        } else if history.distinctWorkouts.isEmpty {
            workoutStore.start()
            isRunningShown = true
        } else {
            showsStart = true
        }
    }

    @ViewBuilder private var startSheet: some View {
        if let library = trainingRepository.library {
            WorkoutStartSheet(
                repeatable: Array(others.distinctWorkouts.prefix(Self.repeatableShown)),
                library: library,
                onStart: { session in
                    if let session {
                        workoutStore.start(repeating: session, library: library, repository: trainingRepository)
                    } else {
                        workoutStore.start()
                    }
                    startedFromSheet = true
                    showsStart = false
                }
            )
        }
    }

    private func openStarted() {
        guard startedFromSheet else { return }
        startedFromSheet = false
        isRunningShown = true
    }

    private func openEntered() {
        opened = entered
        entered = nil
    }

    @ViewBuilder private var cardioSheet: some View {
        if let library = trainingRepository.library {
            CardioSheet(library: library, last: others.first { !$0.isStrength && $0.endedAt != nil })
        }
    }

    private func refresh() async {
        now = AppClock.now
        // Offline the screen keeps what is on the device.
        try? await trainingRepository.refresh()
    }
}

/// The workout this device runs, and the question whether it still does after hours without a
/// set.
private struct TrainingRunning: View {
    let workout: WorkoutState
    let library: TrainingLibrary
    let now: Date
    let onOpen: () -> Void
    let onFinish: () -> Void

    private var title: String {
        let names = TrainingFormat.exerciseNames(workout.doc.items, library: library)
        return names.isEmpty ? L10n.trainingRunningEmpty : names
    }

    private var subtitle: String {
        let done = workout.doc.items.flatMap(\.sets).filter(\.isDone).count
        let since = L10n.trainingRunningSince(TrainingFormat.time(workout.startedAt))
        return "\(since) · \(L10n.trainingSetCount(done))"
    }

    private var isForgotten: Bool {
        workout.quiet(at: WorkoutInstant.millis(now)) > WorkoutStore.forgottenAfter
    }

    var body: some View {
        TrainingSection(title: L10n.trainingRunning) {
            Button(action: onOpen) {
                TrainingRow(title: title, subtitle: subtitle, titleType: .body)
            }
            .buttonStyle(.ledgerPress)
            if isForgotten { question }
        }
    }

    private var question: some View {
        let lastSet = TrainingFormat.time(workout.suggestedEnd)
        let nothingDone = workout.lastDoneAt == nil
        let status = nothingDone ? L10n.trainingNoSetYet : L10n.trainingLastSetAt(lastSet)
        return VStack(alignment: .leading, spacing: 12) {
            Text(ChatNumberStyle.styled("\(L10n.trainingStillTraining) \(status)", type: .bodyDense))
                .foregroundStyle(Ledger.ink)
                .fixedSize(horizontal: false, vertical: true)
            Button(nothingDone ? L10n.trainingDiscard : L10n.trainingFinishAt(lastSet), action: onFinish)
                .buttonStyle(.ledgerSecondary)
        }
        .padding(.top, 12)
    }
}

/// A workout that runs on another device, to look at only.
private struct TrainingElsewhereRow: View {
    let session: TrainingSession
    let library: TrainingLibrary
    let onOpen: () -> Void

    var body: some View {
        let time = TrainingFormat.time(session.updatedAt ?? session.startedAt)
        Button(action: onOpen) {
            TrainingRow(
                title: TrainingFormat.title(of: session, library: library),
                subtitle: "\(L10n.trainingSetCount(session.doneSets.count)) · \(time)",
                titleType: .body,
                divider: false
            )
        }
        .buttonStyle(.ledgerPress)
    }
}

/// Every workout of the past, newest first.
private struct TrainingHistory: View {
    let sessions: [TrainingSession]
    let library: TrainingLibrary
    let onOpen: (String) -> Void

    var body: some View {
        LedgerSectionHeader(L10n.trainingHistory) {
            if !sessions.isEmpty { LedgerSectionTotal("\(sessions.count)") }
        }
        .ledgerBlockRow(top: 26)
        if sessions.isEmpty {
            LedgerEmptyState(title: L10n.trainingHistoryEmptyTitle, message: L10n.trainingHistoryEmpty)
                .ledgerBlockRow(top: 0)
        }
        ForEach(sessions) { session in
            Button { onOpen(session.id) } label: {
                TrainingHistoryRow(session: session, library: library)
            }
            .buttonStyle(.ledgerPress)
            .ledgerListRow()
            .ledgerGroupEnd(session.id == sessions.last?.id)
        }
    }
}

private struct TrainingHistoryRow: View {
    let session: TrainingSession
    let library: TrainingLibrary

    private var subtitle: String? {
        guard session.isStrength else {
            return session.doc.distanceM.flatMap { $0 > 0 ? TrainingFormat.distance(meters: $0) : nil }
        }
        let names = TrainingFormat.exerciseNames(session.doc.items, library: library)
        return names.isEmpty ? "\(L10n.trainingExerciseCount(0)) · \(L10n.trainingSetCount(0))" : names
    }

    var body: some View {
        TrainingRow(
            title: TrainingFormat.title(of: session, library: library),
            suffix: LedgerDateFormat.relativeDay(isoDay: session.date),
            subtitle: subtitle,
            value: session.endedAt == nil ? "–" : TrainingFormat.duration(minutes: session.durationMinutes),
            titleType: .body,
            divider: false
        )
    }
}

/// An empty workout, or one of the last ones again.
private struct WorkoutStartSheet: View {
    let repeatable: [TrainingSession]
    let library: TrainingLibrary
    let onStart: (TrainingSession?) -> Void

    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: Ledger.Metric.blockGap) {
                    LedgerScreenHeader(title: L10n.trainingStart) {
                        Button(L10n.close) { dismiss() }
                            .buttonStyle(.ledgerQuiet)
                    }
                    Button { onStart(nil) } label: {
                        TrainingRow(
                            title: L10n.trainingStartEmpty, subtitle: L10n.trainingStartEmptyHint, titleType: .body
                        )
                    }
                    .buttonStyle(.ledgerPress)
                    .accessibilityIdentifier("training.startEmpty")
                    TrainingSection(title: L10n.trainingStartAgain) {
                        ForEach(repeatable) { session in
                            Button { onStart(session) } label: { row(session) }
                                .buttonStyle(.ledgerPress)
                        }
                    }
                }
                .padding(.top, 14)
                .padding(.bottom, Ledger.Metric.screenPadding)
                .ledgerScreenPadding()
            }
            .toolbar(.hidden, for: .navigationBar)
        }
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
    }

    private func row(_ session: TrainingSession) -> some View {
        let day = LedgerDateFormat.relativeDay(isoDay: session.date)
        let count = L10n.trainingExerciseCount(session.doc.items.count)
        return TrainingRow(
            title: TrainingFormat.exerciseNames(session.doc.items, library: library),
            subtitle: [session.doc.name, day, count].compactMap { $0 }.joined(separator: " · "),
            titleType: .body
        )
    }
}
