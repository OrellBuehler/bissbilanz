import Foundation
import Observation
import UIKit

/// The conversation the chat screen shows. A new chat carries an id the app
/// made up; it exists on the server once its first message goes out.
struct ChatRoute: Hashable, Identifiable {
    let id: String
    let isNew: Bool

    static func newChat() -> ChatRoute {
        ChatRoute(id: UUID().uuidString.lowercased(), isNew: true)
    }
}

/// The chat on screen makes way for another one, picked for shared photos.
struct ChatReplacement: Equatable {
    let shownId: String
    let route: ChatRoute
}

/// A message the server does not have yet: on screen at once, and kept on the
/// device with its id until the server took it, so a retry after a failure that
/// never got an answer is answered from the first attempt instead of starting a
/// second run.
struct ChatPendingMessage: Identifiable, Equatable {
    enum State: Equatable {
        case sending
        /// Goes out by itself once the server can be reached.
        case waiting
        case failed(ChatNotice)
    }

    let id: String
    /// The idempotency key: reused by every retry of this message.
    var messageId: String
    let conversationId: String
    let text: String
    let images: [UIImage]
    let context: ChatMessageContext
    var state: State
    /// An earlier attempt went out without an answer to read: the message may
    /// be on the server already.
    var mayHaveLanded = false
    /// Sent by "Try again" (`ChatStore.retryAnswer`) rather than typed.
    var isRetry = false
}

/// Photos shared from another app, waiting for the composer of the chat the
/// user picked for them.
struct ChatArrivingPhotos: Identifiable {
    let id = UUID()
    let conversationId: String
    let images: [UIImage]
}

enum ChatDetailState: Equatable {
    case idle
    case loading
    case loaded
    case failed(ChatNotice)
    /// Deleted (here or on another device), or never there.
    case missing
}

/// The open conversation is not what the server has now: it could not be
/// reached.
enum ChatSavedCopy: Equatable {
    case shown
    /// Nothing of it is on this device.
    case missing
}

/// How the open conversation follows its run.
enum ChatConnection: Equatable {
    case idle
    case connecting
    case live
    case reconnecting
    case polling
}

/// Only the seq of an event that could not be read, so the fold moves past it.
private struct ChatEventHeader: Decodable {
    let seq: Int
}

/// The assistant chat: the conversation list and the open conversation, folded
/// from its read and the events after it. What the user writes, renames or
/// deletes goes through the app's `Outbox` and waits there while the server
/// cannot be reached; the list and the chats read last stay readable meanwhile
/// (`SnapshotStore`). The open conversation follows its run over server-sent
/// events, falls back to polling when the stream keeps failing, and stops once
/// no run is active and no message waits for one, or the screen closes; a run
/// left behind, and the messages waiting behind it, are watched quietly until
/// they end, for the data they change.
@MainActor
@Observable
final class ChatStore {
    private let api: BissbilanzAPI
    private let appMode: AppModeManager
    private let preferences: PreferencesRepository
    private let outbox: Outbox
    private let snapshots: SnapshotStore
    private let defaults: UserDefaults

    /// Runs the refreshes a plan names; set once by the app. The second
    /// argument says whether the account the plan belongs to is still the
    /// signed-in one, so nothing of an old account is written after sign-out.
    @ObservationIgnored var refreshData: (@MainActor (ChatRefreshPlan, @MainActor () -> Bool) async -> Void)?

    /// Posted after the diary data the assistant changed was pulled again.
    nonisolated static let didChangeDataNotification = Notification.Name("ChatStoreDidChangeData")
    nonisolated static let draftsKey = "chat_drafts"
    nonisolated static let privacyAcknowledgedKey = "chat_privacy_acknowledged"
    nonisolated static let streamFailuresBeforePolling = 3
    /// How long polling stands in for a stream that failed, across follows.
    nonisolated static let pollingFallbackDuration: TimeInterval = 10 * 60
    nonisolated static let maxConsecutiveGaps = 3
    nonisolated static let activePollInterval: TimeInterval = 1.5
    nonisolated static let confirmationPollInterval: TimeInterval = 30
    /// A run left behind is polled this often, and for at most this long.
    nonisolated static let watchPollInterval: TimeInterval = 5
    nonisolated static let watchLimit: TimeInterval = 20 * 60
    nonisolated static let unreadableEventType = "unreadable"
    /// A server silent for this long does not keep back a chat that is on the
    /// device.
    nonisolated static let copyAfter: TimeInterval = 3
    nonisolated static let firstCatchUp: TimeInterval = 10
    nonisolated static let maxCatchUp: TimeInterval = 60
    nonisolated static let discardCheckLimit: TimeInterval = 5
    private nonisolated static let listSnapshot = "chats"

    // MARK: - State

    /// The list as the server had it at the last read.
    private var listed: [ChatConversationListItem] = []
    private(set) var hasLoadedList = false
    /// The server could not be reached at the last read of the list.
    private(set) var isListOutOfReach = false
    private(set) var listNotice: ChatNotice?

    private(set) var openId: String?
    private(set) var conversation: ChatConversation?
    private(set) var transcript = ChatTranscript()
    private(set) var detailState: ChatDetailState = .idle
    private(set) var connection: ChatConnection = .idle
    /// Set while the conversation on screen is not what the server has now.
    private(set) var savedCopy: ChatSavedCopy?
    /// A failure outside a send: a cancel, a re-read, the stream giving up, a
    /// run that ended without an answer.
    private(set) var notice: ChatNotice?
    private(set) var actionsInFlight: Set<String> = []
    private(set) var actionNotices: [String: ChatNotice] = [:]
    private(set) var isCancelling = false
    /// The waiting messages whose "Send again" is on its way.
    private(set) var resendingIds: Set<String> = []
    /// A chat the chat screen should open next, set by a photo share; the
    /// screen takes it (sets it back to nil) and shows the conversation.
    var requestedRoute: ChatRoute?
    /// The same for a share that arrives while a conversation is on screen:
    /// that conversation takes it.
    var replacement: ChatReplacement?
    private(set) var arrivingPhotos: ChatArrivingPhotos?

    @ObservationIgnored private var drafts: [String: String]
    @ObservationIgnored private var attachmentDrafts: [String: [UIImage]] = [:]
    /// Conversations the server is known to have, so a new chat is created once.
    @ObservationIgnored private var knownIds: Set<String> = []
    @ObservationIgnored private var isVisible = false
    @ObservationIgnored private var openGeneration = 0
    /// Bumped by `resetAccountState`; work that started for another account
    /// drops its result.
    @ObservationIgnored private var account = 0
    @ObservationIgnored private var followTask: Task<Void, Never>?
    @ObservationIgnored private var followToken = 0
    /// Reads the open conversation again until the server answers.
    @ObservationIgnored private var catchUpTask: Task<Void, Never>?
    /// Failed streams or polls in a row; an arriving event resets it.
    @ObservationIgnored private var followFailures = 0
    /// Set when the stream failed: polling stands in until then.
    @ObservationIgnored private var pollingUntil: Date?
    @ObservationIgnored private var retryBase: TimeInterval = 3
    @ObservationIgnored private var runWatches: [String: Task<Void, Never>] = [:]
    @ObservationIgnored private var pendingPlan = ChatRefreshPlan()
    /// The last accepted send per conversation, so a read that started before
    /// it cannot drop the message it just showed.
    @ObservationIgnored private var lastAccepted: [String: ChatMessageQueuedResponse] = [:]
    @ObservationIgnored private var flushTask: Task<Void, Never>?
    @ObservationIgnored private(set) var refreshTask: Task<Void, Never>?

