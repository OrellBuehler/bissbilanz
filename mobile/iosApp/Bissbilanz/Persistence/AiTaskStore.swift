import Foundation
import Observation
import UIKit

/// What the capture sheet hands over; the photos are still `UIImage`s because
/// encoding them belongs off the main thread, in the outbox.
struct AiTaskUploadDraft: Sendable {
    var description: String?
    var images: [UIImage]
    var date: String
    var mealType: String?
    var eatenAt: String?
}

/// A meal the server does not have yet.
struct PendingAiTaskUpload: Identifiable, Equatable {
    let id: String
    var description: String?
    var photoCount: Int
    var date: String
    var mealType: String?
    var eatenAt: String?
    var phase: OutboxPhase
}

/// A reply to Claude the server does not have yet.
struct AiTaskWaitingReply: Identifiable, Equatable {
    let id: String
    let text: String
    let phase: OutboxPhase
    /// Why the server did not take it.
    let failure: AiTaskReplyFailure?
}

/// How a change to a task ended: an edit, a dismissal, a deletion or an
/// accepted proposal.
enum AiTaskChangeResult: Equatable {
    case done
    /// Kept on the device and already shown; it goes out by itself.
    case waiting
    /// The task is not what it was when the change was made. The list was read
    /// again to show what the server has now.
    case conflict
    case failed
}

/// The user's AI tasks: the list as the server has it, and on top of it what
/// the user sent that the server does not have yet.
///
/// Meals, replies and changes all go through the app's `Outbox`: they are on
/// the device before the first request, photos included, wait there while the
/// server cannot be reached and go out by themselves. In Local mode there is
/// no server and the store stays empty.
@MainActor
@Observable
final class AiTaskStore {
    nonisolated static let lane = "ai-tasks"
    nonisolated static let conflictCode = "conflict"
    nonisolated static let invalidCode = "invalid"
    nonisolated static let failedCode = "failed"
    /// A meal that waited longer than this tells the server when it was made.
    nonisolated static let lateAfter: TimeInterval = 600
    private nonisolated static let snapshotName = "ai-tasks"

    private let api: BissbilanzAPI
    private let appMode: AppModeManager
    private let outbox: Outbox
    private let snapshots: SnapshotStore
    /// Holds which answers already re-pulled their day on this device.
    private let defaults: UserDefaults

    /// The list as the server had it at the last read.
    private var serverTasks: [AiTask] = []
    /// The server could not be reached at the last read, so the list is the
    /// copy of an earlier one.
    private(set) var isOutOfReach = false

    /// The tasks as they will be once the changes made here are through.
    var tasks: [AiTask] {
        Self.withChanges(serverTasks, from: outbox.items)
    }

    var pendingUploads: [PendingAiTaskUpload] {
        outbox.items.compactMap { item in
            guard case let .aiMeal(meal) = item.payload else { return nil }
            return PendingAiTaskUpload(
                id: item.id,
                description: meal.description,
                photoCount: item.photoCount,
                date: meal.date,
                mealType: meal.mealType,
                eatenAt: meal.eatenAt,
                phase: item.phase
            )
        }
    }

    /// Invoked after every successful `refresh()` — set once by the app so
    /// `AiTaskProcessor` can look for newly-pending tasks without this store
    /// needing to know that service exists (same escape-hatch shape as
    /// `SyncManager.onConflictResolved`). This one hook is what makes
    /// `AiTasksView` opening, the background refresh pull, and the foreground
    /// activation pull all double as `AiTaskProcessor` triggers — they each
    /// already call `refresh()` themselves.
    @ObservationIgnored var onRefreshed: (@MainActor () async -> Void)?

    /// Invoked with a task's date when Claude changed that meal's entries or a
    /// proposal of Claude was logged — set once by the app to re-pull the day.
    /// Foods arrive through the normal foods sync.
    @ObservationIgnored var onEntriesChanged: (@MainActor (String) async throws -> Void)?

    init(
        api: BissbilanzAPI,
        appMode: AppModeManager,
        outbox: Outbox,
        snapshots: SnapshotStore,
        defaults: UserDefaults = .standard
    ) {
        self.api = api
        self.appMode = appMode
        self.outbox = outbox
        self.snapshots = snapshots
        self.defaults = defaults
        outbox.handle(self)
        outbox.connectivity.addOnlineListener { [weak self] online in
            guard online, let self, isOutOfReach else { return }
            Task { await self.refreshQuietly(op: "refreshWhenOnline") }
        }
    }

