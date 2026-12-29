import AudioToolbox
import SwiftUI
import UIKit

/// How the account wants effort asked and shown.
struct TrainingEffortSettings: Equatable {
    let prompt: EffortPrompt
    let scale: EffortScale

    init(_ preferences: Preferences?) {
        prompt = EffortPrompt(stored: preferences?.effortPrompt)
        scale = EffortScale(stored: preferences?.effortScale)
    }
}

/// The sheets over the running workout, one at a time.
private enum WorkoutSheet: Identifiable {
    case list
    case picker(swapping: String?)
    /// Stays the exercise it was opened for, though a hold may end and the next one begin.
    case details(itemId: String)

    var id: String {
        switch self {
        case .list: "list"
        case .picker: "picker"
        case .details: "details"
        }
    }
}

/// The running workout, one set at a time: what is to be done with large steppers, Done in the
/// bottom bar, and the rest counting down over it. The screen stays on while it is open.
struct WorkoutView: View {
    /// Gets the finished workout just before the screen closes.
    let onFinished: (TrainingSession) -> Void

    @Environment(WorkoutStore.self) private var workoutStore
    @Environment(TrainingRepository.self) private var trainingRepository
    @Environment(PreferencesRepository.self) private var preferencesRepository
    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var scenePhase

    @State private var sheet: WorkoutSheet?
    /// Opened from a sheet that has to go first.
    @State private var nextSheet: WorkoutSheet?
    @State private var showsSummary = false
    @State private var asksToDiscard = false
    @State private var effort = TrainingEffortSettings(nil)

    var body: some View {
        NavigationStack {
            Group {
                if let workout = workoutStore.workout, let library = trainingRepository.library {
                    WorkoutPage(
                        workout: workout,
                        library: library,
                        effort: effort,
                        showsSummary: $showsSummary,
                        onList: { sheet = .list },
                        onAdd: { sheet = .picker(swapping: nil) },
                        onDetails: { sheet = workout.current.map { .details(itemId: $0.item.id) } },
                        onDiscard: { asksToDiscard = true },
                        onFinish: finish
                    )
                    .sheet(item: $sheet, onDismiss: openNext) { sheet in
                        content(of: sheet, workout: workout, library: library)
                            .ledgerSheet()
                    }
                } else {
                    // Also while the finished workout slides away.
                    Color.clear
                }
            }
            .ledgerScreenBackground()
            .toolbar(.hidden, for: .navigationBar)
        }
        .confirmationDialog(L10n.trainingDiscardTitle, isPresented: $asksToDiscard, titleVisibility: .visible) {
            Button(L10n.trainingDiscard, role: .destructive) { workoutStore.discard() }
            Button(L10n.trainingKeep, role: .cancel) {}
        } message: {
            Text(L10n.trainingDiscardDescription)
        }
        .loadsTraining()
        .watchesWorkout()
        .keepsScreenAwake()
        .onAppear { effort = TrainingEffortSettings(preferencesRepository.preferences()) }
        .task(id: scenePhase) {
            if scenePhase == .active { await tick() }
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .background { workoutStore.upload() }
        }
        .onChange(of: workoutStore.workout == nil, initial: true) { _, isGone in
            // Finished, discarded or wiped by a sign-out.
            if isGone { dismiss() }
        }
    }

    @ViewBuilder
    private func content(of sheet: WorkoutSheet, workout: WorkoutState, library: TrainingLibrary) -> some View {
        switch sheet {
        case .list:
            WorkoutExercisesSheet(
                items: workout.doc.items,
                library: library,
                currentItemId: workout.current?.item.id,
                onEvent: { event in
                    workoutStore.dispatch(event)
                    if case .pick = event { showsSummary = false }
                },
                onAdd: { open(.picker(swapping: nil)) },
                onSwap: { open(.picker(swapping: $0)) }
            )
        case let .picker(swapping):
            ExercisePickerSheet(
                title: swapping == nil ? L10n.trainingAddExercise : L10n.trainingSwap,
                library: library,
                onPick: { add($0, swapping: swapping) }
            )
        case let .details(itemId):
            if let item = workout.findItem(itemId) {
                WorkoutItemSheet(item: item, library: library) { workoutStore.dispatch($0) }
            }
        }
    }

    private func open(_ next: WorkoutSheet) {
        nextSheet = next
        sheet = nil
    }

    private func openNext() {
        sheet = nextSheet
        nextSheet = nil
    }

    /// Adds an exercise with the sets of last time, or puts it in the place of `swapping`.
    private func add(_ info: TrainingExerciseInfo, swapping: String?) {
        guard let rules = trainingRepository.library?.catalog.rules else { return }
        let item = TrainingItem.new(info, last: trainingRepository.lastTime(info.id), rules: rules)
        if let swapping {
            workoutStore.dispatch(.swapItem(itemId: swapping, item: item))
        } else {
            workoutStore.dispatch(.addItem(item))
        }
        showsSummary = false
        sheet = nil
    }