    init(
        api: BissbilanzAPI,
        appMode: AppModeManager,
        preferences: PreferencesRepository,
        outbox: Outbox,
        snapshots: SnapshotStore,
        defaults: UserDefaults = .standard
    ) {
        self.api = api
        self.appMode = appMode
        self.preferences = preferences
        self.outbox = outbox
        self.snapshots = snapshots
        self.defaults = defaults
        drafts = defaults.dictionary(forKey: Self.draftsKey) as? [String: String] ?? [:]
        outbox.handle(self)
        outbox.connectivity.addOnlineListener { [weak self] online in
            if online {
                self?.catchUpNow()
            }
        }
    }

    private func isCurrent(_ account: Int) -> Bool {
        account == self.account
    }

    // MARK: - Capability

    /// The last known chat capability; nil means unknown, which lets the user
    /// try (a refused send brings the real one).
    var capability: ChatCapability? {
        preferences.claudeCapability?.chat
    }

    /// Today need not announce an assistant the user has opened.
    func settleUnlock() {
        preferences.settleAiUnlock()
    }

    var unavailableNotice: ChatNotice? {
        capability.flatMap(ChatNotice.forCapability)
    }

    /// The server takes a message while the assistant is busy.
    var canQueue: Bool {
        capability?.queue == true
    }

    /// As many messages wait, here and on the server, as the server takes.
    func isQueueFull(in conversationId: String) -> Bool {
        let onServer = openId == conversationId ? transcript.queued.count : 0
        let onDevice = pending.count { $0.conversationId == conversationId }
        return onServer + onDevice >= ChatLimits.maxQueuedMessages
    }

    /// Known to have no chat yet, as opposed to a list not loaded or failed.
    var hasNoConversations: Bool {
        hasLoadedList && listNotice == nil && conversations.isEmpty
    }

    private func adopt(_ capability: ChatCapability?) {
        guard let capability else { return }
        preferences.updateChatCapability(capability)
    }

    // MARK: - What waits for the server

    nonisolated static func lane(_ conversationId: String) -> String {
        "chat:\(conversationId)"
    }

    /// The messages of every chat the server does not have yet, oldest first.
    var pending: [ChatPendingMessage] {
        outbox.items.compactMap { item in
            guard let message = item.payload.chatMessage, !isShown(message) else { return nil }
            return ChatPendingMessage(
                id: item.id,
                messageId: message.messageId,
                conversationId: message.conversationId,
                text: message.text,
                images: outbox.images(of: item.id),
                context: message.context,
                state: Self.state(of: item),
                mayHaveLanded: item.attempts > 0 && !(400 ..< 500).contains(item.refusal?.status ?? 0),
                isRetry: message.isRetry
            )
        }
    }

    /// The open conversation shows it as the server's already.
    private func isShown(_ message: OutboxChatMessage) -> Bool {
        openId == message.conversationId && (
            transcript.messages.contains { $0.id == message.messageId }
                || transcript.queued.contains { $0.id == message.messageId }
        )
    }

    private nonisolated static func state(of item: OutboxItem) -> ChatPendingMessage.State {
        switch item.phase {
        case .sending: .sending
        case .waiting: .waiting
        case .refused: .failed(item.refusal.map { ChatNotice.forRefusal($0) } ?? .failed)
        }
    }

    /// For the list's row of a chat with messages that did not go out.
    func unsentPhase(in conversationId: String) -> OutboxPhase? {
        let phases = outbox.items.filter { $0.payload.chatMessage?.conversationId == conversationId }.map(\.phase)
        if phases.contains(.refused) { return .refused }
        return phases.contains(.waiting) ? .waiting : nil
    }

    /// The chats, most recently active first, as they will be once what waits
    /// here is through.
    var conversations: [ChatConversationListItem] {
        Self.withWaiting(listed, from: outbox.items)
    }

    nonisolated static func withWaiting(
        _ known: [ChatConversationListItem],
        from items: [OutboxItem]
    ) -> [ChatConversationListItem] {
        let knownIds = Set(known.map(\.id))
        var unsent: [String: ChatConversationListItem] = [:]
        var order: [String] = []
        var deleted: Set<String> = []
        var titles: [String: String?] = [:]
        for item in items {
            switch item.payload {
            case let .chatDelete(id):
                deleted.insert(id)
            case let .chatRename(id, title):
                titles.updateValue(title, forKey: id)
            case let .chatMessage(message) where message.createsConversation && item.phase != .sending:
                let id = message.conversationId
                guard !knownIds.contains(id), unsent[id] == nil else { continue }
                let written = DateFormatting.isoDateTimeString(from: item.createdAt)
                order.append(id)
                unsent[id] = ChatConversationListItem(
                    id: id,
                    title: String(message.text.prefix(unsentTitleLength)),
                    createdAt: written,
                    updatedAt: written,
                    lastMessageAt: written,
                    lastSeq: 0,
                    activeRun: nil
                )
            case .chatMessage, .aiMeal, .aiReply, .aiChange:
                continue
            }
        }
        guard !order.isEmpty || !deleted.isEmpty || !titles.isEmpty else { return known }
        let all = order.reversed().compactMap { unsent[$0] } + known
        return all.filter { !deleted.contains($0.id) }.map { item in
            guard let title = titles[item.id] else { return item }
            var renamed = item
            renamed.title = title
            return renamed
        }
    }

    private nonisolated static let unsentTitleLength = 80

    /// Exists on this device only so far.
    private func isUnsent(_ conversationId: String) -> Bool {
        guard !knownIds.contains(conversationId) else { return false }
        return outbox.items.contains { item in
            guard let message = item.payload.chatMessage else { return false }
            return message.conversationId == conversationId && message.createsConversation
        }
    }

    func title(of conversationId: String) -> String? {
        for item in outbox.items.reversed() {
            if case let .chatRename(id, title) = item.payload, id == conversationId {
                return title
            }
        }
        if openId == conversationId, let title = conversation?.title {
            return title
        }
        return conversations.first { $0.id == conversationId }?.title
    }

    /// The server has these messages: an attempt that seemed to fail went through.
    private func settleLanded(_ messageIds: Set<String>) {
        let landed = outbox.items.filter { item in
            guard let message = item.payload.chatMessage, !item.inFlight else { return false }
            return messageIds.contains(message.messageId)
        }
        outbox.remove(landed.map(\.id))
    }

    // MARK: - Drafts

    func draft(for conversationId: String) -> String {
        drafts[conversationId] ?? ""
    }

    func setDraft(_ text: String, for conversationId: String) {
        let stored = text.isEmpty ? nil : text
        guard drafts[conversationId] != stored else { return }
        drafts[conversationId] = stored
        defaults.set(drafts, forKey: Self.draftsKey)
    }

    func attachments(for conversationId: String) -> [UIImage] {
        attachmentDrafts[conversationId] ?? []
    }

    func setAttachments(_ images: [UIImage], for conversationId: String) {
        attachmentDrafts[conversationId] = images.isEmpty ? nil : images
    }

    /// Sends shared photos to the composer of `route`. True when the
    /// conversation on screen sees to it, by taking them itself or by making
    /// way for `route`; otherwise the chat tab or sheet has to be shown.
    func share(_ images: [UIImage], to route: ChatRoute) -> Bool {
        arrivingPhotos = images.isEmpty ? nil : ChatArrivingPhotos(conversationId: route.id, images: images)
        guard isVisible, let openId else {
            requestedRoute = route
            return false
        }
        if openId != route.id {
            replacement = ChatReplacement(shownId: openId, route: route)
        }
        return true
    }