    // MARK: - Meals

    /// Returns immediately, with whether the meal is on its way; otherwise it
    /// waits until the server can be reached.
    @discardableResult
    func enqueue(_ draft: AiTaskUploadDraft) -> Bool {
        let meal = OutboxMeal(
            date: draft.date, description: draft.description, mealType: draft.mealType, eatenAt: draft.eatenAt
        )
        let item = outbox.submit(lane: Self.lane, payload: .aiMeal(meal), images: draft.images)
        ErrorReporter.addBreadcrumb("AI task queued", category: "ai_task", data: [
            "upload_id": item.id,
            "photo_count": draft.images.count,
            "has_description": draft.description != nil,
            "date": draft.date,
        ])
        return item.phase == .sending
    }

    func retryUpload(id: String) {
        outbox.retry(id)
    }

    func discardUpload(id: String) {
        outbox.remove([id])
    }

    /// Whether sending the same bytes again can succeed. A 4xx says the payload
    /// itself was refused (bar the two transient ones), so nothing should
    /// keep re-sending it; everything else is the network or the server's day.
    nonisolated static func isRetryable(_ error: Error) -> Bool {
        switch error as? APIError {
        case .badRequest, .notFound, .gone, .conflict:
            false
        case let .serverError(code, _):
            code < 400 || code >= 500 || code == 408 || code == 429
        default:
            true
        }
    }

    var unreadDismissals: [AiTask] {
        tasks.filter(\.isUnreadDismissal)
    }

    /// A pending task Claude has queued, is running or is retrying, or a
    /// correction of a completed one in those states — the list is polled
    /// while this holds.
    var hasActiveClaudeWork: Bool {
        Self.hasPollableWork(in: tasks)
    }

    nonisolated static func hasPollableWork(in tasks: [AiTask]) -> Bool {
        AiTaskClaudeState.hasActiveWork(in: tasks) || AiTaskCorrectionState.hasPolledWork(in: tasks)
    }

    /// What waits on the user in the list — the AI tasks tab's badge. Read
    /// from what the store already holds; nothing is fetched for it.
    var attentionCount: Int {
        Self.attentionCount(tasks: tasks, uploads: pendingUploads)
    }

    var hasFailedUploads: Bool {
        Self.failedUploadCount(in: pendingUploads) > 0
    }

    /// An unread dismissal or answer, a proposal to review, or a meal the
    /// server refused.
    nonisolated static func attentionCount(tasks: [AiTask], uploads: [PendingAiTaskUpload]) -> Int {
        let waitingTasks = tasks.count { task in
            task.isUnreadDismissal || task.hasUnreadReplies || task.openProposal != nil
        }
        return waitingTasks + failedUploadCount(in: uploads)
    }

    nonisolated static func failedUploadCount(in uploads: [PendingAiTaskUpload]) -> Int {
        uploads.count { upload in
            upload.phase == .refused
        }
    }

    /// Bumped whenever a local accept or edit lands, and when a reply starts
    /// and lands, so a list read that started earlier (and may predate it) is
    /// dropped instead of undoing the change.
    @ObservationIgnored private var mutationGeneration = 0
    /// The first read of a launch has no earlier list to compare answers against.
    @ObservationIgnored private var hasReadList = false
    @ObservationIgnored private var lastRefreshAt: Date?
    @ObservationIgnored private var pollInFlight = false

    func refresh() async throws {
        guard let changedAnswers = try await readList() else { return }
        await finishRead(changedAnswers)
    }

    /// Reads and applies the list. Nil when there is no server or the read
    /// was dropped because a local change landed while it was out.
    private func readList() async throws -> [AiTaskChangedAnswer]? {
        guard !appMode.isLocal else { return nil }
        await showCopy()
        let generation = mutationGeneration
        let fetched: [AiTask]
        do {
            fetched = try await api.listAiTasks(limit: 100).tasks
        } catch {
            isOutOfReach = Outage.isOutage(error)
            throw error
        }
        guard generation == mutationGeneration else { return nil }
        isOutOfReach = false
        lastRefreshAt = Date()
        return apply(fetched)
    }

    /// The list an earlier run of the app read last, until this one has its own.
    private func showCopy() async {
        guard !hasReadList, serverTasks.isEmpty else { return }
        let generation = mutationGeneration
        guard let copy = await snapshots.load([AiTask].self, from: Self.snapshotName),
              generation == mutationGeneration, !hasReadList, serverTasks.isEmpty
        else { return }
        serverTasks = copy
    }

