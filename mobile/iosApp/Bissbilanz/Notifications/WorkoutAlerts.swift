import Foundation
import Observation
import UIKit
import UserNotifications

/// The news that a rest or a timed set is over, for when the workout is not on the screen.
struct WorkoutAlert: Equatable, Sendable {
    enum Kind: String, CaseIterable, Sendable {
        case hold
        case rest

        /// One of each at most, so a new one takes the place of the last.
        var identifier: String {
            "workout-\(rawValue)"
        }
    }

    let kind: Kind
    let at: Int64
    /// The set that was held, or the one after the rest: "Bench press · Set 2 of 3".
    let text: String

    init(_ kind: Kind, at: Int64, _ item: TrainingItem, _ set: TrainingSet) {
        self.kind = kind
        self.at = at
        let position = TrainingFormat.position(of: set, in: item)
        let label = set.isWarmup
            ? L10n.trainingWarmupOf(position.number, position.count)
            : L10n.trainingSetOf(position.number, position.count)
        text = "\(item.name) · \(label)"
    }

    var title: String {
        kind == .hold ? L10n.trainingTimeUp : L10n.trainingRestOver
    }
}

extension WorkoutState {
    /// What ends by itself while nobody touches the workout: the running hold and the rest after
    /// it, or the running rest.
    func alerts(at now: Int64) -> [WorkoutAlert] {
        var alerts: [WorkoutAlert] = []
        var state = settled(at: now)
        var time = now
        if let hold = state.hold, let end = hold.endsAt, let held = state.findSet(hold.setId) {
            time = WorkoutInstant.millis(end)
            alerts.append(WorkoutAlert(.hold, at: time, held.item, held.set))
            state = state.settled(at: time)
        }
        if state.phase(at: time) == .resting, let rest = state.rest, let setId = state.nextSetId,
           let next = state.findSet(setId)
        {
            alerts.append(WorkoutAlert(.rest, at: WorkoutInstant.millis(rest.endsAt), next.item, next.set))
        }
        return alerts
    }
}

/// Keeps a notification on the end of what runs in the workout. The workout on the screen counts
/// down, sounds and vibrates itself, so nothing is shown then (`isWatched`).
@MainActor
@Observable
final class WorkoutAlerts {
    /// Without actions, so it is not in `NotificationCategories`; the delegate reads it only.
    nonisolated static let categoryIdentifier = "WORKOUT"
    private nonisolated static let dismissedKey = "workout_alerts_dismissed"

    /// nil until the system was asked.
    private(set) var isAllowed: Bool?
    /// The user does not want to be asked during a workout again.
    private(set) var isNoticeDismissed: Bool
    @ObservationIgnored var isOnScreen = false

    @ObservationIgnored private var workout: WorkoutState?
    /// nil until the first workout or its end: an earlier launch may have left notifications.
    @ObservationIgnored private var scheduled: [WorkoutAlert]?
    @ObservationIgnored private let defaults: UserDefaults

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        isNoticeDismissed = defaults.bool(forKey: Self.dismissedKey)
    }

    var isWatched: Bool {
        isOnScreen && UIApplication.shared.applicationState == .active
    }

    /// Moves the notifications to the end of what runs now; nil when no workout does.
    func follow(_ workout: WorkoutState?) {
        self.workout = workout
        let now = WorkoutInstant.millis(AppClock.now)
        let next = workout?.alerts(at: now) ?? []
        guard next != scheduled else { return }
        scheduled = next
        let center = UNUserNotificationCenter.current()
        center.removePendingNotificationRequests(withIdentifiers: WorkoutAlert.Kind.allCases.map(\.identifier))
        clearDelivered()
        for alert in next {
            center.add(Self.request(for: alert, at: now), withCompletionHandler: nil)
        }
    }

    func clearDelivered() {
        UNUserNotificationCenter.current()
            .removeDeliveredNotifications(withIdentifiers: WorkoutAlert.Kind.allCases.map(\.identifier))
    }

    private static func request(for alert: WorkoutAlert, at now: Int64) -> UNNotificationRequest {
        let content = UNMutableNotificationContent()
        content.title = alert.title
        content.body = alert.text
        content.sound = .default
        content.categoryIdentifier = categoryIdentifier
        return UNNotificationRequest(
            identifier: alert.kind.identifier,
            content: content,
            trigger: UNTimeIntervalNotificationTrigger(
                timeInterval: max(1, Double(alert.at - now) / 1000), repeats: false
            )
        )
    }

    // MARK: - Permission

    func refreshAccess() async {
        isAllowed = await SupplementReminderScheduler.authorizationStatus() == .authorized
    }

    /// Asks the system, or opens its settings where it does not ask again.
    func allow() async {
        if await SupplementReminderScheduler.authorizationStatus() == .denied {
            openSettings()
            return
        }
        isAllowed = await SupplementReminderScheduler.requestAuthorizationIfNeeded()
        // What was scheduled without the permission is not there.
        scheduled = nil
        follow(workout)
    }

    private func openSettings() {
        guard let url = URL(string: UIApplication.openSettingsURLString) else { return }
        UIApplication.shared.open(url)
    }

    func dismissNotice() {
        isNoticeDismissed = true
        defaults.set(true, forKey: Self.dismissedKey)
    }
}