    private func finish() {
        guard let session = workoutStore.finish() else { return }
        UINotificationFeedbackGenerator().notificationOccurred(.success)
        onFinished(session)
    }

    // MARK: - Clock

    /// Longer between two looks at the clock, and the end was missed, not watched.
    private static let longestLook: TimeInterval = 3
    private static let endSound: SystemSoundID = 1052

    /// Closes rests and holds as they end, and tells it while the screen is watched.
    private func tick() async {
        var before = AppClock.now
        while !Task.isCancelled {
            let ends = [workoutStore.workout?.rest?.endsAt, workoutStore.workout?.hold?.endsAt]
                .compactMap { iso in iso.map { WorkoutInstant.date($0) } }
            workoutStore.settle()
            let now = AppClock.now
            if now.timeIntervalSince(before) < Self.longestLook, ends.contains(where: { $0 > before && $0 <= now }) {
                UINotificationFeedbackGenerator().notificationOccurred(.success)
                // A system sound, so a silenced phone stays silent.
                AudioServicesPlaySystemSound(Self.endSound)
            }
            before = now
            try? await Task.sleep(for: .milliseconds(250))
        }
    }
}

extension WorkoutState {
    /// The set on the screen: the one that is held, else the next one.
    var current: (item: TrainingItem, set: TrainingSet)? {
        (hold?.setId ?? nextSetId).flatMap { findSet($0) }
    }
}

/// The page itself: the top line, then the current set or the summary, and the bottom bar.
private struct WorkoutPage: View {
    let workout: WorkoutState
    let library: TrainingLibrary
    let effort: TrainingEffortSettings
    @Binding var showsSummary: Bool
    let onList: () -> Void
    let onAdd: () -> Void
    let onDetails: () -> Void
    let onDiscard: () -> Void
    let onFinish: () -> Void

    @Environment(WorkoutStore.self) private var workoutStore
    @Environment(\.dismiss) private var dismiss
    /// The set that was to be closed without the weight its exercise needs.
    @State private var weightMissing: String?

    private var phase: WorkoutPhase {
        workout.phase(at: WorkoutInstant.millis(AppClock.now))
    }

    private var isComplete: Bool {
        phase == .complete && !workout.doc.items.isEmpty
    }

    private var isSummary: Bool {
        showsSummary || isComplete
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                if workoutStore.isUnsaved {
                    LedgerFormNote(L10n.trainingNotStored, tint: Ledger.destructive)
                        .padding(.bottom, 12)
                }
                main
            }
            .padding(.top, 8)
            .padding(.bottom, Ledger.Metric.screenPadding)
            .ledgerScreenPadding()
        }
        .keyboardDismissable(withIcon: true)
        .safeAreaInset(edge: .top, spacing: 0) {
            WorkoutTopBar(
                startedAt: workout.startedAt,
                onClose: { dismiss() },
                onList: onList,
                onAdd: onAdd,
                onSkipSet: skipSet,
                onFinish: isSummary ? nil : { showsSummary = true },
                onDiscard: onDiscard
            )
        }
        .safeAreaInset(edge: .bottom) {
            LedgerBottomBar { bottomBar }
        }
    }

    @ViewBuilder private var main: some View {
        if isSummary {
            LedgerTitle(isComplete ? L10n.trainingAllDone : L10n.trainingSummary, type: .titleLarge)
                .padding(.bottom, 14)
            WorkoutSummary(
                workout: workout,
                library: library,
                effort: effort,
                onEvent: { workoutStore.dispatch($0) },
                onAdd: onAdd,
                onPick: { itemId in
                    workoutStore.dispatch(.pick(itemId: itemId))
                    showsSummary = false
                }
            )
        } else if let current = workout.current {
            if phase == .resting { WorkoutAlertNotice() }
            WorkoutCurrentSet(
                workout: workout,
                item: current.item,
                set: current.set,
                library: library,
                scale: effort.scale,
                isWeightMissing: weightMissing == current.set.id && current.set.actual?.kg == nil,
                onDetails: onDetails,
                onList: onList
            )
        } else {
            LedgerTitle(L10n.trainingRunningEmpty, type: .titleLarge)
            LedgerFormNote(L10n.trainingAddFirst)
                .padding(.top, 8)
        }
    }

    @ViewBuilder private var bottomBar: some View {
        if isSummary {
            if !isComplete {
                Button(L10n.trainingBack) { showsSummary = false }
                    .buttonStyle(.ledgerSecondary)
                    .controlSize(.large)
            }
            if workout.doc.items.contains(where: { $0.sets.contains(where: \.isDone) }) {
                Button(L10n.trainingFinish, action: onFinish)
                    .buttonStyle(.ledgerPrimaryWide)
                    .controlSize(.large)
            } else {
                Button(L10n.trainingDiscard, role: .destructive, action: onDiscard)
                    .buttonStyle(.ledgerSecondaryWide)
                    .controlSize(.large)
            }
        } else if let current = workout.current {
            WorkoutSetActions(
                workout: workout,
                item: current.item,
                set: current.set,
                phase: phase,
                onDone: { close(current.set, of: current.item) },
                onEvent: { workoutStore.dispatch($0) }
            )
        } else {
            Button(L10n.trainingAddExercise, action: onAdd)
                .buttonStyle(.ledgerPrimaryWide)
                .controlSize(.large)
        }
    }

    private var skipSet: (() -> Void)? {
        guard !isSummary, phase != .holding, let setId = workout.current?.set.id else { return nil }
        return { workoutStore.dispatch(.skipSet(setId: setId)) }
    }

    /// Closes a set with the values shown for it, unless it lacks its weight.
    private func close(_ set: TrainingSet, of item: TrainingItem) {
        let needsWeight = library[item.exerciseId]?.info.needsWeight ?? false
        if workoutStore.dispatch(.done(setId: set.id, needsWeight: needsWeight, effortPrompt: effort.prompt)) {
            weightMissing = nil
            UIImpactFeedbackGenerator(style: .medium).impactOccurred()
        } else if needsWeight, set.actual?.kg == nil {
            weightMissing = set.id
        }
    }
}

