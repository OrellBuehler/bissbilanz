import SwiftUI

/// The workouts of the day, and the one this phone runs while the day is today.
struct DashboardTrainingCard: View {
    let date: String
    let isToday: Bool

    @Environment(TrainingRepository.self) private var trainingRepository
    @Environment(WorkoutStore.self) private var workoutStore
    @Environment(\.scenePhase) private var scenePhase
    @State private var now = AppClock.now
    @State private var isRunningShown = false
    @State private var opened: String?

    private var running: WorkoutState? {
        isToday ? workoutStore.workout : nil
    }

    private var sessions: [TrainingSession] {
        (trainingRepository.sessions ?? []).filter { $0.date == date && $0.id != workoutStore.workout?.id }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            LedgerSectionHeader(L10n.trainingTitle) {
                NavigationLink { TrainingView() } label: {
                    Text(L10n.showAll)
                        .ledgerType(.labelMedium)
                        .foregroundStyle(Ledger.accent)
                }
                .buttonStyle(.ledgerPress)
                .accessibilityIdentifier("today.training")
            }
            if let library = trainingRepository.library, trainingRepository.sessions != nil {
                workouts(library)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .opensWorkouts(isRunningShown: $isRunningShown, opened: $opened)
        .loadsTraining()
        .onChange(of: scenePhase) { _, phase in
            if phase == .active { now = AppClock.now }
        }
    }

    @ViewBuilder
    private func workouts(_ library: TrainingLibrary) -> some View {
        let sessions = self.sessions
        if let running {
            Button { isRunningShown = true } label: {
                runningRow(running, library: library, divider: !sessions.isEmpty)
            }
            .buttonStyle(.ledgerPress)
            .accessibilityIdentifier("today.training.running")
        }
        ForEach(sessions) { session in
            Button { opened = session.id } label: {
                row(session, library: library, divider: session.id != sessions.last?.id)
            }
            .buttonStyle(.ledgerPress)
        }
        if running == nil, sessions.isEmpty {
            VStack(alignment: .leading, spacing: 10) {
                Text(L10n.trainingWidgetEmpty)
                    .ledgerType(.label)
                    .foregroundStyle(Ledger.secondary)
                NavigationLink { TrainingView() } label: { Text(L10n.trainingWidgetLog) }
                    .buttonStyle(.ledgerSecondary)
                    .accessibilityIdentifier("today.training.log")
            }
            .padding(.top, 10)
        }
    }

    private func runningRow(_ workout: WorkoutState, library: TrainingLibrary, divider: Bool) -> some View {
        let names = TrainingFormat.exerciseNames(workout.doc.items, library: library)
        let since = L10n.trainingRunningSince(TrainingFormat.time(workout.startedAt))
        return TrainingRow(
            title: names.isEmpty ? L10n.trainingRunningEmpty : names,
            subtitle: "\(L10n.trainingRunning) · \(since)",
            titleType: .body,
            divider: divider
        )
    }

    private func row(_ session: TrainingSession, library: TrainingLibrary, divider: Bool) -> some View {
        TrainingRow(
            title: TrainingFormat.title(of: session, library: library),
            subtitle: session.isLive(at: now)
                ? L10n.trainingOtherDevice : TrainingFormat.summary(of: session, library: library),
            value: session.endedAt == nil ? "–" : TrainingFormat.duration(minutes: session.durationMinutes),
            titleType: .body,
            divider: divider
        )
    }
}
