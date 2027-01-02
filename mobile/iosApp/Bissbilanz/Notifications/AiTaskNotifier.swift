import Foundation
import UserNotifications

/// Tells the user the assistant gave up on a meal they sent it, or that Claude
/// answered a reply they sent about one.
///
/// Those are the AI task outcomes worth interrupting for: a completion speaks for
/// itself as new diary entries, whereas a dismissal means the meal was never logged
/// and an answer is the result of something the user asked for.
///
/// Unlike supplement reminders these fire immediately (a 1s interval trigger, the
/// shortest the framework allows) rather than being scheduled ahead, so they barely
/// touch the system's 64-slot pending budget — but a burst is still capped.
enum AiTaskNotifier {
    static let categoryIdentifier = "AI_TASK_DISMISSED"
    static let identifierPrefix = "aitask-"
    static let userInfoTaskId = "aiTaskId"

    /// Never register a category for this: it has no actions, so it would gain nothing
    /// in `NotificationCategories`. An unregistered identifier still reaches the
    /// delegate on the content, which is all we read.
    private static let burstCap = 10

    /// Ids already announced on this device, tracked in one array-valued default rather
    /// than found by scanning: `dictionaryRepresentation()` materialises every key in
    /// every domain in the search list, and this runs on every foreground and every
    /// background refresh.
    private static let notifiedKey = "ai_task_notified_ids"
    /// Enough to cover the server's 30-day retention without unbounded growth.
    private static let notifiedCap = 200

    /// Posts one notification per dismissal this device has not announced yet.
    ///
    /// Server-side acknowledgement is what clears the badge, and that only happens when
    /// the user opens the list — so without this local record every refresh in between
    /// would re-raise the same notification.
    /// Asks for notification permission at the moment of intent — when the user opens
    /// the AI Tasks list. Without this the feature is silent for anyone who never added
    /// a supplement reminder, which is the only other place the app asks.
    @discardableResult
    static func requestAuthorizationIfNeeded() async -> Bool {
        await SupplementReminderScheduler.requestAuthorizationIfNeeded()
    }

    static func notifyNewDismissals(_ tasks: [AiTask]) async {
        let unread = tasks.filter(\.isUnreadDismissal)
        guard !unread.isEmpty else {
            prune(knownIds: Set(tasks.map(\.id)))
            return
        }
        guard await SupplementReminderScheduler.authorizationStatus() == .authorized else { return }

        var notified = storedNotifiedIds()
        let fresh = unread.filter { !notified.contains($0.id) }.prefix(burstCap)
        guard !fresh.isEmpty else {
            prune(knownIds: Set(tasks.map(\.id)))
            return
        }

        for task in fresh {
            let content = UNMutableNotificationContent()
            content.title = L10n.aiTaskDismissedTitle
            let summary = task.resultSummary.flatMap { $0.isEmpty ? nil : $0 }
            content.body = summary ?? L10n.aiTaskDismissedBodyFallback
            content.sound = .default
            content.categoryIdentifier = categoryIdentifier
            content.userInfo = [userInfoTaskId: task.id]

            let request = UNNotificationRequest(
                identifier: "\(identifierPrefix)\(task.id)",
                content: content,
                // Must be > 0; this is "as soon as possible".
                trigger: UNTimeIntervalNotificationTrigger(timeInterval: 1, repeats: false)
            )
            // The completion-handler form: `add(_:)`'s async form would send a
            // non-Sendable UNNotificationRequest across an isolation boundary.
            UNUserNotificationCenter.current().add(request, withCompletionHandler: nil)
            notified.append(task.id)
        }

        store(notified, knownIds: Set(tasks.map(\.id)))
    }

    /// Claude's answers already announced on this device, by message id — the
    /// same once-per-device record as `notifiedKey`, kept apart so pruning one
    /// never touches the other.
    static let notifiedRepliesKey = "ai_task_reply_notified_ids"
    static let replyIdentifierPrefix = "aitask-reply-"

    struct ReplyAnnouncement: Equatable {
        let taskId: String
        let messageId: String
        let text: String
    }

    /// Posts one notification per unread answer of Claude this device has not
    /// announced yet. The answer stays unread until the list shows it, so the
    /// user's other devices still get to tell them too. Taps open AI Tasks
    /// through the same category as a dismissal.
    static func notifyNewReplies(_ tasks: [AiTask]) async {
        guard !AiTaskThreadChanges.unreadReplyIds(in: tasks).isEmpty else {
            recordReplyAnnouncements(for: [], in: tasks, defaults: .standard)
            return
        }
        guard await SupplementReminderScheduler.authorizationStatus() == .authorized else { return }

        let fresh = freshReplies(in: tasks, notified: Set(storedNotifiedReplyIds(defaults: .standard)))
        for reply in fresh {
            let content = UNMutableNotificationContent()
            content.title = L10n.aiTasksReplyNotificationTitle
            content.body = reply.text
            content.sound = .default
            content.categoryIdentifier = categoryIdentifier
            content.userInfo = [userInfoTaskId: reply.taskId]
            let request = UNNotificationRequest(
                identifier: "\(replyIdentifierPrefix)\(reply.messageId)",
                content: content,
                trigger: UNTimeIntervalNotificationTrigger(timeInterval: 1, repeats: false)
            )
            UNUserNotificationCenter.current().add(request, withCompletionHandler: nil)
        }
        recordReplyAnnouncements(for: fresh, in: tasks, defaults: .standard)
    }