    private func show(_ tasks: [AiTask]) {
        serverTasks = tasks
        snapshots.save(tasks, as: Self.snapshotName)
    }

    /// What every applied read is followed by: re-pulling the days changing
    /// answers touched, then the processor hook.
    private func finishRead(_ changedAnswers: [AiTaskChangedAnswer]) async {
        await refreshEntries(for: changedAnswers)
        await onRefreshed?()
    }

    /// Two lists polling at once (one pushed in Settings, one opened from a
    /// notification) share one read: a tick is skipped while another is in
    /// flight or a read landed moments ago.
    func pollRefresh(now: Date = Date()) async throws {
        guard !pollInFlight else { return }
        if let last = lastRefreshAt, now.timeIntervalSince(last) < Self.pollMinimumGap { return }
        pollInFlight = true
        defer { pollInFlight = false }
        try await refresh()
    }

    nonisolated static let pollMinimumGap: TimeInterval = 5

    /// Swaps in a fresh list, settles replies it shows to have landed, and
    /// returns the answers whose day still has to be re-pulled on this device.
    private func apply(_ fetched: [AiTask]) -> [AiTaskChangedAnswer] {
        let previous = serverTasks
        let isFirstRead = !hasReadList
        hasReadList = true
        let knownIds = Set(AiTaskThreadChanges.messageIds(in: fetched))
        if !fetched.isEmpty {
            readReplyIds.formIntersection(knownIds)
        }
        show(AiTaskThreadChanges.maskingRead(fetched, read: readReplyIds))
        dropLandedReplies()
        let stored = Self.entriesRefreshedIds(defaults: defaults)
        let refreshed = AiTaskThreadChanges.pruned(stored, knownIds: knownIds, cap: Self.entriesRefreshedCap)
        if refreshed != stored {
            defaults.set(refreshed, forKey: Self.entriesRefreshedKey)
        }
        return AiTaskThreadChanges.changedAnswersToRefresh(
            previous: previous, next: fetched, isFirstRead: isFirstRead, alreadyRefreshed: Set(refreshed)
        )
    }

    /// Answers that already re-pulled their day on this device, so a cold
    /// start that finds them still unread does not repeat the work.
    nonisolated static let entriesRefreshedKey = "ai_task_entries_refreshed_reply_ids"
    nonisolated static let entriesRefreshedCap = 200

    nonisolated static func entriesRefreshedIds(defaults: UserDefaults) -> [String] {
        defaults.stringArray(forKey: entriesRefreshedKey) ?? []
    }

    /// Re-pulls each day once and records its answers only once that worked,
    /// so a failed pull is tried again on a later read.
    private func refreshEntries(for answers: [AiTaskChangedAnswer]) async {
        guard let hook = onEntriesChanged, !answers.isEmpty else { return }
        var dates: [String] = []
        for answer in answers where !dates.contains(answer.date) {
            dates.append(answer.date)
        }
        for date in dates {
            do {
                try await hook(date)
            } catch {
                // The entries request already reported itself; the day is
                // pulled again on a later read, or whenever it is opened.
                ErrorReporter.addBreadcrumb(
                    "AI task entries refresh failed",
                    category: "ai-task",
                    level: .warning,
                    data: ["date": date, "reason": ErrorReporter.reason(for: error)]
                )
                continue
            }
            let ids = answers.filter { $0.date == date }.map(\.messageId)
            let recorded = Self.entriesRefreshedIds(defaults: defaults) + ids
            defaults.set(Array(recorded.suffix(Self.entriesRefreshedCap)), forKey: Self.entriesRefreshedKey)
        }
    }

    /// Clears the unread badge for every resolved task. Called when the user opens the
    /// list — posting a notification does not count as reading it, which is what lets
    /// each of the user's devices announce the same dismissal once.
    /// `quiet` records a breadcrumb instead of a report, for the poll loop that
    /// retries on its next tick.
    func acknowledgeAll(quiet: Bool = false) async {
        guard !appMode.isLocal, !unreadDismissals.isEmpty else { return }
        do {
            try await api.acknowledgeAiTasks()
            try await refresh()
        } catch {
            // Leave the badge up rather than pretending it was read.
            if quiet {
                ErrorReporter.addBreadcrumb(
                    "AI task acknowledge failed",
                    category: "ai-task",
                    level: .warning,
                    data: ["reason": ErrorReporter.reason(for: error)]
                )
            } else {
                ErrorReporter.capture(error, context: ["op": "acknowledgeAiTasks"])
            }
        }
    }

