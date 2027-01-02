import SwiftUI

/// One conversation with the assistant: the transcript anchored to the
/// bottom, the live answer as it streams, confirmation cards, and the
/// composer. Follows the run only while this screen is on screen and the app
/// is in the foreground; coming back reads the conversation again.
struct ChatConversationView: View {
    let route: ChatRoute
    var contextDate: @MainActor () -> String? = { nil }
    /// Replaces this conversation with another one (a new chat).
    var onOpen: (ChatRoute) -> Void

    @Environment(ChatStore.self) private var store
    @Environment(PreferencesRepository.self) private var preferencesRepository
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @AppStorage(ChatStore.privacyAcknowledgedKey) private var privacyAcknowledged = false
    @State private var seed: ChatComposerSeed?
    /// The list keeps the end of the transcript in view as it grows. Only the
    /// user's own scrolling lets go of it (and coming back down takes it up
    /// again): content growing below and the list's animated scroll to the
    /// bottom leave it alone, or a card arriving during that animation stayed
    /// out of view (TestFlight 2.4.0).
    @State private var followsBottom = true
    @State private var isUserScrolling = false
    /// Bumped by a send, so the list follows the user's own message down.
    @State private var scrollToBottom = 0
    @State private var wasBackgrounded = false
    @State private var showAbout = false
    @State private var showApprovals = false
    /// Read for the approvals in the menu, which are gone while they are unknown.
    @State private var preferences: Preferences = .defaults
    @State private var showRename = false
    @State private var renameText = ""
    @State private var showDelete = false
    @State private var errorMessage: String?
    /// The step groups the user opened, kept while the screen lives.
    @State private var expandedSteps: Set<String> = []

    private static let bottomId = "chat-bottom"

    /// Within 120 pt of the end of the transcript counts as at the bottom.
    private nonisolated static func isNearBottom(_ geometry: ScrollGeometry) -> Bool {
        geometry.visibleRect.maxY >= geometry.contentSize.height - 120
    }

    private var isCurrent: Bool {
        store.openId == route.id
    }

    private var messages: [ChatMessage] {
        isCurrent ? store.transcript.messages : []
    }

    private var pending: [ChatPendingMessage] {
        store.pending.filter { $0.conversationId == route.id }
    }

    private var queued: [ChatQueuedMessage] {
        isCurrent ? store.transcript.queued : []
    }

    private var activeRun: ChatRun? {
        isCurrent ? store.transcript.activeRun : nil
    }

    private var title: String {
        guard let title = store.title(of: route.id), !title.isEmpty else { return L10n.chatNewChat }
        return title
    }

    private var savedCopy: ChatSavedCopy? {
        isCurrent ? store.savedCopy : nil
    }

    var body: some View {
        content
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .ledgerScreenBackground()
            .safeAreaInset(edge: .bottom, spacing: 0) {
                composerArea
            }
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
            .ledgerToolbarActions {
                menu
            }
            .settlesChatUnlock()
            .task(id: route.id) {
                await store.open(route)
            }
            .task {
                await loadPreferences()
            }
            .onDisappear {
                store.close(route.id)
            }
            .onChange(of: store.replacement) { _, replacement in
                guard let replacement, replacement.shownId == route.id else { return }
                store.replacement = nil
                onOpen(replacement.route)
            }
            .onChange(of: scenePhase) { _, phase in
                if phase == .background {
                    wasBackgrounded = true
                    store.suspend(route.id)
                } else if phase == .active, wasBackgrounded {
                    wasBackgrounded = false
                    Task { await store.resume(route.id) }
                }
            }
            .sheet(isPresented: $showAbout) {
                ChatAboutSheet()
                    .ledgerSheet()
            }
            .sheet(isPresented: $showApprovals) {
                ChatApprovalsSheet(preferences: $preferences)
                    .ledgerSheet()
            }
            .alert(L10n.chatRenameTitle, isPresented: $showRename) {
                TextField(L10n.chatTitlePlaceholder, text: $renameText)
                Button(L10n.save) {
                    Task { await rename() }
                }
                Button(L10n.cancel, role: .cancel) {}
            }
            .confirmationDialog(L10n.chatDeleteTitle, isPresented: $showDelete, titleVisibility: .visible) {
                Button(L10n.delete, role: .destructive) {
                    Task { await delete() }
                }
            } message: {
                Text(L10n.chatDeleteMessage)
            }
            .alert(
                L10n.error,
                isPresented: .init(get: { errorMessage != nil }, set: { if !$0 { errorMessage = nil } })
            ) {
                Button(L10n.ok, role: .cancel) {}
            } message: {
                if let errorMessage { Text(errorMessage) }
            }
    }