    /// The shared photos the conversation's composer can take now: only once
    /// the chat is loaded, since its photo room is not known before.
    func readyPhotos(for conversationId: String) -> ChatArrivingPhotos? {
        guard openId == conversationId, detailState == .loaded, arrivingPhotos?.conversationId == conversationId else {
            return nil
        }
        return arrivingPhotos
    }

    /// Hands the ready photos over, as many as fit beside the `attached` ones
    /// the composer holds, and says whether some did not.
    func takeReadyPhotos(for conversationId: String, attached: Int) -> (images: [UIImage], leftOut: Bool)? {
        guard let ready = readyPhotos(for: conversationId) else { return nil }
        arrivingPhotos = nil
        let images = Array(ready.images.prefix(max(0, photoRoom(in: conversationId) - attached)))
        return (images, images.count < ready.images.count)
    }

    /// How many more photos the conversation takes, against both caps.
    func photoRoom(in conversationId: String) -> Int {
        let sent = openId == conversationId ? transcript.userPhotoCount : 0
        let queued = pending.filter { $0.conversationId == conversationId }.reduce(0) { $0 + $1.images.count }
        return max(0, min(ChatLimits.maxPhotosPerMessage, ChatLimits.maxPhotosPerConversation - sent - queued))
    }

    /// A new chat, with `text` (a message a full chat could not take) waiting
    /// in its composer.
    func startNewChat(carrying text: String? = nil) -> ChatRoute {
        let route = ChatRoute.newChat()
        if let text, !text.isEmpty {
            setDraft(text, for: route.id)
        }
        return route
    }

    // MARK: - List

    func loadConversations() async {
        guard !appMode.isLocal else { return }
        let account = self.account
        await showListCopy()
        do {
            let response = try await api.listChatConversations()
            guard isCurrent(account) else { return }
            knownIds.formUnion(response.conversations.map(\.id))
            show(Self.sortedNewestFirst(response.conversations))
            listNotice = nil
            isListOutOfReach = false
        } catch {
            guard isCurrent(account) else { return }
            listNotice = ChatNotice.forFailure(error)
            isListOutOfReach = Outage.isOutage(error)
        }
        hasLoadedList = true
    }

    /// The list an earlier run of the app read last, until this one has its own.
    private func showListCopy() async {
        guard !hasLoadedList, listed.isEmpty else { return }
        let account = self.account
        guard let copy = await snapshots.load([ChatConversationListItem].self, from: Self.listSnapshot),
              isCurrent(account), !hasLoadedList, listed.isEmpty
        else { return }
        knownIds.formUnion(copy.map(\.id))
        listed = copy.map { item in
            var item = item
            item.activeRun = nil
            return item
        }
    }

    private func show(_ conversations: [ChatConversationListItem]) {
        listed = conversations
        snapshots.save(conversations, as: Self.listSnapshot)
    }

    nonisolated static func sortedNewestFirst(_ items: [ChatConversationListItem]) -> [ChatConversationListItem] {
        items.enumerated().sorted { lhs, rhs in
            let left = lhs.element.lastMessageAt ?? lhs.element.updatedAt ?? ""
            let right = rhs.element.lastMessageAt ?? rhs.element.updatedAt ?? ""
            return left == right ? lhs.offset < rhs.offset : left > right
        }.map(\.element)
    }

    func renameConversation(id: String, title: String) async -> ChatNotice? {
        let trimmed = ChatLimits.clamped(
            title.trimmingCharacters(in: .whitespacesAndNewlines),
            maxUTF16: ChatLimits.maxTitleLength
        )
        let newTitle: String? = trimmed.isEmpty ? nil : trimmed
        let payload = OutboxPayload.chatRename(conversationId: id, title: newTitle)
        switch await outbox.submitAndWait(lane: Self.lane(id), payload: payload) {
        case .sent, .waiting: return nil
        case let .refused(refusal): return ChatNotice.forRefusal(refusal)
        }
    }

    /// Deletes a chat with everything that waits for it; one the server never
    /// saw is simply forgotten.
    func deleteConversation(id: String) async -> ChatNotice? {
        let waiting = outbox.items.filter { $0.lane == Self.lane(id) }
        let isOnDeviceOnly = !knownIds.contains(id) && waiting.allSatisfy { item in
            item.attempts == 0 && item.payload.chatMessage?.createsConversation != false
        }
        outbox.remove(waiting.map(\.id))
        if !isOnDeviceOnly {
            let payload = OutboxPayload.chatDelete(conversationId: id)
            if case let .refused(refusal) = await outbox.submitAndWait(lane: Self.lane(id), payload: payload) {
                return ChatNotice.forRefusal(refusal)
            }
        }
        forget(id)
        return nil
    }

    private func forget(_ id: String) {
        if listed.contains(where: { $0.id == id }) {
            show(listed.filter { $0.id != id })
        }
        snapshots.remove(SnapshotStore.chatName(id))
        knownIds.remove(id)
        setDraft("", for: id)
        attachmentDrafts[id] = nil
        if arrivingPhotos?.conversationId == id {
            arrivingPhotos = nil
        }
        runWatches.removeValue(forKey: id)?.cancel()
        guard openId == id else { return }
        stopFollowing()
        openGeneration += 1
        transcript = ChatTranscript()
        conversation = nil
        savedCopy = nil
        detailState = .missing
    }

    /// The list row for `conversation`, added or updated in place.
    private func remember(_ conversation: ChatConversation) {
        if openId == conversation.id {
            self.conversation = conversation
        }
        var next = listed
        if let index = next.firstIndex(where: { $0.id == conversation.id }) {
            next[index].title = conversation.title
            next[index].lastMessageAt = conversation.lastMessageAt
            next[index].updatedAt = conversation.updatedAt
        } else {
            next.insert(ChatConversationListItem(
                id: conversation.id,
                title: conversation.title,
                createdAt: conversation.createdAt,
                updatedAt: conversation.updatedAt,
                lastMessageAt: conversation.lastMessageAt,
                lastSeq: conversation.lastSeq,
                activeRun: nil
            ), at: 0)
        }
        show(next)
    }

    private func updateListRun(_ conversationId: String, run: ChatRun?) {
        guard let index = listed.firstIndex(where: { $0.id == conversationId }) else { return }
        listed[index].activeRun = run?.isActive == true ? run : nil
    }

    // MARK: - Opening and following

    /// Shows `route`: a known conversation is read, then followed while a run
    /// is active; a new one starts empty.
    func open(_ route: ChatRoute) async {
        guard !appMode.isLocal else { return }
        openGeneration += 1
        let generation = openGeneration
        stopFollowing()
        isVisible = true
        if openId != route.id {
            openId = route.id
            transcript = ChatTranscript()
            conversation = nil
            savedCopy = nil
            notice = nil
            actionNotices = [:]
            isCancelling = false
            detailState = .idle
        }
        if isUnsent(route.id) || (route.isNew && !knownIds.contains(route.id)) {
            detailState = .loaded
            return
        }
        await reload(generation: generation, follow: true)
    }

    /// The screen went away: the stream closes, as the contract asks. A run
    /// still working, or a message waiting for one, is watched quietly, so what
    /// it changes is still pulled.
    func close(_ conversationId: String) {
        guard openId == conversationId else { return }
        if transcript.isRunActive || !transcript.waitingIds.isEmpty {
            watchRun(in: conversationId, after: transcript.lastSeq, waiting: transcript.waitingIds)
        }
        saveCopy()
        isVisible = false
        openGeneration += 1
        stopFollowing()
    }

