import SwiftUI

/// Asks during a rest, the moment it is about, until notifications are allowed or it is put away.
struct WorkoutAlertNotice: View {
    @Environment(WorkoutAlerts.self) private var alerts: WorkoutAlerts?

    var body: some View {
        if let alerts, alerts.isAllowed == false, !alerts.isNoticeDismissed {
            LedgerNotice(L10n.trainingAlertNotifications, systemImage: "bell") {
                HStack(spacing: 10) {
                    Button(L10n.trainingAlertAllow) { Task { await alerts.allow() } }
                        .buttonStyle(.ledgerSecondary)
                    Button(L10n.notNow) { alerts.dismissNotice() }
                        .buttonStyle(.ledgerQuiet)
                }
                .controlSize(.small)
            }
            .padding(.bottom, 18)
        }
    }
}

/// The same in the settings, where it stays until it is allowed.
struct WorkoutAlertRow: View {
    @Environment(WorkoutAlerts.self) private var alerts: WorkoutAlerts?

    var body: some View {
        if let alerts, alerts.isAllowed == false {
            SettingActionRow(L10n.trainingAlert, supportingText: L10n.trainingAlertNotifications) {
                Task { await alerts.allow() }
            }
        }
    }
}

extension View {
    /// Looks whether notifications are allowed, again whenever the app comes back.
    func looksForAlertAccess() -> some View {
        modifier(AlertAccess())
    }

    /// While this view is there, the workout tells the end of a rest itself.
    func watchesWorkout() -> some View {
        modifier(WatchedWorkout())
    }

    /// Opens the running workout when its notification is tapped, over whatever is shown, and
    /// then the finished one.
    func opensWorkoutFromAlerts() -> some View {
        modifier(WorkoutFromAlert())
    }
}

private struct AlertAccess: ViewModifier {
    @Environment(WorkoutAlerts.self) private var alerts: WorkoutAlerts?
    @Environment(\.scenePhase) private var scenePhase

    func body(content: Content) -> some View {
        content.task(id: scenePhase) {
            if scenePhase == .active { await alerts?.refreshAccess() }
        }
    }
}

private struct WatchedWorkout: ViewModifier {
    @Environment(WorkoutAlerts.self) private var alerts: WorkoutAlerts?
    @Environment(\.scenePhase) private var scenePhase

    func body(content: Content) -> some View {
        content
            .looksForAlertAccess()
            .onAppear { alerts?.isOnScreen = true }
            .onDisappear { alerts?.isOnScreen = false }
            .onChange(of: scenePhase, initial: true) { _, phase in
                if phase == .active { alerts?.clearDelivered() }
            }
    }
}

private struct WorkoutFromAlert: ViewModifier {
    @Environment(DeepLinkRouter.self) private var router
    @Environment(WorkoutStore.self) private var workoutStore
    @State private var isShown = false
    /// Finished just now; its screen opens once the workout is gone.
    @State private var finished: TrainingSession?
    @State private var opened: TrainingSession?

    func body(content: Content) -> some View {
        content
            .onChange(of: router.workoutRequested, initial: true) { _, isRequested in
                guard isRequested else { return }
                router.workoutRequested = false
                isShown = workoutStore.workout != nil
            }
            .fullScreenCover(isPresented: $isShown, onDismiss: openFinished) {
                WorkoutView { finished = $0 }
                    .ledgerSheet()
            }
            .sheet(item: $opened) { session in
                NavigationStack { TrainingSessionView(sessionId: session.id) }
                    .presentationDragIndicator(.visible)
                    .ledgerSheet()
            }
    }

    private func openFinished() {
        opened = finished
        finished = nil
    }
}