    // MARK: - Replies to Claude

    /// Tasks with a reply whose answer the reply box waits for, so it shows it
    /// sending and a second tap cannot send it twice.
    private(set) var sendingReplies: Set<String> = []
    /// Answers this device marked read; a list read that started before the
    /// acknowledgement and lands after it must not show them unread again.
    @ObservationIgnored private var readReplyIds: Set<String> = []
    /// What each task's reply box holds, so it survives a tab switch or
    /// leaving the screen.
    private(set) var replyComposers: [String: AiTaskReplyComposer] = [:]

    func replyComposer(for taskId: String) -> AiTaskReplyComposer {
        replyComposers[taskId] ?? AiTaskReplyComposer()
    }

    /// Editing clears the last failure, unless the server asked to wait: the
    /// box keeps saying why Send is off until then.
    func setReplyText(_ text: String, for taskId: String, now: Date = Date()) {
        var composer = replyComposer(for: taskId)
        guard composer.text != text else { return }
        composer.text = text
        if !composer.isBlocked(at: now) {
            composer.failure = nil
        }
        replyComposers[taskId] = composer
    }

    /// The reply to a task that waits on the device, or that the server refused
    /// while nobody waited for the answer.
    func waitingReply(for taskId: String) -> AiTaskWaitingReply? {
        let found = outbox.items.first { !$0.isAwaited && $0.payload.aiReply?.taskId == taskId }
        guard let item = found, let reply = item.payload.aiReply else { return nil }
        return AiTaskWaitingReply(
            id: item.id,
            text: reply.text,
            phase: item.phase,
            failure: item.refusal.map { AiTaskReplyFailure(refusal: $0) }
        )
    }

    /// Puts a waiting reply back in the reply box, unless it is on its way
    /// right now.
    func editWaitingReply(for taskId: String) {
        guard let reply = waitingReply(for: taskId), reply.phase != .sending else { return }
        outbox.remove([reply.id])
        replyComposers[taskId] = AiTaskReplyComposer(text: reply.text)
        replySettles[taskId, default: 0] += 1
    }

    func discardWaitingReply(for taskId: String) {
        guard let reply = waitingReply(for: taskId), reply.phase != .sending else { return }
        outbox.remove([reply.id])
    }

    /// Sends a reply. Without an answer from the server it waits on the device
    /// (`waitingReply`) and goes out by itself; one the server refuses stays in
    /// the box with the reason.
    func sendReply(taskId: String, text: String, now: Date = Date()) async -> AiTaskReplySendResult {
        let reply = AiTaskReplyDraft.trimmed(text)
        guard !appMode.isLocal, !reply.isEmpty, !sendingReplies.contains(taskId),
              waitingReply(for: taskId) == nil, !replyComposer(for: taskId).isBlocked(at: now)
        else { return .skipped }
        var composer = replyComposer(for: taskId)
        composer.text = text
        composer.failure = nil
        composer.blockedUntil = nil
        replyComposers[taskId] = composer
        sendingReplies.insert(taskId)
        defer { sendingReplies.remove(taskId) }
        let payload = OutboxReply(taskId: taskId, text: reply, baseline: userMessageIds(taskId: taskId))
        switch await outbox.submitAndWait(lane: Self.lane, payload: .aiReply(payload)) {
        case .sent:
            return .sent
        case .waiting:
            settleComposer(taskId: taskId, sentText: reply)
            return .waiting
        case let .refused(refusal):
            let failure = AiTaskReplyFailure(refusal: refusal)
            if failure.refreshesList {
                await rereadAfterReply()
            }
            var failed = replyComposer(for: taskId)
            failed.failure = failure
            if let delay = failure.retryAfter {
                failed.blockedUntil = now.addingTimeInterval(delay)
            }
            replyComposers[taskId] = failed
            return .failed(failure)
        }
    }

    /// The server took the reply.
    private func take(_ receipt: AiTaskReplyReceipt, for reply: OutboxReply) {
        mutationGeneration += 1
        settleComposer(taskId: reply.taskId, sentText: reply.text)
        guard receipt.isReplay else {
            replaceTask(receipt.task)
            return
        }
        // The stored first answer is the task as it was back then; laid over
        // the list it would hide what happened since. Only if no read lands,
        // and the list does not show the reply yet, is it better than nothing:
        // it starts the poll.
        followUpTask = Task { [weak self] in
            guard let self else { return }
            let reread = await rereadAfterReply()
            let cached = serverTasks.first { $0.id == reply.taskId }?.claudeThread
            if !reread, !reply.landed(in: cached) {
                replaceTask(receipt.task)
            }
        }
    }