    /// Back from the background: the stream died with the suspension, so the
    /// conversation is read again and followed from its new `lastSeq`.
    func resume(_ conversationId: String) async {
        guard openId == conversationId, isVisible, savedCopy != nil || knownIds.contains(conversationId) else { return }
        openGeneration += 1
        let generation = openGeneration
        stopFollowing()
        await reload(generation: generation, follow: true)
    }

    func suspend(_ conversationId: String) {
        guard openId == conversationId else { return }
        stopFollowing()
    }

    private var hasTranscript: Bool {
        detailState == .loaded
    }

    /// Reads the open conversation and puts it on screen. A follow that is
    /// running is stopped before the read is applied and started again after,
    /// so it replays from the read's `lastSeq` instead of going on past events
    /// the older read does not have. False when the read failed or was
    /// superseded.
    @discardableResult
    private func reload(generation: Int, follow: Bool) async -> Bool {
        guard let id = openId else { return false }
        let account = self.account
        let previous: ChatTranscript? = hasTranscript && savedCopy != .missing ? transcript : nil
        var silence: Task<Void, Never>?
        if !hasTranscript {
            detailState = .loading
            silence = Task { [weak self] in
                try? await Task.sleep(for: .seconds(Self.copyAfter))
                guard !Task.isCancelled else { return }
                await self?.showCopy(of: id, generation: generation)
            }
        }
        defer { silence?.cancel() }
        do {
            let detail = try await api.getChatConversation(id: id)
            guard isCurrent(account), generation == openGeneration, openId == id else { return false }
            var next = ChatTranscript(detail: detail)
            if let accepted = lastAccepted[id] {
                if let seq = accepted.seq, seq > detail.lastSeq {
                    // The read predates the send: keep the message on screen
                    // and replay the events after the read.
                    next.accept(accepted)
                } else {
                    lastAccepted[id] = nil
                }
            }
            next.carryFinishedRuns(from: transcript)
            if let previous {
                let changes = ChatTranscript.finishedToolChanges(from: previous, to: next)
                scheduleRefresh(ChatRefreshPlan(changes: changes), immediately: true)
            }
            let wasFollowing = followTask != nil
            stopFollowing()
            if !next.isRunActive || next.activeRun?.id != transcript.activeRun?.id {
                isCancelling = false
            }
            transcript = next
            knownIds.insert(id)
            remember(detail.conversation)
            updateListRun(id, run: detail.activeRun)
            adopt(detail.capability)
            settleLanded(Set(next.messages.map(\.id)).union(next.queued.map(\.id)))
            notice = nil
            savedCopy = nil
            detailState = .loaded
            saveCopy()
            if follow || wasFollowing {
                followIfNeeded()
            }
            return true
        } catch {
            guard isCurrent(account), generation == openGeneration, openId == id else { return false }
            let failure = ChatNotice.forFailure(error)
            if failure == .conversationMissing {
                chatIsGone(id)
            } else if Outage.isOutage(error) {
                await showWithoutServer(id, generation: generation)
            } else if hasTranscript {
                notice = failure
                if savedCopy != nil {
                    catchUp(generation: generation)
                }
            } else {
                detailState = .failed(failure)
            }
            return false
        }
    }

    /// The server does not have the chat. Messages still waiting here start it
    /// again.
    private func chatIsGone(_ id: String) {
        guard outbox.items.contains(where: { $0.payload.chatMessage?.conversationId == id }) else {
            forget(id)
            return
        }
        knownIds.remove(id)
        transcript = ChatTranscript()
        conversation = nil
        savedCopy = nil
        detailState = .loaded
    }

    // MARK: - Without the server

    /// Keeps what is on screen, or shows the copy on the device, and reads the
    /// conversation again until the server answers.
    private func showWithoutServer(_ id: String, generation: Int) async {
        // A follow that is running tries again by itself.
        guard followTask == nil else { return }
        if hasTranscript {
            transcript.stopFollowingRun()
            savedCopy = savedCopy ?? .shown
        } else {
            await showCopy(of: id, generation: generation)
            guard generation == openGeneration, openId == id else { return }
            if !hasTranscript {
                savedCopy = .missing
                detailState = .loaded
            }
        }
        catchUp(generation: generation)
    }

    private func showCopy(of id: String, generation: Int) async {
        let copy = await snapshots.load(ChatConversationDetailResponse.self, from: SnapshotStore.chatName(id))
        guard let copy, generation == openGeneration, openId == id, !hasTranscript else { return }
        transcript = ChatTranscript(detail: copy)
        conversation = copy.conversation
        knownIds.insert(id)
        savedCopy = .shown
        detailState = .loaded
    }

    /// Not while the assistant works: its answer is not complete then.
    private func saveCopy() {
        guard let conversation, conversation.id == openId, savedCopy == nil, hasTranscript,
              !transcript.isFollowed, transcript.pendingActions.isEmpty
        else { return }
        let copy = ChatConversationDetailResponse(
            conversation: conversation,
            messages: transcript.messages,
            pendingActions: [],
            activeRun: nil,
            lastSeq: transcript.lastSeq,
            capability: nil,
            queuedMessages: transcript.queued
        )
        snapshots.save(copy, as: SnapshotStore.chatName(conversation.id))
    }