    /// Unread answers not announced yet, oldest first within each task, at most `burstCap`.
    static func freshReplies(in tasks: [AiTask], notified: Set<String>) -> [ReplyAnnouncement] {
        var fresh: [ReplyAnnouncement] = []
        for task in tasks {
            for message in task.claudeThread?.unreadAnswers ?? [] where !notified.contains(message.id) {
                fresh.append(ReplyAnnouncement(taskId: task.id, messageId: message.id, text: message.text))
            }
        }
        return Array(fresh.prefix(burstCap))
    }

    /// Adds the announced answers to the record and drops ids the list no
    /// longer holds — except against an empty list, which a failed or not yet
    /// run refresh looks identical to (see `store(_:knownIds:)`).
    static func recordReplyAnnouncements(
        for announced: [ReplyAnnouncement],
        in tasks: [AiTask],
        defaults: UserDefaults
    ) {
        var ids = storedNotifiedReplyIds(defaults: defaults)
        ids.append(contentsOf: announced.map(\.messageId))
        if !tasks.isEmpty {
            var known = Set<String>()
            for task in tasks {
                for message in task.claudeThread?.messages ?? [] {
                    known.insert(message.id)
                }
            }
            ids = ids.filter { known.contains($0) }
        }
        defaults.set(Array(ids.suffix(notifiedCap)), forKey: notifiedRepliesKey)
    }

    static func storedNotifiedReplyIds(defaults: UserDefaults) -> [String] {
        defaults.stringArray(forKey: notifiedRepliesKey) ?? []
    }

    /// The server refused a meal nobody is looking at; in the foreground the list
    /// shows it itself.
    static func notifyUploadFailed(description: String?) async {
        await notifyRefused(title: L10n.aiTaskUploadFailedTitle, body: description ?? "", opensTasks: true)
    }

    static func notifyReplyRefused(text: String) async {
        await notifyRefused(title: L10n.offlineReplyRefused, body: text, opensTasks: true)
    }

    static func notifyChangeRefused() async {
        await notifyRefused(title: L10n.offlineChangeRefused, body: L10n.offlineTaskChanged, opensTasks: true)
    }

    static func notifyChatMessageRefused(text: String) async {
        await notifyRefused(title: L10n.offlineChatRefused, body: text, opensTasks: false)
    }

    private static func notifyRefused(title: String, body: String, opensTasks: Bool) async {
        guard await SupplementReminderScheduler.authorizationStatus() == .authorized else { return }
        let content = UNMutableNotificationContent()
        content.title = title
        content.body = body.isEmpty ? L10n.aiTaskUploadFailedBody : body
        content.sound = .default
        if opensTasks {
            content.categoryIdentifier = categoryIdentifier
        }
        let request = UNNotificationRequest(
            identifier: "\(identifierPrefix)upload-failed-\(UUID().uuidString)",
            content: content,
            trigger: UNTimeIntervalNotificationTrigger(timeInterval: 1, repeats: false)
        )
        UNUserNotificationCenter.current().add(request, withCompletionHandler: nil)
    }

    private static func prune(knownIds: Set<String>) {
        store(storedNotifiedIds(), knownIds: knownIds)
    }

    /// Drops ids the server no longer returns so the list cannot grow without bound as
    /// resolved tasks are cleaned up after 30 days.
    ///
    /// Pruning is skipped when `knownIds` is empty: a failed or not-yet-run refresh
    /// looks identical to "no tasks exist", and pruning against that would clear the
    /// whole record and re-announce every dismissal on the next successful pull.
    private static func store(_ ids: [String], knownIds: Set<String>) {
        guard !knownIds.isEmpty else {
            UserDefaults.standard.set(Array(ids.suffix(notifiedCap)), forKey: notifiedKey)
            return
        }
        let kept = Array(ids.filter { knownIds.contains($0) }.suffix(notifiedCap))
        UserDefaults.standard.set(kept, forKey: notifiedKey)
    }

    private static func storedNotifiedIds() -> [String] {
        UserDefaults.standard.stringArray(forKey: notifiedKey) ?? []
    }
}