    private func userMessageIds(taskId: String) -> [String] {
        let messages = serverTasks.first(where: { $0.id == taskId })?.claudeThread?.messages ?? []
        return messages.filter(\.isFromUser).map(\.id)
    }

    private func replaceTask(_ task: AiTask) {
        guard let index = serverTasks.firstIndex(where: { $0.id == task.id }) else { return }
        var next = serverTasks
        next[index] = AiTaskThreadChanges.maskingRead([task], read: readReplyIds)[0]
        show(next)
    }

    /// The re-read a send makes. It applies the list and returns whether one
    /// landed; the diary pulls and the processor hook that follow every read
    /// run in a task of their own, so the reply box is not held in "sending"
    /// for an on-device run of an unrelated meal.
    @discardableResult
    private func rereadAfterReply() async -> Bool {
        do {
            guard let changedAnswers = try await readList() else { return false }
            followUpTask = Task { [weak self] in
                await self?.finishRead(changedAnswers)
            }
            return true
        } catch {
            // The thread catches up on the next read; the box keeps the text.
            ErrorReporter.addBreadcrumb(
                "AI task refresh after reply failed",
                category: "ai-task",
                level: .warning,
                data: ["reason": ErrorReporter.reason(for: error)]
            )
            return false
        }
    }

    /// The last read follow-up a send started, so tests can wait for it.
    @ObservationIgnored private(set) var followUpTask: Task<Void, Never>?

    /// A reply that waits for another attempt although the list shows that an
    /// earlier one landed, its answer lost, is done.
    private func dropLandedReplies() {
        let landed = outbox.items.filter { item in
            guard let reply = item.payload.aiReply, item.attempts > 0, !item.inFlight else { return false }
            return reply.landed(in: serverTasks.first { $0.id == reply.taskId }?.claudeThread)
        }
        outbox.remove(landed.map(\.id))
    }

    private func settleComposer(taskId: String, sentText: String) {
        guard var composer = replyComposers[taskId] else { return }
        if AiTaskReplyDraft.trimmed(composer.text) == sentText {
            replyComposers[taskId] = nil
            replySettles[taskId, default: 0] += 1
        } else {
            composer.failure = nil
            replyComposers[taskId] = composer
        }
    }

    /// Bumped whenever the store changes a box's text on its own, because the
    /// reply it held is on its way or came back to be edited. The only time the
    /// view copies the store's text back into the field; ordinary edits never
    /// round-trip.
    private(set) var replySettles: [String: Int] = [:]

    func replySettleCount(for taskId: String) -> Int {
        replySettles[taskId] ?? 0
    }

    /// Answers shown to the user and not acknowledged yet, oldest first.
    @ObservationIgnored private var pendingReadIds: [String] = []
    /// The one task sending `pendingReadIds`. The store owns it, so a view
    /// that disappears or re-renders cannot cancel an acknowledgement mid-request.
    @ObservationIgnored private var readTask: Task<Void, Never>?
    /// Answers the server refused to mark read for good, kept out of the queue.
    @ObservationIgnored private var rejectedReadIds: Set<String> = []

    /// Queues the given answers to be marked read with `replyIds` only, so no
    /// dismissal is acknowledged on the side, and starts sending if nothing is.
    /// A failed request leaves its answers queued and unread; the next call,
    /// even with no ids, tries them again. Returns the task sending them.
    @discardableResult
    func markRepliesRead(ids: [String]) -> Task<Void, Never>? {
        guard !appMode.isLocal else { return nil }
        for id in ids where !readReplyIds.contains(id) && !rejectedReadIds.contains(id) {
            if !pendingReadIds.contains(id) {
                pendingReadIds.append(id)
            }
        }
        if readTask == nil, !pendingReadIds.isEmpty {
            readTask = Task { [weak self] in
                await self?.sendPendingReads()
            }
        }
        return readTask
    }