/// Close, how long the workout runs, and what is rarely needed in a menu.
private struct WorkoutTopBar: View {
    let startedAt: String
    let onClose: () -> Void
    let onList: () -> Void
    let onAdd: () -> Void
    let onSkipSet: (() -> Void)?
    let onFinish: (() -> Void)?
    let onDiscard: () -> Void

    var body: some View {
        LedgerSheetTopBar(onClose: onClose) {
            WorkoutElapsed(startedAt: startedAt)
                .ledgerType(.rowValueLarge)
                .foregroundStyle(Ledger.secondary)
            Menu {
                Button(L10n.trainingAllExercises, action: onList)
                Button(L10n.trainingAddExercise, action: onAdd)
                if let onSkipSet {
                    Button(L10n.trainingSkipSet, action: onSkipSet)
                }
                if let onFinish {
                    Button(L10n.trainingFinish, action: onFinish)
                }
                Button(L10n.trainingDiscard, role: .destructive, action: onDiscard)
            } label: {
                LedgerIconGlyph(systemImage: "ellipsis")
            }
            .accessibilityLabel(L10n.more)
            .accessibilityIdentifier("workout.menu")
            .padding(.trailing, -12)
        }
        .padding(.vertical, 4)
        .ledgerScreenPadding()
        .background(Ledger.ground.ignoresSafeArea(edges: .top))
    }
}

/// The time since the workout started, counting.
struct WorkoutElapsed: View {
    let startedAt: String

    var body: some View {
        let start = WorkoutInstant.date(startedAt)
        TimelineView(.periodic(from: start, by: 1)) { _ in
            Text(TrainingFormat.clock(Int(AppClock.now.timeIntervalSince(start))))
        }
    }
}

/// Done, or Start and Stop for a timed set, with the running rest above.
private struct WorkoutSetActions: View {
    let workout: WorkoutState
    let item: TrainingItem
    let set: TrainingSet
    let phase: WorkoutPhase
    let onDone: () -> Void
    let onEvent: (WorkoutEvent) -> Void

    private var startLabel: String {
        guard item.perSide, item.mode == TrainingValue.Mode.seconds else { return L10n.trainingStartTimer }
        return workout.leftDone?.setId == set.id ? L10n.trainingStartRight : L10n.trainingStartLeft
    }

    var body: some View {
        VStack(spacing: 12) {
            if phase == .resting, let rest = workout.rest {
                TrainingRestStrip(
                    rest: rest,
                    onExtend: { onEvent(.extendRest(seconds: $0)) },
                    onSkip: { onEvent(.skipRest) }
                )
            }
            HStack(spacing: 10) {
                if phase == .holding {
                    Button(L10n.trainingStop) { onEvent(.stopHold) }
                        .buttonStyle(.ledgerPrimaryWide)
                } else if item.mode == TrainingValue.Mode.reps {
                    Button(L10n.trainingDone, action: onDone)
                        .buttonStyle(.ledgerPrimaryWide)
                        .accessibilityIdentifier("workout.done")
                } else {
                    if (set.actual?.seconds ?? 0) > 0 {
                        Button(L10n.trainingLogWithoutTimer, action: onDone)
                            .buttonStyle(.ledgerSecondaryWide)
                    }
                    Button(startLabel) { onEvent(.startHold(setId: set.id)) }
                        .buttonStyle(.ledgerPrimaryWide)
                }
            }
            .controlSize(.large)
        }
    }
}