    /// After a while that grows from 10 s to a minute, and as soon as the
    /// connection is back (`catchUpNow`).
    private func catchUp(generation: Int) {
        guard catchUpTask == nil else { return }
        catchUpTask = Task { [weak self] in
            var wait = Self.firstCatchUp
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(wait))
                guard !Task.isCancelled, let self, savedCopy != nil, generation == openGeneration else { return }
                wait = min(Self.maxCatchUp, wait * 2)
                await reload(generation: generation, follow: true)
            }
        }
    }

    private func catchUpNow() {
        if isListOutOfReach {
            Task { await loadConversations() }
        }
        if savedCopy != nil, isVisible {
            Task { await reload(generation: openGeneration, follow: true) }
        }
    }

    func retryLoad() async {
        guard let id = openId else { return }
        await open(ChatRoute(id: id, isNew: false))
    }

    private func followIfNeeded() {
        guard isVisible, savedCopy == nil, followTask == nil, let id = openId, transcript.isFollowed else { return }
        followToken += 1
        let token = followToken
        followTask = Task { [weak self] in
            await self?.follow(conversationId: id, token: token)
        }
    }

    /// After a decision, a send or a cancel the run moves on; a poll waiting
    /// out its interval starts over so the screen does not lag behind it.
    private func resumeFollowing() {
        if connection == .polling {
            stopFollowing()
        }
        followIfNeeded()
    }

    private func stopFollowing() {
        followToken += 1
        followTask?.cancel()
        followTask = nil
        catchUpTask?.cancel()
        catchUpTask = nil
        connection = .idle
    }

    private func isFollowing(_ conversationId: String, token: Int) -> Bool {
        !Task.isCancelled && token == followToken && openId == conversationId && isVisible
            && transcript.isFollowed
    }

    private var isPolling: Bool {
        pollingUntil.map { $0 > Date() } ?? false
    }

    private enum StreamEnd {
        /// The server closed it (the 10-minute cap, a newer stream): reconnect.
        case closed
        /// No run is active any more and no message waits for one.
        case idle
        /// The events and the run disagree (a page whose run ended without its
        /// `run_finished`): read the chat again.
        case gap
    }

    /// What one stream connection brought.
    private struct StreamOutcome {
        var end = StreamEnd.closed
        var opened = false
        var sawEvent = false
        var sawHeartbeat = false
        var error: Error?

        /// Answered, then nothing, not even the 20-second ping: something
        /// between the app and the server holds the stream back.
        var wasHeldBack: Bool {
            opened && !sawEvent && !sawHeartbeat && (error != nil || end == .closed)
        }
    }

    private func follow(conversationId: String, token: Int) async {
        defer {
            if token == followToken {
                followTask = nil
                connection = .idle
            }
        }
        var gaps = 0
        while isFollowing(conversationId, token: token) {
            let end: StreamEnd
            if isPolling {
                connection = .polling
                do {
                    end = try await poll(conversationId: conversationId, token: token)
                    followFailures = 0
                } catch {
                    guard isFollowing(conversationId, token: token) else { return }
                    guard await recover(from: error, in: conversationId) else { return }
                    continue
                }
            } else {
                connection = followFailures == 0 ? .connecting : .reconnecting
                let outcome = await stream(conversationId: conversationId, token: token)
                guard isFollowing(conversationId, token: token) else { return }
                if outcome.wasHeldBack {
                    startPolling(reason: "stream_held_back")
                    continue
                }
                if let error = outcome.error {
                    guard await recover(from: error, in: conversationId) else { return }
                    continue
                }
                end = outcome.end
            }
            guard end == .gap else {
                gaps = 0
                continue
            }
            gaps += 1
            if gaps > Self.maxConsecutiveGaps {
                notice = .failed
                ErrorReporter.captureWarning("Chat events kept disagreeing with the run", context: ["gaps": gaps])
                return
            }
            // A read that lands starts a new follow from its `lastSeq`.
            let reloaded = await reload(generation: openGeneration, follow: true)
            if !reloaded, isFollowing(conversationId, token: token) {
                countFollowFailure(reason: "reload_failed")
                await pause(for: Self.backoff(failures: followFailures, base: retryBase))
            }
        }
    }

    /// Acts on a failed stream or poll. False when following has to stop.
    private func recover(from error: Error, in conversationId: String) async -> Bool {
        switch Self.followRecovery(after: error) {
        case .stop:
            notice = ChatNotice.forFailure(error)
            return false
        case .missing:
            chatIsGone(conversationId)
            return false
        case let .wait(seconds):
            await pause(for: seconds)
            return true
        case .backOff:
            countFollowFailure(reason: ErrorReporter.reason(for: error))
            await pause(for: Self.backoff(failures: followFailures, base: retryBase))
            return true
        }
    }

    private func countFollowFailure(reason: String) {
        followFailures += 1
        if followFailures >= Self.streamFailuresBeforePolling, !isPolling {
            startPolling(reason: reason)
        }
    }

    private func startPolling(reason: String) {
        pollingUntil = Date().addingTimeInterval(Self.pollingFallbackDuration)
        ErrorReporter.addBreadcrumb("Chat stream fell back to polling", category: "chat", data: ["reason": reason])
    }

    /// Cancellation ends the wait early; the loop condition then stops the loop.
    private func pause(for seconds: TimeInterval) async {
        do {
            try await Task.sleep(for: .seconds(seconds))
        } catch {
            ErrorReporter.addBreadcrumb("Chat follow wait ended", category: "chat", data: [
                "reason": ErrorReporter.reason(for: error)
            ])
        }
    }

    enum FollowRecovery: Equatable {
        case stop
        case missing
        case wait(TimeInterval)
        case backOff
    }

    /// What a failed stream or poll calls for: a dead session or a required
    /// update stops following, a missing conversation is dropped, a rate
    /// limit waits as told, and anything else backs off and tries again.
    nonisolated static func followRecovery(after error: Error) -> FollowRecovery {
        if let failure = error as? ChatFailure {
            switch failure {
            case let .rejected(rejection):
                if rejection.status == 404 { return .missing }
                if rejection.status == 429 { return .wait(rejection.retryAfter ?? 30) }
                if rejection.status == 403 { return .stop }
                return .backOff
            case .transport(.unauthorized), .transport(.updateRequired):
                return .stop
            case .transport:
                return .backOff
            }
        }
        return .backOff
    }

    /// 3 s, then doubling up to 30 s (docs/ai-chat.md §5.1).
    nonisolated static func backoff(failures: Int, base: TimeInterval) -> TimeInterval {
        let exponent = Double(max(0, failures - 1))
        return min(30, max(1, base) * pow(2, exponent))
    }

    /// One connection. Every item is checked against the follow first: an
    /// element still buffered after a cancel must not land in another
    /// conversation, nor reset this one's failure count.
    private func stream(conversationId: String, token: Int) async -> StreamOutcome {
        var outcome = StreamOutcome()
        do {
            try await api.followChatEvents(conversationId: conversationId, after: transcript.lastSeq) { item in
                guard isFollowing(conversationId, token: token) else { return false }
                switch item {
                case .opened:
                    outcome.opened = true
                    connection = .live
                    return true
                case .heartbeat:
                    outcome.sawHeartbeat = true
                    return true
                case let .retry(milliseconds):
                    retryBase = min(30, max(1, Double(milliseconds) / 1000))
                    return true
                case .rejected:
                    return false
                case let .event(message):
                    outcome.sawEvent = true
                    followFailures = 0
                    if let event = Self.decodeEvent(message.data) {
                        receive(event, in: conversationId)
                    }
                    if !transcript.isFollowed {
                        outcome.end = .idle
                        return false
                    }
                    return true
                }
            }
        } catch {
            outcome.error = error
        }
        return outcome
    }

    private func poll(conversationId: String, token: Int) async throws -> StreamEnd {
        let page = try await api.chatEvents(conversationId: conversationId, after: transcript.lastSeq)
        guard isFollowing(conversationId, token: token) else { return .idle }
        for event in page.events {
            receive(event, in: conversationId)
        }
        if page.hasMore {
            return .closed
        }
        if page.lastSeq > page.nextAfter {
            // Written after the page was read: read again at once. A page that
            // brought nothing yet stays behind has lost events; read the chat.
            return page.events.isEmpty ? .gap : .closed
        }
        if let run = page.activeRun {
            transcript.adopt(run, fromSnapshot: true)
        } else if transcript.activeRun != nil {
            // A page is one snapshot, so this should not happen; the
            // conversation read puts events and run back in step.
            return .gap
        }
        guard transcript.isFollowed else { return .idle }
        try await Task.sleep(for: .seconds(Self.pollInterval(for: transcript.activeRun)))
        return .closed
    }

    /// Slow while the run waits for the user, else quick: a run works, or a
    /// message is about to start one.
    nonisolated static func pollInterval(for run: ChatRun?) -> TimeInterval {
        run?.status == ChatRunStatus.awaitingConfirmation ? confirmationPollInterval : activePollInterval
    }

    /// An event that cannot be read is reported and, when its seq can still be
    /// read, kept as an event of an unknown type: the fold moves past it and
    /// following goes on.
    nonisolated static func decodeEvent(_ data: String) -> ChatEvent? {
        let bytes = Data(data.utf8)
        do {
            return try JSONDecoder().decode(ChatEvent.self, from: bytes)
        } catch {
            ErrorReporter.capture(error, context: ["op": "decodeChatEvent", "length": data.count])
            guard let header = try? JSONDecoder().decode(ChatEventHeader.self, from: bytes) else { return nil }
            return ChatEvent(seq: header.seq, type: unreadableEventType)
        }
    }

    /// Applies one event of the open conversation and acts on its effects: the
    /// accepted message leaves the pending list, changed data is refreshed, the
    /// capability is kept. Events of any other conversation are dropped.
    private func receive(_ event: ChatEvent, in conversationId: String) {
        guard openId == conversationId else { return }
        let effect = transcript.apply(event)
        guard effect.outcome == .applied else { return }
        if let messageId = event.message?.id ?? event.queued?.id {
            settleLanded([messageId])
        }
        // Every report refreshes again: a second write to the same day (a log,
        // then a confirmed delete) must not be skipped, and `run_finished`
        // repeats the run's whole change set, writes of unknown outcome included.
        let plan = ChatRefreshPlan(changes: effect.changes, changed: effect.changed)
        scheduleRefresh(plan, immediately: effect.finishedRunId != nil)
        if effect.finishedRunId != nil {
            isCancelling = false
            noticeEndedRun(
                status: event.status ?? event.run?.status,
                reason: event.reason ?? event.run?.reason,
                messageId: event.messageId
            )
            updateListRun(conversationId, run: transcript.activeRun)
            saveCopy()
            sendWaiting(in: conversationId)
        }
        adopt(effect.capability)
        if let code = effect.errorCode {
            ErrorReporter.addBreadcrumb("Chat run error", category: "chat", data: ["code": code])
        }
    }

    /// A run that ended before it had a message (cancelled while queued, failed
    /// at once) still says how it ended.
    private func noticeEndedRun(status: String?, reason: String?, messageId: String?) {
        let hasMessage = messageId.map { id in transcript.messages.contains { $0.id == id } } ?? false
        guard !hasMessage, let status, let ended = ChatNotice.forMessage(status: status, reason: reason) else { return }
        notice = ended
    }

    /// A server that does not queue took nothing while the run was active.
    private func sendWaiting(in conversationId: String) {
        if unsentPhase(in: conversationId) == .waiting {
            outbox.retryNow()
        }
    }

    // MARK: - A run left behind

    /// Polls the events of a run the screen stopped following, and of the runs
    /// of the messages waiting behind it, slowly and only for the data they
    /// change and the capability, until nothing runs or waits by itself.
    private func watchRun(in conversationId: String, after: Int, waiting: Set<String>) {
        guard runWatches[conversationId] == nil else { return }
        let account = self.account
        runWatches[conversationId] = Task { [weak self] in
            await self?.watch(conversationId: conversationId, after: after, waiting: waiting, account: account)
        }
    }

    private func watch(conversationId: String, after: Int, waiting: Set<String>, account: Int) async {
        defer {
            if isCurrent(account) {
                runWatches[conversationId] = nil
            }
        }
        var cursor = after
        var waiting = waiting
        var failures = 0
        let deadline = Date().addingTimeInterval(Self.watchLimit)
        while !Task.isCancelled, isCurrent(account), Date() < deadline {
            var wait = Self.watchPollInterval
            do {
                let page = try await api.chatEvents(conversationId: conversationId, after: cursor)
                guard isCurrent(account) else { return }
                failures = 0
                for event in page.events {
                    cursor = max(cursor, event.seq)
                    waiting = ChatQueue.waiting(waiting, after: event)
                    takeLeftBehind(event)
                }
                if page.hasMore || (page.lastSeq > page.nextAfter && !page.events.isEmpty) { continue }
                if page.activeRun?.isActive != true, waiting.isEmpty {
                    updateListRun(conversationId, run: nil)
                    sendWaiting(in: conversationId)
                    return
                }
                if page.activeRun?.status == ChatRunStatus.awaitingConfirmation {
                    wait = Self.confirmationPollInterval
                }
            } catch {
                guard isCurrent(account) else { return }
                switch Self.followRecovery(after: error) {
                case .stop, .missing:
                    return
                case let .wait(seconds):
                    wait = seconds
                case .backOff:
                    failures += 1
                    wait = Self.backoff(failures: failures, base: retryBase)
                }
            }
            try? await Task.sleep(for: .seconds(wait))
        }
    }

    /// The refresh and capability half of an event of a run left behind.
    private func takeLeftBehind(_ event: ChatEvent) {
        switch event.type {
        case ChatEventType.toolFinished:
            scheduleRefresh(ChatRefreshPlan(changes: event.changes ?? [], changed: event.changed ?? []))
        case ChatEventType.runFinished:
            scheduleRefresh(
                ChatRefreshPlan(
                    changes: event.changes ?? event.run?.changes ?? [],
                    changed: event.changed ?? event.run?.changed ?? []
                ),
                immediately: true
            )
            adopt(event.capability)
        default:
            break
        }
    }

    // MARK: - Data refresh

    private func scheduleRefresh(_ plan: ChatRefreshPlan, immediately: Bool = false) {
        guard !plan.isEmpty else { return }
        pendingPlan.formUnion(plan)
        flushTask?.cancel()
        let delay: Duration = immediately ? .milliseconds(100) : .milliseconds(800)
        flushTask = Task { [weak self] in
            try? await Task.sleep(for: delay)
            guard !Task.isCancelled else { return }
            self?.flushRefresh()
        }
    }

    private func flushRefresh() {
        let plan = pendingPlan
        pendingPlan = ChatRefreshPlan()
        guard !plan.isEmpty, let refreshData else { return }
        let account = self.account
        let previous = refreshTask
        refreshTask = Task { [weak self] in
            await previous?.value
            guard let self, isCurrent(account) else { return }
            await refreshData(plan) { [weak self] in
                self?.account == account
            }
            guard isCurrent(account) else { return }
            NotificationCenter.default.post(name: Self.didChangeDataNotification, object: nil)
        }
    }

    // MARK: - Sending

    /// Shows the message at once and sends it behind those already waiting in
    /// this chat.
    func send(text: String, images: [UIImage], in conversationId: String, contextDate: String?) {
        guard enqueue(text: text, images: images, in: conversationId, contextDate: contextDate) else { return }
        setDraft("", for: conversationId)
        attachmentDrafts[conversationId] = nil
    }

    /// "Try again" on the failed answer the chat ends with (`ChatRetry`): asks
    /// in a message of its own, sent like any other, so a failed send of it
    /// has the usual retry. The failed turn stays on the server with its
    /// photos, so nothing is uploaded again, and the composer keeps its draft.
    /// Checks the rule itself against the open conversation, so a tap that
    /// arrives after a run started or a message went out does nothing.
    func retryAnswer(in conversationId: String, contextDate: String?) {
        guard openId == conversationId, let last = transcript.messages.last else { return }
        let offers = ChatRetry.offersRetry(
            last,
            isLast: true,
            run: transcript.activeRun,
            hasPending: pending.contains { $0.conversationId == conversationId } || !transcript.queued.isEmpty,
            canSend: unavailableNotice == nil && detailState == .loaded && savedCopy == nil,
            userMessages: transcript.userMessageCount
        )
        guard offers else { return }
        enqueue(text: L10n.chatRetryPrompt, images: [], in: conversationId, contextDate: contextDate, isRetry: true)
    }

    @discardableResult
    private func enqueue(
        text: String,
        images: [UIImage],
        in conversationId: String,
        contextDate: String?,
        isRetry: Bool = false
    ) -> Bool {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !appMode.isLocal, !trimmed.isEmpty, ChatLimits.length(trimmed) <= ChatLimits.maxTextLength else {
            return false
        }
        let messageId = UUID().uuidString.lowercased()
        let message = OutboxChatMessage(
            messageId: messageId,
            conversationId: conversationId,
            text: trimmed,
            context: ChatMessageContext(
                date: contextDate,
                timezone: TimeZone.current.identifier,
                locale: L10n.currentLocale.rawValue
            ),
            createsConversation: !knownIds.contains(conversationId),
            isRetry: isRetry
        )
        notice = nil
        outbox.submit(
            lane: Self.lane(conversationId),
            payload: .chatMessage(message),
            images: Array(images.prefix(ChatLimits.maxPhotosPerMessage)),
            id: messageId
        )
        return true
    }

    func retry(_ id: String) {
        outbox.retry(id)
    }

    /// Takes a message that did not go out back and hands over its text and
    /// photos for the composer. When an attempt may have landed, the
    /// conversation is read first, as far as the server answers: a message that
    /// did land stays (the read shows it), so sending the text again does not
    /// post it twice.
    func discard(_ id: String) async -> ChatPendingMessage? {
        guard let message = pending.first(where: { $0.id == id }) else { return nil }
        if message.mayHaveLanded, outbox.connectivity.isOnline, openId == message.conversationId,
           knownIds.contains(message.conversationId)
        {
            await Outbox.wait(atMost: Self.discardCheckLimit) { [weak self] in
                guard let self else { return }
                await reload(generation: openGeneration, follow: true)
            }
        }
        guard let found = pending.first(where: { $0.id == id }), found.state != .sending else { return nil }
        outbox.remove([id])
        return found
    }

    /// A new chat that takes over a message a full chat refused, photos included.
    /// A refused Try again hands over the question it stood for instead of
    /// itself (its photos stay with the old chat).
    func moveToNewChat(_ id: String) -> ChatRoute {
        guard let message = pending.first(where: { $0.id == id }) else { return startNewChat() }
        outbox.remove([id])
        guard message.isRetry else {
            let route = startNewChat(carrying: message.text)
            setAttachments(message.images, for: route.id)
            return route
        }
        let question = openId == message.conversationId ? ChatRetry.question(in: transcript.messages) : nil
        return startNewChat(carrying: question)
    }

    private func deliver(_ item: OutboxItem, _ waiting: OutboxChatMessage) async throws -> OutboxAnswer {
        let conversationId = waiting.conversationId
        do {
            var message = waiting
            if message.createsConversation {
                if !knownIds.contains(conversationId) {
                    try await create(conversationId)
                }
                message.createsConversation = false
                outbox.revise(item.id, .chatMessage(message))
            }
            let photos = try await outbox.photoNames(for: item)
            let response = try await post(message, photos: photos, as: item)
            return { [weak self] in
                self?.accept(response, in: conversationId)
            }
        } catch {
            noteFailedSend(error, in: conversationId)
            throw error
        }
    }

    private func create(_ conversationId: String) async throws {
        let account = self.account
        let created = try await api.createChatConversation(id: conversationId)
        guard isCurrent(account) else { throw CancellationError() }
        knownIds.insert(created.id)
        remember(created)
    }

    private func post(_ message: OutboxChatMessage, photos: [String], as item: OutboxItem) async throws
        -> ChatMessageQueuedResponse
    {
        var message = message
        let isLate = outbox.isLate(item)
        var context = message.context
        if isLate {
            context.writtenAt = DateFormatting.isoDateTimeString(from: item.createdAt)
        }
        func request() -> ChatMessageCreate {
            ChatMessageCreate(
                id: message.messageId,
                text: message.text,
                imageFilenames: photos.isEmpty ? nil : photos,
                context: context
            )
        }
        do {
            return try await post(request(), to: message.conversationId)
        } catch let failure as ChatFailure {
            switch failure.rejection?.code {
            case "message_id_conflict"?:
                message.messageId = UUID().uuidString.lowercased()
                outbox.revise(item.id, .chatMessage(message))
            case "conversation_not_found"? where isLate || item.attempts > 1:
                // Deleted elsewhere while the message waited: what the user
                // wrote still counts.
                try await create(message.conversationId)
            default:
                throw failure
            }
        }
        return try await post(request(), to: message.conversationId)
    }

    /// To the queue on a server that has one, so a busy assistant takes it too.
    private func post(_ message: ChatMessageCreate, to conversationId: String) async throws
        -> ChatMessageQueuedResponse
    {
        if canQueue {
            return try await api.queueChatMessage(conversationId: conversationId, message)
        }
        let accepted = try await api.sendChatMessage(conversationId: conversationId, message)
        return ChatMessageQueuedResponse(message: accepted.message, run: accepted.run, seq: accepted.seq)
    }

    private func accept(_ response: ChatMessageQueuedResponse, in conversationId: String) {
        if let run = response.run {
            updateListRun(conversationId, run: run)
        }
        if let index = listed.firstIndex(where: { $0.id == conversationId }) {
            var next = listed
            next[index].lastMessageAt = response.message?.createdAt ?? next[index].lastMessageAt
            let untitled = next[index].title == nil
            show(Self.sortedNewestFirst(next))
            if untitled {
                // The first message names the chat on the server.
                Task { await loadConversations() }
            }
        }
        if response.seq != nil {
            lastAccepted[conversationId] = response
        }
        if openId == conversationId {
            transcript.accept(response)
        }
        if openId != conversationId || !isVisible {
            watchSent(response, in: conversationId)
        }
        guard openId == conversationId else { return }
        if savedCopy != nil {
            catchUpNow()
        } else if let run = response.run, !run.isActive {
            // A retry answered from the first attempt, whose run already
            // ended; one that ended before it had an answer says how.
            Task {
                guard await reload(generation: openGeneration, follow: true), openId == conversationId else { return }
                noticeEndedRun(status: run.status, reason: run.reason, messageId: run.assistantMessageId)
            }
        } else {
            resumeFollowing()
        }
    }

    /// A send answered after the screen was left: what its run, now or once
    /// the message had waited, changes is still pulled.
    private func watchSent(_ response: ChatMessageQueuedResponse, in conversationId: String) {
        let waitingId = response.queued.flatMap { $0.holdReason == nil ? $0.id : nil }
        guard response.run?.isActive == true || waitingId != nil else { return }
        if openId == conversationId {
            watchRun(in: conversationId, after: transcript.lastSeq, waiting: transcript.waitingIds)
        } else {
            watchRun(
                in: conversationId,
                after: max(0, (response.seq ?? 1) - 1),
                waiting: Set([waitingId].compactMap { $0 })
            )
        }
    }

    private func noteFailedSend(_ error: Error, in conversationId: String) {
        let rejection = (error as? ChatFailure)?.rejection
        adopt(rejection?.body?.capability)
        // Something runs or waits there that the chat on screen does not show.
        if rejection?.code == "run_active" || rejection?.code == "queue_full", openId == conversationId, isVisible,
           !transcript.isFollowed
        {
            Task { await reload(generation: openGeneration, follow: true) }
        }
    }

    // MARK: - Waiting messages

    /// "Send again" on a message that waits for the user: it starts, or waits
    /// for the active run. The server still has its photos.
    func resendQueued(_ id: String) async {
        guard let conversationId = openId, !resendingIds.contains(id),
              let waiting = transcript.queued.first(where: { $0.id == id })
        else { return }
        let account = self.account
        resendingIds.insert(id)
        notice = nil
        defer { resendingIds.remove(id) }
        await outbox.prepareToSend?()
        guard isCurrent(account) else { return }
        do {
            let response = try await api.queueChatMessage(
                conversationId: conversationId,
                ChatMessageCreate(id: id, text: waiting.text)
            )
            guard isCurrent(account) else { return }
            accept(response, in: conversationId)
        } catch {
            guard isCurrent(account), openId == conversationId else { return }
            await waitingRequestFailed(error)
        }
    }

    func removeQueued(_ id: String) async {
        guard let conversationId = openId else { return }
        let account = self.account
        notice = nil
        do {
            try await api.removeQueuedChatMessage(conversationId: conversationId, messageId: id)
        } catch let failure as ChatFailure where failure.rejection?.code == "queued_message_not_found" {
            ErrorReporter.addBreadcrumb("Waiting chat message already removed", category: "chat")
        } catch {
            guard isCurrent(account), openId == conversationId else { return }
            await waitingRequestFailed(error)
            return
        }
        guard isCurrent(account), openId == conversationId else { return }
        transcript.removeQueued(id: id)
    }

    /// A message that has started or is gone by now is no failure: the chat
    /// read again shows where it went.
    private func waitingRequestFailed(_ error: Error) async {
        let rejection = (error as? ChatFailure)?.rejection
        adopt(rejection?.body?.capability)
        if rejection?.status == 404 || rejection?.status == 409 {
            await reload(generation: openGeneration, follow: true)
        }
        switch rejection?.code {
        case "message_started"?, "queued_message_not_found"?:
            return
        default:
            notice = ChatNotice.forFailure(error)
        }
    }

    // MARK: - Confirmations and cancel

    /// Applied only to the conversation that asked: a late answer must not
    /// make another conversation follow this run, where Stop would cancel it.
    func decide(actionId: String, approve: Bool) async {
        guard !actionsInFlight.contains(actionId), let conversationId = openId else { return }
        let account = self.account
        actionsInFlight.insert(actionId)
        actionNotices[actionId] = nil
        defer { actionsInFlight.remove(actionId) }
        do {
            let response = try await api.decideChatAction(id: actionId, approve: approve)
            guard isCurrent(account), openId == conversationId,
                  response.run.conversationId.map({ $0 == conversationId }) ?? true
            else { return }
            transcript.applyDecision(response.action)
            transcript.adopt(response.run)
            resumeFollowing()
        } catch {
            guard isCurrent(account), openId == conversationId else { return }
            actionNotices[actionId] = ChatNotice.forFailure(error)
            guard let rejection = (error as? ChatFailure)?.rejection else { return }
            if let action = rejection.body?.action {
                transcript.applyDecision(action)
            }
            if rejection.status == 404 || rejection.status == 409 {
                await reload(generation: openGeneration, follow: true)
            }
        }
    }

    func cancelRun() async {
        guard let run = transcript.activeRun, run.isActive, !isCancelling, let conversationId = openId else { return }
        let account = self.account
        isCancelling = true
        do {
            let cancelled = try await api.cancelChatRun(id: run.id)
            guard isCurrent(account), openId == conversationId else { return }
            // `adopt` ignores a run whose `run_finished` already came.
            if transcript.activeRun?.id == cancelled.id {
                transcript.adopt(cancelled)
            }
            if !cancelled.isActive {
                isCancelling = false
            }
            resumeFollowing()
        } catch {
            guard isCurrent(account), openId == conversationId else { return }
            isCancelling = false
            let rejection = (error as? ChatFailure)?.rejection
            if rejection?.status == 404 || rejection?.status == 409 {
                await reload(generation: openGeneration, follow: true)
            } else {
                notice = ChatNotice.forFailure(error)
            }
        }
    }

    // MARK: - Account

    /// Forgets everything that belongs to the account; called on sign-out and
    /// a mode change. Work still out for it drops its result. What waits goes
    /// with `Outbox.clear`.
    func resetAccountState() {
        account += 1
        stopFollowing()
        openGeneration += 1
        for watch in runWatches.values {
            watch.cancel()
        }
        runWatches = [:]
        flushTask?.cancel()
        flushTask = nil
        pendingPlan = ChatRefreshPlan()
        snapshots.clear()
        followFailures = 0
        pollingUntil = nil
        listed = []
        isListOutOfReach = false
        hasLoadedList = false
        listNotice = nil
        openId = nil
        conversation = nil
        transcript = ChatTranscript()
        detailState = .idle
        savedCopy = nil
        notice = nil
        actionsInFlight = []
        actionNotices = [:]
        isCancelling = false
        resendingIds = []
        knownIds = []
        lastAccepted = [:]
        drafts = [:]
        attachmentDrafts = [:]
        requestedRoute = nil
        replacement = nil
        arrivingPhotos = nil
        defaults.removeObject(forKey: Self.draftsKey)
    }
}

