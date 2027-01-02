import Foundation
import UserNotifications

/// The Sendable slice of a delivered reminder that the main actor actually needs.
///
/// `UNNotificationResponse` and its content are not Sendable, so nothing from the
/// notification itself can cross an isolation boundary — the delegate pulls out these
/// plain values first and hands those over instead.
struct SupplementReminderPayload {
    /// Which notification this came from. The delegate is shared across every
    /// category the app posts — `UNUserNotificationCenter.delegate` is a single
    /// slot — so a body tap has to be told apart by category, not by action.
    let category: String
    let supplementId: String?
    /// `yyyy-MM-dd` day the reminder was scheduled for; nil on notifications delivered
    /// by a version that didn't attach it.
    let date: String?
    let title: String
    let body: String
}

/// Handles taps and action buttons on supplement reminders.
///
/// A retained `NSObject` singleton rather than an `@UIApplicationDelegateAdaptor`:
/// `UNUserNotificationCenter.delegate` is a **weak** reference, so a locally-scoped
/// delegate would be deallocated and silently stop receiving callbacks — the classic bug
/// here. It's assigned in `BissbilanzApp.init` because the delegate must exist before
/// launch completes, or an action tap that cold-launches the app is dropped (the same
/// constraint `BackgroundRefresher.register` documents).
///
/// The protocol's methods are called from an arbitrary context with non-Sendable
/// arguments, so they are `nonisolated` and hop to the main actor themselves. All mutable
/// state is `@MainActor`-isolated, which is what makes the `@unchecked Sendable`
/// conformance sound.
///
/// The **completion-handler** protocol variants are implemented deliberately, not the
/// `async` ones: the compiler thunk for an async delegate method invokes the framework's
/// completion on the Swift concurrency executor (a background thread), and UIKit's
/// post-response snapshot/state-restoration work then runs there and crashes with
/// `NSInternalInconsistencyException: Call must be made on main thread` (BISSBILANZ-2N,
/// notification tap on cold launch). Invoking the handler from the main actor keeps that
/// follow-up work on the main thread.
final class SupplementNotificationDelegate: NSObject, UNUserNotificationCenterDelegate, @unchecked Sendable {
    static let shared = SupplementNotificationDelegate()

    @MainActor private var repository: SupplementRepository?
    @MainActor private var reminderRepository: ReminderRepository?
    @MainActor private var weightRepository: WeightRepository?
    @MainActor private var sleepRepository: SleepRepository?
    @MainActor private var entryRepository: EntryRepository?
    @MainActor private var workoutAlerts: WorkoutAlerts?
    @MainActor private var router: DeepLinkRouter?

    @MainActor
    func configure(
        repository: SupplementRepository,
        reminderRepository: ReminderRepository,
        weightRepository: WeightRepository,
        sleepRepository: SleepRepository,
        entryRepository: EntryRepository,
        workoutAlerts: WorkoutAlerts,
        router: DeepLinkRouter
    ) {
        self.repository = repository
        self.reminderRepository = reminderRepository
        self.weightRepository = weightRepository
        self.sleepRepository = sleepRepository
        self.entryRepository = entryRepository
        self.workoutAlerts = workoutAlerts
        self.router = router
    }

    /// Show reminders that fire while the app is open — otherwise a user watching the
    /// screen at 08:00 concludes reminders are broken. The end of a rest is not shown over the
    /// workout, which tells it itself.
    nonisolated func userNotificationCenter(
        _: UNUserNotificationCenter,
        willPresent notification: UNNotification,
        withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
    ) {
        let isWorkout = notification.request.content.categoryIdentifier == WorkoutAlerts.categoryIdentifier
        let completion = UncheckedSendable(completionHandler)
        Task { @MainActor in
            if isWorkout {
                completion.value(workoutAlerts?.isWatched == true ? [] : [.banner, .sound, .list])
                return
            }
            await refill()
            completion.value([.banner, .sound, .list])
        }
    }