    /// Sends the queue in requests of at most what the server takes, picking
    /// up answers queued while one was in flight, until it is empty.
    private func sendPendingReads() async {
        defer { readTask = nil }
        while !pendingReadIds.isEmpty {
            let chunk = Array(pendingReadIds.prefix(BissbilanzAPI.aiTaskAcknowledgeMaxIds))
            let sent = Set(chunk)
            do {
                try await api.acknowledgeAiTaskReplies(replyIds: chunk)
            } catch {
                guard AiTaskThreadChanges.isPermanentRejection(error) else {
                    // Transient: the answers stay queued and unread rather
                    // than pretending they were read, for the next call.
                    ErrorReporter.addBreadcrumb(
                        "AI task reply acknowledge failed",
                        category: "ai-task",
                        level: .warning,
                        data: ["reason": ErrorReporter.reason(for: error), "count": chunk.count]
                    )
                    return
                }
                // Refused for good: retrying would only hold up every answer
                // queued behind these. They stay unread and are not queued
                // again until the next launch.
                pendingReadIds.removeAll { sent.contains($0) }
                rejectedReadIds.formUnion(sent)
                ErrorReporter.captureWarning("AI task reply acknowledge rejected", context: [
                    "reason": ErrorReporter.reason(for: error),
                    "count": chunk.count
                ])
                continue
            }
            pendingReadIds.removeAll { sent.contains($0) }
            readReplyIds.formUnion(sent)
            show(AiTaskThreadChanges.maskingRead(serverTasks, read: sent))
        }
    }

    /// Forgets everything that belongs to the account: the list, the first
    /// read, the reply boxes, the read queue and the record of answers that
    /// re-pulled their day. What waits goes with `Outbox.clear`. Called on
    /// sign-out, account deletion and an app-mode change, so the next account's
    /// first read is not compared with this one's list. A list read still out
    /// is dropped.
    func resetAccountState() {
        mutationGeneration += 1
        snapshots.clear()
        serverTasks = []
        isOutOfReach = false
        hasReadList = false
        lastRefreshAt = nil
        replyComposers = [:]
        replySettles = [:]
        readReplyIds = []
        rejectedReadIds = []
        // A request already out finishes on its own; nothing new is queued behind it.
        pendingReadIds = []
        defaults.removeObject(forKey: Self.entriesRefreshedKey)
    }

    // MARK: - Changes

    func delete(id: String) async -> AiTaskChangeResult {
        // Nothing left to review once the task itself is gone.
        AiTaskDraftDisk.remove(taskId: id)
        return await submit(.delete, to: id)
    }

    func dismiss(id: String) async -> AiTaskChangeResult {
        await submit(.dismiss, to: id)
    }

    /// Logs the entries Claude proposed. `.conflict` means the proposal is no
    /// longer open or its items changed.
    func acceptProposal(id: String, itemIds: [String]) async -> AiTaskChangeResult {
        await submit(.accept(itemIds: itemIds), to: id)
    }

    /// Changes an open task. `patch.photoUrls` is set only when the photos
    /// change; `newImages` go behind `keptPhotoUrls`.
    ///
    /// Also drops any `AiTaskProcessor` review-first draft still on disk for
    /// this task: it was built from the description/photos as they stood
    /// before this edit, so confirming it now would log the wrong thing.
    /// `AiTaskProcessor` itself only ever checks for an existing draft before
    /// it starts processing a task, so this alone is enough to make the next
    /// trigger re-process the edited task from scratch instead of reusing a
    /// stale in-flight result — there is no separate "cancel the run in
    /// progress" needed for a single-user, single-device queue like this one.
    func edit(
        id: String,
        _ patch: AiTaskUpdate,
        keptPhotoUrls: [String] = [],
        newImages: [UIImage] = []
    ) async -> AiTaskChangeResult {
        AiTaskDraftDisk.remove(taskId: id)
        // The photos of an edit that waits exist nowhere else yet: a new list
        // of photos keeps them.
        let changesPhotos = patch.photoUrls != nil || !newImages.isEmpty
        let images = (changesPhotos ? imagesOfWaitingEdit(id) : []) + newImages
        return await submit(.edit(update: patch, keptPhotoUrls: keptPhotoUrls), to: id, images: images)
    }

    private func imagesOfWaitingEdit(_ taskId: String) -> [UIImage] {
        let edits = outbox.items.filter { item in
            guard case let .aiChange(id, .edit) = item.payload else { return false }
            return id == taskId && item.photoCount > 0
        }
        return edits.last.map { outbox.images(of: $0.id) } ?? []
    }