// MARK: - The outbox

extension ChatStore: OutboxSender {
    func sends(_ payload: OutboxPayload) -> Bool {
        switch payload {
        case .chatMessage, .chatRename, .chatDelete: true
        case .aiMeal, .aiReply, .aiChange: false
        }
    }

    func send(_ item: OutboxItem) async throws -> OutboxAnswer {
        switch item.payload {
        case let .chatMessage(message):
            return try await deliver(item, message)
        case let .chatRename(conversationId, title):
            let renamed = try await rename(conversationId, to: title)
            return { [weak self] in
                self?.knownIds.insert(conversationId)
                self?.remember(renamed)
            }
        case let .chatDelete(conversationId):
            do {
                try await api.deleteChatConversation(id: conversationId)
            } catch let failure as ChatFailure where failure.rejection?.status == 404 {
                ErrorReporter.addBreadcrumb("Chat already deleted", category: "chat", data: ["status": 404])
            }
            return { [weak self] in self?.forget(conversationId) }
        case .aiMeal, .aiReply, .aiChange:
            return {}
        }
    }

    /// A chat not known yet may not exist: creating it answers with the one
    /// that does.
    private func rename(_ conversationId: String, to title: String?) async throws -> ChatConversation {
        if !knownIds.contains(conversationId) {
            let created = try await api.createChatConversation(id: conversationId, title: title)
            if created.title == title { return created }
        }
        return try await api.renameChatConversation(id: conversationId, title: title)
    }