    nonisolated func userNotificationCenter(
        _: UNUserNotificationCenter,
        didReceive response: UNNotificationResponse,
        withCompletionHandler completionHandler: @escaping () -> Void
    ) {
        let content = response.notification.request.content
        let category = content.categoryIdentifier
        let action = response.actionIdentifier
        let completion = UncheckedSendable(completionHandler)

        if category == ReminderScheduler.categoryIdentifier {
            let payload = ReminderNotificationPayload(
                reminderId: content.userInfo[ReminderScheduler.userInfoReminderId] as? String,
                kind: content.userInfo[ReminderScheduler.userInfoKind] as? String,
                date: content.userInfo[ReminderScheduler.userInfoDate] as? String,
                title: content.title,
                body: content.body
            )
            Task { @MainActor in
                await handleReminder(action: action, payload: payload)
                await refill()
                completion.value()
            }
            return
        }

        if category == WorkoutAlerts.categoryIdentifier {
            Task { @MainActor in
                if workoutAlerts?.isOnScreen != true { router?.workoutRequested = true }
                completion.value()
            }
            return
        }

        let payload = SupplementReminderPayload(
            category: category,
            supplementId: content.userInfo[SupplementReminderScheduler.userInfoSupplementId] as? String,
            date: content.userInfo[SupplementReminderScheduler.userInfoDate] as? String,
            title: content.title,
            body: content.body
        )
        Task { @MainActor in
            await handle(action: action, payload: payload)
            // A notification interaction is one of the few reliable chances to run, so top the
            // rolling window back up while we have it.
            await refill()
            completion.value()
        }
    }

    @MainActor
    private func handle(action: String, payload: SupplementReminderPayload) async {
        switch action {
        case SupplementReminderScheduler.takenAction:
            if let supplementId = payload.supplementId, let repository {
                // Optimistic local write plus a queued upload, no network — which is what
                // makes this safe inside a background action's short execution budget.
                // Going through the repository is also what puts an offline tap in the
                // sync queue; the server's partial unique index makes a redelivered log
                // idempotent. `logSupplement` cancels that day's remaining reminders
                // itself. The payload date, not today: acting after midnight must log
                // the day the reminder fired.
                do {
                    try await repository.logSupplement(
                        id: supplementId, date: payload.date ?? DateFormatting.today
                    )
                } catch {
                    ErrorReporter.captureWarning("Logging a supplement from a reminder action failed", context: ["reason": ErrorReporter.reason(for: error)])
                }
            }

        case SupplementReminderScheduler.snoozeAction:
            SupplementReminderScheduler.snooze(payload)

        case SupplementReminderScheduler.skipAction:
            if let supplementId = payload.supplementId {
                // Same rule as Mark taken: the skip belongs to the reminder's day.
                let day = payload.date.flatMap { DateFormatting.date(from: $0) } ?? Date()
                SupplementReminderSkips.markSkipped(supplementId: supplementId, on: day)
                await SupplementReminderScheduler.cancelToday(supplementId: supplementId, on: day)
            }

        case UNNotificationDefaultActionIdentifier:
            router?.pending = payload.category == AiTaskNotifier.categoryIdentifier
                ? .aiTasks
                : .supplements

        default:
            break
        }
    }

    @MainActor
    private func handleReminder(action: String, payload: ReminderNotificationPayload) async {
        switch action {
        case ReminderScheduler.snoozeAction:
            ReminderScheduler.snooze(payload)

        case ReminderScheduler.skipAction:
            if let reminderId = payload.reminderId {
                // Same rule as the supplement skip action: the skip belongs to
                // the reminder's day, not the tap time.
                let day = payload.date.flatMap { DateFormatting.date(from: $0) } ?? Date()
                ReminderSkips.markSkipped(reminderId: reminderId, on: day)
                await ReminderScheduler.cancelToday(reminderId: reminderId, on: day)
            }

        case UNNotificationDefaultActionIdentifier:
            router?.pending = Self.destination(forKind: payload.kind)

        default:
            break
        }
    }

    private static func destination(forKind kind: String?) -> DeepLink {
        switch kind {
        case ReminderKind.weight.rawValue: .weight
        case ReminderKind.sleep.rawValue: .sleep
        default: .dashboard
        }
    }

    @MainActor
    private func refill() async {
        guard let repository else { return }
        let reminders: ReminderScheduler.SchedulingDependencies?
        if let reminderRepository, let weightRepository, let sleepRepository, let entryRepository {
            reminders = ReminderScheduler.SchedulingDependencies(
                reminderRepository: reminderRepository,
                weightRepository: weightRepository,
                sleepRepository: sleepRepository,
                entryRepository: entryRepository
            )
        } else {
            reminders = nil
        }
        await SupplementReminderScheduler.refill(supplementRepository: repository, reminders: reminders)
    }
}

/// Wraps a value the compiler can't prove `Sendable` (here, the framework's completion
/// closure) so it can cross into a `@Sendable` task. Safe because the wrapped closure is
/// only ever invoked once, from the main actor — which is the whole point (see the class
/// doc). Same pattern as `PhoneWatchConnectivity`'s private wrapper.
private struct UncheckedSendable<Value>: @unchecked Sendable {
    let value: Value
    init(_ value: Value) {
        self.value = value
    }
}
