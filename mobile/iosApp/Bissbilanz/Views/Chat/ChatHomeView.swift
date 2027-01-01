import SwiftUI

/// The assistant chat's start: the conversations, most recently active first,
/// with new chat, rename and delete. With no conversation yet it goes
/// straight to a new chat. Needs an account; in Local mode it says so.
struct ChatHomeView: View {
    /// The diary day the screen that opened the chat shows, sent as context.
    /// Read when a message goes out, not when the chat opened.
    var contextDate: @MainActor () -> String? = { nil }
    /// The instance ContentView shows for a photo share (the chat tab, or the
    /// sheet when the tab is not in the bar) opens the chat picked for it;
    /// pushed copies leave it alone.
    var opensSharedChats = false

    @Environment(ChatStore.self) private var store
    @Environment(AppModeManager.self) private var appModeManager
    @Environment(PreferencesRepository.self) private var preferencesRepository
    @State private var openChat: ChatRoute?
    @State private var didOpenFirstChat = false
    @State private var renameTarget: ChatConversationListItem?
    @State private var showRename = false
    @State private var renameText = ""
    @State private var deleting: ChatConversationListItem?
    @State private var errorMessage: String?
    @Environment(\.isPresented) private var isPresented

    /// Pushed from Settings or Today rather than shown as the chat tab's root.
    private var isPushed: Bool {
        isPresented
    }

    var body: some View {
        Group {
            if appModeManager.isLocal {
                ChatHomeScreen(showsHeader: !isPushed, onNewChat: nil) {
                    LedgerEmptyState(title: L10n.chatTabLabel, message: L10n.chatSignInRequired)
                        .padding(.horizontal, Ledger.Metric.screenPadding)
                    Spacer(minLength: 0)
                }
            } else {
                ChatHomeScreen(showsHeader: !isPushed, onNewChat: { openChat = store.startNewChat() }) {
                    content
                }
            }
        }
        .ledgerScreenBackground()
        .ledgerStatusBarBackground()
        .navigationTitle(L10n.chatListTitle)
        .navigationBarTitleDisplayMode(.inline)
        // A tab root draws its own header; pushed (from Settings or Today) the
        // native bar stays for the back button and carries New chat.
        .toolbar(isPushed ? .automatic : .hidden, for: .navigationBar)
        .ledgerToolbarActions {
            if isPushed, !appModeManager.isLocal {
                LedgerIconButton(systemImage: ChatSymbols.newChat, accessibilityLabel: L10n.chatNewChat) {
                    openChat = store.startNewChat()
                }
            }
        }
        .navigationDestination(item: $openChat) { route in
            ChatConversationView(route: route, contextDate: contextDate) { next in
                openChat = next
            }
            .id(route.id)
        }
        .onChange(of: store.requestedRoute, initial: true) { _, route in
            guard opensSharedChats, let route else { return }
            store.requestedRoute = nil
            // The chat this screen already holds stays as it is.
            if openChat?.id != route.id {
                openChat = route
            }
        }
        .settlesChatUnlock()
        .task {
            await load()
        }
        // A run left working in the background ends without this screen
        // following it; the rows catch up while one is shown as working.
        .task(id: listPollInterval) {
            while let interval = listPollInterval, !Task.isCancelled {
                try? await Task.sleep(for: .seconds(interval))
                if Task.isCancelled { return }
                await store.loadConversations()
            }
        }
        .alert(L10n.chatRenameTitle, isPresented: $showRename) {
            TextField(L10n.chatTitlePlaceholder, text: $renameText)
            Button(L10n.save) {
                guard let item = renameTarget else { return }
                Task { await rename(item) }
            }
            Button(L10n.cancel, role: .cancel) {}
        }
        .confirmationDialog(
            L10n.chatDeleteTitle,
            isPresented: .init(get: { deleting != nil }, set: { if !$0 { deleting = nil } }),
            titleVisibility: .visible,
            presenting: deleting
        ) { item in
            Button(L10n.delete, role: .destructive) {
                Task { await delete(item) }
            }
        } message: { _ in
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

    /// Every 5 s while a run works, every 30 s while one only waits for a
    /// confirmation or the server was out of reach, not at all otherwise or
    /// while a chat is open on top.
    private var listPollInterval: TimeInterval? {
        guard openChat == nil else { return nil }
        if store.isListOutOfReach { return 30 }
        let runs = store.conversations.compactMap(\.activeRun).filter(\.isActive)
        if runs.contains(where: { $0.status != ChatRunStatus.awaitingConfirmation }) {
            return 5
        }
        return runs.isEmpty ? nil : 30
    }

    @ViewBuilder
    private var content: some View {
        if !store.hasLoadedList, store.conversations.isEmpty {
            LoadingView()
        } else if store.conversations.isEmpty, let notice = store.listNotice {
            ChatLoadFailedView(notice: notice) {
                Task { await load() }
            }
        } else if store.conversations.isEmpty {
            emptyList
        } else {
            list
        }
    }

    private var emptyList: some View {
        VStack(alignment: .leading, spacing: 0) {
            LedgerEmptyState(title: L10n.chatEmptyListTitle, message: L10n.chatEmptyListMessage) {
                Button(L10n.chatStartChat) {
                    openChat = store.startNewChat()
                }
                .buttonStyle(.ledgerPrimary)
            }
            .padding(.horizontal, Ledger.Metric.screenPadding)
            Spacer(minLength: 0)
        }
    }

    private var list: some View {
        List {
            if let unavailable = store.unavailableNotice {
                ChatUnavailableBanner(notice: unavailable, bleeds: false)
                    .padding(.vertical, 10)
                    .listRowInsets(EdgeInsets(
                        top: 0,
                        leading: Ledger.Metric.screenPadding - Ledger.Metric.expandedBleed,
                        bottom: 0,
                        trailing: Ledger.Metric.screenPadding - Ledger.Metric.expandedBleed
                    ))
                    .listRowBackground(Ledger.ground)
                    .listRowSeparator(.hidden)
            }
            if store.isListOutOfReach {
                LedgerFormNote(L10n.offlineSavedCopy, systemImage: "icloud.slash")
                    .ledgerListRow(top: 12, bottom: 12)
            }
            ForEach(store.conversations) { item in
                row(item)
            }
        }
        .ledgerList()
        .refreshable {
            await store.loadConversations()
        }
    }

    private func row(_ item: ChatConversationListItem) -> some View {
        Button {
            openChat = ChatRoute(id: item.id, isNew: false)
        } label: {
            ChatConversationRow(item: item, unsent: store.unsentPhase(in: item.id))
        }
        .buttonStyle(.ledgerPress)
        .ledgerListRow()
        .swipeActions(edge: .trailing, allowsFullSwipe: false) {
            Button(role: .destructive) {
                deleting = item
            } label: {
                Label(L10n.delete, systemImage: "trash")
            }
            .tint(LedgerSwipe.destructive)
            Button {
                beginRename(item)
            } label: {
                Label(L10n.chatRename, systemImage: "pencil")
            }
            .tint(LedgerSwipe.neutral)
        }
        .contextMenu {
            Button {
                beginRename(item)
            } label: {
                Label(L10n.chatRename, systemImage: "pencil")
            }
            Button(role: .destructive) {
                deleting = item
            } label: {
                Label(L10n.delete, systemImage: "trash")
            }
        }
    }

    private func load() async {
        await store.loadConversations()
        if !didOpenFirstChat, store.hasLoadedList, store.listNotice == nil, store.conversations.isEmpty,
           openChat == nil
        {
            didOpenFirstChat = true
            openChat = store.startNewChat()
        }
        await refreshCapability()
    }

    /// The chat half of the capability comes with the preferences read.
    private func refreshCapability() async {
        do {
            try await preferencesRepository.refresh()
        } catch {
            ErrorReporter.addBreadcrumb("Chat capability refresh failed", category: "chat", data: [
                "reason": ErrorReporter.reason(for: error)
            ])
        }
    }

    private func beginRename(_ item: ChatConversationListItem) {
        renameText = item.title ?? ""
        renameTarget = item
        showRename = true
    }

    private func rename(_ item: ChatConversationListItem) async {
        if let notice = await store.renameConversation(id: item.id, title: renameText) {
            errorMessage = notice.message
        }
    }

    private func delete(_ item: ChatConversationListItem) async {
        if let notice = await store.deleteConversation(id: item.id) {
            errorMessage = notice.message
        }
    }
}

/// The chat list's frame: the Ledger screen header (title and New chat) when
/// the list is a tab root, then the content filling the rest.
private struct ChatHomeScreen<Content: View>: View {
    let showsHeader: Bool
    let onNewChat: (() -> Void)?
    @ViewBuilder let content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if showsHeader {
                LedgerScreenHeader(title: L10n.chatListTitle) {
                    if let onNewChat {
                        LedgerIconButton(
                            systemImage: ChatSymbols.newChat,
                            accessibilityLabel: L10n.chatNewChat,
                            action: onNewChat
                        )
                    }
                }
                .padding(.horizontal, Ledger.Metric.screenPadding)
                .padding(.top, 8)
                .padding(.bottom, 14)
            }
            VStack(alignment: .leading, spacing: 0) {
                content
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        }
    }
}

/// A conversation as a two-line ledger row: its title, then when it was last
/// active, or that it is working or waiting for you.
struct ChatConversationRow: View {
    let item: ChatConversationListItem
    /// How its messages stand that did not go out.
    var unsent: OutboxPhase?