    /// A busy assistant and a full queue only need time; the daily limit is for
    /// the user to know.
    func refusal(of _: OutboxItem, after error: Error, isLast: Bool) -> OutboxRefusal? {
        let rejection = (error as? ChatFailure)?.rejection
        switch rejection?.code {
        case "run_active"?, "queue_full"?:
            return nil
        case "daily_limit_reached"?:
            break
        default:
            if Outage.isOutage(error) { return nil }
            guard isLast || (400 ..< 500).contains(Outage.status(of: error) ?? 0) else { return nil }
        }
        return OutboxRefusal(
            code: rejection?.code ?? Self.failedCode,
            status: Outage.status(of: error),
            message: rejection?.code == nil ? nil : rejection?.body?.error,
            retryAfter: rejection?.retryAfter
        )
    }

    private static let failedCode = "failed"

    func refusedLate(_ item: OutboxItem) {
        guard let message = item.payload.chatMessage else {
            // The chat was deleted elsewhere, or the title is not one: nothing
            // for the user to do.
            outbox.remove([item.id])
            Task { await loadConversations() }
            return
        }
        let isOnScreen = openId == message.conversationId && isVisible
            && UIApplication.shared.applicationState == .active
        guard !isOnScreen else { return }
        Task { await AiTaskNotifier.notifyChatMessageRefused(text: message.text) }
    }
}