    private func submit(
        _ change: AiTaskChange,
        to id: String,
        images: [UIImage] = []
    ) async -> AiTaskChangeResult {
        guard !appMode.isLocal else { return .failed }
        let payload = OutboxPayload.aiChange(taskId: id, change: change)
        switch await outbox.submitAndWait(lane: Self.lane, payload: payload, images: images) {
        case .sent:
            return .done
        case .waiting:
            return .waiting
        case let .refused(refusal):
            guard refusal.code == Self.conflictCode else { return .failed }
            await rereadAfterReply()
            return .conflict
        }
    }

    /// Tasks with a change that waits for the server.
    func hasWaitingChange(_ taskId: String) -> Bool {
        outbox.items.contains { item in
            guard case let .aiChange(id, _) = item.payload else { return false }
            return id == taskId && item.refusal == nil && !item.isAwaited
        }
    }

    nonisolated static func withChanges(_ tasks: [AiTask], from items: [OutboxItem]) -> [AiTask] {
        var changes: [String: [AiTaskChange]] = [:]
        for item in items where item.refusal == nil && !item.isAwaited {
            if case let .aiChange(taskId, change) = item.payload {
                changes[taskId, default: []].append(change)
            }
        }
        guard !changes.isEmpty else { return tasks }
        return tasks.compactMap { task in
            var current: AiTask? = task
            for change in changes[task.id] ?? [] {
                current = current.flatMap { applying(change, to: $0) }
            }
            return current
        }
    }

    private nonisolated static func applying(_ change: AiTaskChange, to task: AiTask) -> AiTask? {
        var task = task
        switch change {
        case .delete:
            return nil
        case .dismiss:
            task.status = "dismissed"
            task.acknowledgedAt = task.updatedAt ?? task.date
        case .accept:
            task.status = "completed"
            task.claudeProcessing = nil
        case let .edit(update, _):
            if let description = update.description { task.description = description }
            if let date = update.date { task.date = date }
            if let mealType = update.mealType { task.mealType = mealType }
            if let eatenAt = update.eatenAt { task.eatenAt = eatenAt }
            if let photoUrls = update.photoUrls { task.photoUrls = photoUrls }
        }
        return task
    }

    /// Optimistically drops a task from the in-memory list right after
    /// `AiTaskProcessor` resolves it (completed or dismissed) — the server
    /// update itself may still be queued (a `.completeAiTask` sync op) or in
    /// flight, so without this a trigger landing before the next `refresh()`
    /// would see the task as still pending and could double-process it.
    func markResolvedLocally(id: String) {
        mutationGeneration += 1
        show(serverTasks.filter { $0.id != id })
    }
}

// MARK: - Sending

extension AiTaskStore: OutboxSender {
    func sends(_ payload: OutboxPayload) -> Bool {
        switch payload {
        case .aiMeal, .aiReply, .aiChange: true
        case .chatMessage, .chatRename, .chatDelete: false
        }
    }

    func send(_ item: OutboxItem) async throws -> OutboxAnswer {
        switch item.payload {
        case let .aiMeal(meal):
            return try await send(meal, as: item)
        case let .aiReply(reply):
            // A list read already in flight predates the reply; dropping it
            // keeps it from landing on top of the reply's own result.
            mutationGeneration += 1
            let receipt = try await api.replyToAiTask(
                id: reply.taskId, text: reply.text, idempotencyKey: item.key
            )
            return { [weak self] in self?.take(receipt, for: reply) }
        case let .aiChange(taskId, change):
            return try await send(change, to: taskId, as: item)
        case .chatMessage, .chatRename, .chatDelete:
            return {}
        }
    }

    private func send(_ meal: OutboxMeal, as item: OutboxItem) async throws -> OutboxAnswer {
        let photoUrls = try await outbox.photoNames(for: item)
        let created = try await api.createAiTask(
            AiTaskCreate(
                description: meal.description,
                photoUrls: photoUrls.isEmpty ? nil : photoUrls,
                date: meal.date,
                mealType: meal.mealType,
                eatenAt: meal.eatenAt ?? Self.capturedAt(meal, createdAt: item.createdAt),
                source: "ios"
            ),
            idempotencyKey: item.key
        )
        return { [weak self] in
            guard let self else { return }
            mutationGeneration += 1
            if !serverTasks.contains(where: { $0.id == created.id }) {
                show([created] + serverTasks)
            }
            followUpTask = Task { [weak self] in
                await self?.refreshQuietly(op: "refreshAfterMeal")
            }
        }
    }