    private var isWorking: Bool {
        item.activeRun?.isActive == true
    }

    private var isWaiting: Bool {
        item.activeRun?.status == ChatRunStatus.awaitingConfirmation
    }

    var body: some View {
        HStack(spacing: 12) {
            VStack(alignment: .leading, spacing: 3) {
                Text(item.title ?? L10n.chatNewChat)
                    .ledgerType(.body)
                    .foregroundStyle(Ledger.ink)
                    .lineLimit(2)
                subtitle
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if isWorking, !isWaiting {
                ProgressView()
                    .controlSize(.small)
            } else if isWaiting {
                Image(systemName: "hand.raised")
                    .font(.ledger(.footnote, weight: .semibold))
                    .foregroundStyle(Ledger.warning)
                    .accessibilityHidden(true)
            }
        }
        .padding(.vertical, 10)
        .frame(minHeight: Ledger.Metric.pickerRowHeight)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder
    private var subtitle: some View {
        if let unsent {
            Text(unsent == .refused ? L10n.chatNotSent : L10n.offlineWaiting)
                .ledgerType(.labelMedium)
                .foregroundStyle(unsent == .refused ? Ledger.warning : Ledger.secondary)
        } else if isWaiting {
            Text(L10n.chatWaitingForYou)
                .ledgerType(.labelMedium)
                .foregroundStyle(Ledger.warning)
        } else if isWorking {
            Text(L10n.chatWorking)
                .ledgerType(.label)
                .foregroundStyle(Ledger.secondary)
        } else if let when = ChatFormatting.relative(item.lastMessageAt ?? item.updatedAt) {
            Text(when)
                .ledgerType(.label)
                .foregroundStyle(Ledger.secondary)
        }
    }
}