    // MARK: - Content

    @ViewBuilder
    private var content: some View {
        if isCurrent, store.detailState == .missing {
            LedgerEmptyState(title: L10n.chatNotice(.conversationMissing))
                .padding(.horizontal, Ledger.Metric.screenPadding)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
                .ledgerScreenBackground()
        } else if isCurrent, case let .failed(notice) = store.detailState, messages.isEmpty {
            ChatLoadFailedView(notice: notice) {
                Task { await store.retryLoad() }
            }
        } else if !isCurrent || (store.detailState != .loaded && messages.isEmpty) {
            LoadingView()
        } else {
            transcript
        }
    }

    /// A plain stack, not a lazy one: anchored to the bottom, a lazy stack
    /// worked from estimated heights when the screen's height changed (the
    /// keyboard, the photo strip over the composer) and could leave the
    /// transcript blank until the next scroll (TestFlight 2.4.0). A chat holds
    /// at most 40 questions, and finished answers are parsed once
    /// (`ChatMarkdownCache`).
    private var transcript: some View {
        ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    transcriptRows
                    Color.clear
                        .frame(height: 1)
                        .id(Self.bottomId)
                }
                .padding(.horizontal, Ledger.Metric.screenPadding)
                .padding(.vertical, 16)
            }
            .ledgerScreenBackground()
            .defaultScrollAnchor(.bottom)
            .scrollDismissesKeyboard(.interactively)
            .onScrollGeometryChange(for: Bool.self) { geometry in
                Self.isNearBottom(geometry)
            } action: { _, nearBottom in
                if nearBottom {
                    followsBottom = true
                } else if isUserScrolling {
                    followsBottom = false
                }
            }
            .onScrollPhaseChange { oldPhase, newPhase, context in
                let nearBottom = Self.isNearBottom(context.geometry)
                let wasUserScrolling = isUserScrolling
                isUserScrolling = newPhase == .interacting || newPhase == .decelerating
                if isUserScrolling || wasUserScrolling {
                    followsBottom = nearBottom
                } else if oldPhase == .animating, newPhase == .idle, followsBottom, !nearBottom {
                    // The bottom moved on while the scroll to it ran.
                    proxy.scrollTo(Self.bottomId, anchor: .bottom)
                }
            }
            .onChange(of: scrollToBottom) { _, _ in
                proxy.scrollTo(Self.bottomId, anchor: .bottom)
            }
            .onChange(of: scrollSignature) { _, _ in
                guard followsBottom, !isUserScrolling else { return }
                if reduceMotion {
                    proxy.scrollTo(Self.bottomId, anchor: .bottom)
                } else {
                    withAnimation(.easeOut(duration: 0.2)) {
                        proxy.scrollTo(Self.bottomId, anchor: .bottom)
                    }
                }
            }
        }
    }

    @ViewBuilder
    private var transcriptRows: some View {
        if !privacyAcknowledged {
            ChatPrivacyCard {
                privacyAcknowledged = true
            }
        }
        if let savedCopy {
            LedgerFormNote(
                savedCopy == .missing ? L10n.offlineChatMissing : L10n.offlineSavedCopy,
                systemImage: "icloud.slash"
            )
        } else if messages.isEmpty, pending.isEmpty, queued.isEmpty {
            ChatEmptyState(isEnabled: store.unavailableNotice == nil, onSelect: select)
        }
        ForEach(messages) { message in
            ChatMessageView(
                message: message,
                activity: ChatMessageActivity.of(message, isLast: message.id == messages.last?.id, run: activeRun),
                expandedSteps: $expandedSteps,
                onNewChat: { startNewChat(after: message) },
                onRetry: retryAction(for: message)
            )
        }
        if let thinking = thinkingText {
            ChatThinkingRow(text: thinking)
        }
        queuedRows
        ForEach(pending) { message in
            ChatPendingMessageView(
                message: message,
                onRetry: { store.retry(message.id) },
                onDiscard: { discard(message.id, restore: false) },
                onEdit: { discard(message.id, restore: true) },
                onNewChat: { onOpen(store.moveToNewChat(message.id)) }
            )
        }
        if isCurrent, let notice = store.notice {
            ChatNoticeRow(notice: notice, onNewChat: { startNewChat(after: nil) })
        }
    }

    private var queuedRows: some View {
        ForEach(queued) { message in
            ChatQueuedMessageView(
                message: message,
                isResending: store.resendingIds.contains(message.id),
                onResend: { Task { await store.resendQueued(message.id) } },
                onRemove: { Task { await store.removeQueued(message.id) } },
                onNewChat: { onOpen(store.startNewChat(carrying: message.text)) }
            )
        }
    }

    /// Changes whenever the transcript grows, including streamed text.
    private var scrollSignature: [Int] {
        let last = messages.last
        let lastText = last?.parts.last?.text?.count ?? 0
        let held = queued.filter { $0.holdReason != nil }.count
        return [
            messages.count, last?.parts.count ?? 0, lastText, pending.count, queued.count, held,
            thinkingText == nil ? 0 : 1,
        ]
    }

    /// The run works on something not on screen yet: before its first part,
    /// or after a decided confirmation. Steps at the end of the answer show
    /// their own spinner until the next block arrives (`ChatMessageLayout`),
    /// and streaming text speaks for itself.
    private var thinkingText: String? {
        guard let run = activeRun, run.isActive, run.status != ChatRunStatus.awaitingConfirmation else { return nil }
        if store.connection == .reconnecting {
            return L10n.chatReconnecting
        }
        if run.status == ChatRunStatus.queued {
            return L10n.chatQueued
        }
        guard let last = messages.last, !last.isFromUser else { return L10n.chatThinking }
        guard let part = last.parts.last(where: { $0.type != ChatMessagePart.placeholderType }) else {
            return L10n.chatThinking
        }
        if part.type == ChatMessagePart.textType {
            return nil
        }
        if part.type == ChatMessagePart.toolType, last.isInProgress {
            return nil
        }
        return L10n.chatThinking
    }

    // MARK: - Composer

    @ViewBuilder
    private var composerArea: some View {
        VStack(spacing: 0) {
            if let unavailable = store.unavailableNotice {
                ChatUnavailableBanner(notice: unavailable)
                    .padding(.horizontal, Ledger.Metric.screenPadding)
                    .padding(.top, 12)
            }
            ChatComposer(
                conversationId: route.id,
                isEnabled: canCompose,
                isAnswering: isAnswering,
                isWaiting: activeRun?.status == ChatRunStatus.awaitingConfirmation,
                isStopping: store.isCancelling,
                seed: $seed,
                onSend: send,
                onStop: { Task { await store.cancelRun() } }
            )
            .id(route.id)
        }
        .background(Ledger.ground.ignoresSafeArea(edges: .bottom))
        .overlay(alignment: .top) {
            Rectangle()
                .fill(Ledger.hairline)
                .frame(height: Ledger.Metric.hairline)
        }
    }

    /// Only once the chat is on screen: a send into a chat still loading, or
    /// one that failed to load, would land next to messages it cannot show.
    private var canCompose: Bool {
        store.unavailableNotice == nil && isCurrent && store.detailState == .loaded
    }

    private var isAnswering: Bool {
        guard let run = activeRun, run.isActive else { return false }
        return run.status != ChatRunStatus.awaitingConfirmation
    }

    // MARK: - Menu

    private var menu: some View {
        Menu {
            Button {
                startNewChat()
            } label: {
                Label(L10n.chatNewChat, systemImage: ChatSymbols.newChat)
            }
            Button {
                renameText = title == L10n.chatNewChat ? "" : title
                showRename = true
            } label: {
                Label(L10n.chatRename, systemImage: "pencil")
            }
            if ChatApproval.isConfigurable(preferences, capability: store.capability) {
                Button {
                    preferences = preferencesRepository.preferences() ?? preferences
                    showApprovals = true
                } label: {
                    Label(L10n.chatApprovals, systemImage: "checklist")
                }
            }
            Button {
                showAbout = true
            } label: {
                Label(L10n.chatAbout, systemImage: "info.circle")
            }
            Divider()
            Button(role: .destructive) {
                showDelete = true
            } label: {
                Label(L10n.delete, systemImage: "trash")
            }
        } label: {
            LedgerIconGlyph(systemImage: "ellipsis")
                .accessibilityLabel(L10n.chatMoreActions)
        }
        .buttonStyle(.ledgerPress)
    }

    // MARK: - Actions

    /// The stored copy, or the server's while that one predates the approvals.
    private func loadPreferences() async {
        preferences = preferencesRepository.preferences() ?? .defaults
        guard preferences.chatAutoApproveAll == nil else { return }
        try? await preferencesRepository.refresh()
        preferences = preferencesRepository.preferences() ?? .defaults
    }

    private func send(_ text: String, _ images: [UIImage]) {
        followsBottom = true
        scrollToBottom += 1
        store.send(text: text, images: images, in: route.id, contextDate: contextDate())
    }

    /// "Try again" for the failed answer the chat ends with, once nothing runs
    /// or is on its way (`ChatRetry`).
    private func retryAction(for message: ChatMessage) -> (() -> Void)? {
        let offers = ChatRetry.offersRetry(
            message,
            isLast: message.id == messages.last?.id,
            run: activeRun,
            hasPending: !pending.isEmpty || !queued.isEmpty,
            canSend: canCompose && savedCopy == nil,
            userMessages: store.transcript.userMessageCount
        )
        guard offers else { return nil }
        return {
            followsBottom = true
            scrollToBottom += 1
            store.retryAnswer(in: route.id, contextDate: contextDate())
        }
    }

    private func select(_ suggestion: ChatSuggestion) {
        if suggestion.sendsImmediately {
            send(suggestion.prompt, [])
        } else {
            seed = ChatComposerSeed(text: suggestion.prompt)
        }
    }

    /// Delete drops the message; Edit puts its text and photos back in the
    /// composer, after what is being typed there.
    private func discard(_ id: String, restore: Bool) {
        Task {
            guard let message = await store.discard(id), restore,
                  let text = ChatRetry.composerText(restoring: message, after: store.draft(for: route.id))
            else { return }
            seed = ChatComposerSeed(text: text, images: message.images)
        }
    }

    private func startNewChat() {
        onOpen(store.startNewChat())
    }

    /// From a run that ended because the chat is full: the message that asked
    /// for it (or, for a run without an answer, the last one) goes along, the
    /// question behind it when it was a Try again (`ChatRetry.question`).
    private func startNewChat(after message: ChatMessage?) {
        onOpen(store.startNewChat(carrying: ChatRetry.question(answeredBy: message, in: messages)))
    }

    private func rename() async {
        if let notice = await store.renameConversation(id: route.id, title: renameText) {
            errorMessage = notice.message
        }
    }

    private func delete() async {
        if let notice = await store.deleteConversation(id: route.id) {
            errorMessage = notice.message
        } else {
            dismiss()
        }
    }
}

struct ChatLoadFailedView: View {
    let notice: ChatNotice
    let retry: () -> Void

    var body: some View {
        LedgerEmptyState(title: L10n.somethingWentWrong, message: notice.message) {
            Button(L10n.retry, action: retry)
                .buttonStyle(.ledgerSecondary)
        }
        .padding(.horizontal, Ledger.Metric.screenPadding)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
    }
}