    /// Without a time the server takes the moment a meal of today arrives,
    /// which is wrong for one that waited.
    nonisolated static func capturedAt(_ meal: OutboxMeal, createdAt: Date, now: Date = Date()) -> String? {
        guard now.timeIntervalSince(createdAt) > lateAfter, DateFormatting.isoDay(of: createdAt) == meal.date else {
            return nil
        }
        return DateFormatting.isoDateTimeString(from: createdAt)
    }

    private func send(
        _ change: AiTaskChange,
        to taskId: String,
        as item: OutboxItem
    ) async throws -> OutboxAnswer {
        let updated: AiTask
        switch change {
        case .delete:
            do {
                try await api.deleteAiTask(id: taskId, idempotencyKey: item.key)
            } catch APIError.notFound {
                ErrorReporter.addBreadcrumb("AI task already deleted", category: "ai-task")
            }
            return { [weak self] in
                guard let self else { return }
                mutationGeneration += 1
                show(serverTasks.filter { $0.id != taskId })
            }
        case .dismiss:
            updated = try await api.updateAiTask(
                id: taskId, AiTaskUpdate(status: "dismissed"), idempotencyKey: item.key
            )
        case let .accept(itemIds):
            updated = try await api.acceptAiTaskProposal(id: taskId, itemIds: itemIds, idempotencyKey: item.key)
        case let .edit(patch, keptPhotoUrls):
            let added = try await outbox.photoNames(for: item)
            var patch = patch
            if !added.isEmpty {
                patch.photoUrls = keptPhotoUrls + added
            }
            updated = try await api.updateAiTask(id: taskId, patch, idempotencyKey: item.key)
        }
        return { [weak self] in
            guard let self else { return }
            mutationGeneration += 1
            replaceTask(updated)
            if case .accept = change {
                pullEntries(of: updated.date)
            }
        }
    }

    /// The accepted proposal logged entries on that day.
    private func pullEntries(of date: String) {
        guard let hook = onEntriesChanged else { return }
        Task {
            do {
                try await hook(date)
            } catch {
                // The entries request already reported itself; the day is
                // pulled again whenever it is opened.
                ErrorReporter.addBreadcrumb(
                    "Entries refresh after proposal failed",
                    category: "ai-task",
                    level: .warning,
                    data: ["date": date, "reason": ErrorReporter.reason(for: error)]
                )
            }
        }
    }

    private func refreshQuietly(op: String) async {
        do {
            try await refresh()
        } catch {
            ErrorReporter.addBreadcrumb(
                "AI task refresh failed",
                category: "ai-task",
                level: .warning,
                data: ["op": op, "reason": ErrorReporter.reason(for: error)]
            )
        }
    }

    func refusal(of item: OutboxItem, after error: Error, isLast: Bool) -> OutboxRefusal? {
        if let failure = error as? AiTaskReplyFailure {
            return failure.refusal(isLast: isLast)
        }
        if Outage.isOutage(error) { return nil }
        guard let status = Outage.status(of: error), (400 ..< 500).contains(status) else {
            return isLast ? OutboxRefusal(code: Self.failedCode) : nil
        }
        if case let .aiChange(_, change) = item.payload, Self.isConflict(status, for: change) {
            return OutboxRefusal(code: Self.conflictCode, status: status)
        }
        return OutboxRefusal(code: status == 400 ? Self.invalidCode : Self.failedCode, status: status)
    }

    /// A proposal whose items changed answers 400 as well.
    private nonisolated static func isConflict(_ status: Int, for change: AiTaskChange) -> Bool {
        if case .accept = change, status == 400 { return true }
        return status == 404 || status == 409 || status == 410
    }

    func refusedLate(_ item: OutboxItem) {
        switch item.payload {
        case let .aiMeal(meal):
            // In the foreground the list and the tab's badge show it.
            guard UIApplication.shared.applicationState != .active else { return }
            Task { await AiTaskNotifier.notifyUploadFailed(description: meal.description) }
        case let .aiReply(reply):
            Task { await refreshQuietly(op: "refreshAfterRefusedReply") }
            guard UIApplication.shared.applicationState != .active else { return }
            Task { await AiTaskNotifier.notifyReplyRefused(text: reply.text) }
        case .aiChange:
            // The task changed elsewhere meanwhile: that stands, as for an edit
            // of the diary.
            outbox.remove([item.id])
            Task {
                await refreshQuietly(op: "refreshAfterRefusedChange")
                await AiTaskNotifier.notifyChangeRefused()
            }
        case .chatMessage, .chatRename, .chatDelete:
            break
        }
    }
}
