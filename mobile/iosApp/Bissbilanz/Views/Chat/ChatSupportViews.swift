import SwiftUI

enum ChatSymbols {
    static let chat = "bubble.left.and.text.bubble.right"
    static let newChat = "square.and.pencil"
}

/// A starting point on an empty chat. Questions go out at once; the meal one
/// fills the composer for the user to finish.
struct ChatSuggestion: Identifiable {
    let id: String
    let title: String
    let systemImage: String
    let prompt: String
    let sendsImmediately: Bool

    static var all: [ChatSuggestion] {
        [
            ChatSuggestion(
                id: "today", title: L10n.chatSuggestionToday, systemImage: "target",
                prompt: L10n.chatSuggestionToday, sendsImmediately: true
            ),
            ChatSuggestion(
                id: "remaining", title: L10n.chatSuggestionRemaining, systemImage: "fork.knife",
                prompt: L10n.chatSuggestionRemaining, sendsImmediately: true
            ),
            ChatSuggestion(
                id: "log", title: L10n.chatSuggestionLogMeal, systemImage: "plus.bubble",
                prompt: L10n.chatSuggestionLogMealPrompt, sendsImmediately: false
            ),
            ChatSuggestion(
                id: "weekly", title: L10n.chatSuggestionWeekly, systemImage: "chart.line.uptrend.xyaxis",
                prompt: L10n.chatSuggestionWeekly, sendsImmediately: true
            )
        ]
    }
}

/// An empty chat: what the assistant can do, then a few questions to start
/// with as ledger rows (an accent arrow says the row sends).
struct ChatEmptyState: View {
    let isEnabled: Bool
    let onSelect: (ChatSuggestion) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 24) {
            VStack(alignment: .leading, spacing: 6) {
                LedgerTitle(L10n.chatEmptyTitle)
                Text(L10n.chatEmptyMessage)
                    .ledgerType(.bodyDense)
                    .foregroundStyle(Ledger.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
            VStack(alignment: .leading, spacing: 0) {
                LedgerSectionHeader(L10n.ledgerChatSuggestions)
                ForEach(ChatSuggestion.all) { suggestion in
                    ChatSuggestionButton(suggestion: suggestion) {
                        onSelect(suggestion)
                    }
                    .disabled(!isEnabled)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.top, 12)
    }
}

private struct ChatSuggestionButton: View {
    let suggestion: ChatSuggestion
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            LedgerRowFrame {
                HStack(spacing: 12) {
                    Text(suggestion.title)
                        .ledgerType(.bodyDense)
                        .foregroundStyle(Ledger.ink)
                        .multilineTextAlignment(.leading)
                        .fixedSize(horizontal: false, vertical: true)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    Image(systemName: suggestion.sendsImmediately ? "arrow.up" : "square.and.pencil")
                        .font(.ledger(.footnote, weight: .semibold))
                        .foregroundStyle(Ledger.accent)
                        .accessibilityHidden(true)
                }
            }
        }
        .buttonStyle(.ledgerPress)
    }
}

/// The first-use notice: what leaves the device and where it goes. Shown
/// until acknowledged; the same text stays reachable from the chat's menu.
struct ChatPrivacyCard: View {
    let onAcknowledge: () -> Void

    @Environment(BissbilanzAPI.self) private var api

    var body: some View {
        LedgerNotice(
            L10n.chatPrivacyBody + "\n\n" + L10n.chatPrivacyChanges,
            title: L10n.chatPrivacyTitle,
            systemImage: "hand.raised"
        ) {
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 16) { actions }
                VStack(alignment: .leading, spacing: 8) { actions }
            }
        }
    }

    @ViewBuilder
    private var actions: some View {
        Button(L10n.chatPrivacyAcknowledge, action: onAcknowledge)
            .buttonStyle(.ledgerPrimary)
            .controlSize(.small)
        if let url = ChatPrivacyLink.url(baseURL: api.baseURL) {
            Link(L10n.privacyPolicy, destination: url)
                .ledgerType(.labelStrong)
                .foregroundStyle(Ledger.accent)
        }
    }
}

/// Today's note that an administrator enabled the assistant for the user,
/// until it is put away or the chat is opened.
struct ChatUnlockedNotice: View {
    let onOpen: () -> Void
    let onDismiss: () -> Void

    var body: some View {
        LedgerNotice(L10n.chatUnlockedBody, title: L10n.chatUnlockedTitle, systemImage: ChatSymbols.chat) {
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 16) { actions }
                VStack(alignment: .leading, spacing: 8) { actions }
            }
        }
    }

    @ViewBuilder
    private var actions: some View {
        Button(L10n.chatStartChat, action: onOpen)
            .buttonStyle(.ledgerPrimary)
            .controlSize(.small)
        Button(L10n.dismiss, action: onDismiss)
            .buttonStyle(.ledgerQuiet)
    }
}

/// Settles Today's note once a chat screen shows with access. Only while it is
/// on screen: the tab bar keeps a visited chat tab alive behind the others.
private struct SettlesChatUnlock: ViewModifier {
    @Environment(ChatStore.self) private var store
    @State private var isOnScreen = false

    func body(content: Content) -> some View {
        content
            .onAppear { isOnScreen = true }
            .onDisappear { isOnScreen = false }
            .onChange(of: isOnScreen && store.capability?.available == true, initial: true) { _, isOpened in
                if isOpened { store.settleUnlock() }
            }
    }
}

extension View {
    func settlesChatUnlock() -> some View {
        modifier(SettlesChatUnlock())
    }
}

enum ChatPrivacyLink {
    static func url(baseURL: String) -> URL? {
        URL(string: "\(baseURL)/privacy")
    }
}

/// The privacy notice again, with this month's remaining budget.
struct ChatAboutSheet: View {
    @Environment(\.dismiss) private var dismiss
    @Environment(BissbilanzAPI.self) private var api
    @Environment(ChatStore.self) private var store

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                LedgerScreenHeader(eyebrow: L10n.chatListTitle, title: L10n.chatPrivacyTitle) {
                    Button(L10n.close) { dismiss() }
                        .buttonStyle(.ledgerQuiet)
                }
                VStack(alignment: .leading, spacing: 12) {
                    Text(L10n.chatPrivacyBody)
                    Text(L10n.chatPrivacyChanges)
                }
                .ledgerType(.bodyDense)
                .foregroundStyle(Ledger.ink)
                .fixedSize(horizontal: false, vertical: true)
                VStack(alignment: .leading, spacing: 0) {
                    if let remaining = store.capability?.remainingBudgetUsd {
                        Text(L10n.aiTaskProcessorClaudeRemaining(remaining))
                            .ledgerType(.rowValueLarge)
                            .foregroundStyle(Ledger.secondary)
                            .frame(maxWidth: .infinity, minHeight: SettingsMetric.rowHeight, alignment: .leading)
                            .ledgerDivider()
                    }
                    if let url = ChatPrivacyLink.url(baseURL: api.baseURL) {
                        SettingLinkRow(L10n.privacyPolicy, destination: url)
                    }
                }
            }
            .padding(.horizontal, Ledger.Metric.screenPadding)
            .padding(.top, 20)
            .padding(.bottom, 24)
        }
        .ledgerScreenBackground()
        .presentationDetents([.medium, .large])
        .presentationBackground(Ledger.ground)
    }
}

/// Why the composer is off, while the conversations stay readable.
struct ChatUnavailableBanner: View {
    let notice: ChatNotice
    var bleeds = true

    var body: some View {
        LedgerNotice(
            L10n.chatComposerDisabled,
            title: notice.message,
            systemImage: "exclamationmark.circle",
            tone: .warning,
            bleeds: bleeds
        )
    }
}

/// A run's end or a request's failure, with "New chat" when the chat is full
/// and "Try again" when given `onRetry` (the failed answer the chat ends
/// with, `ChatRetry`).
struct ChatNoticeRow: View {
    let notice: ChatNotice
    var onNewChat: (() -> Void)?
    var onRetry: (() -> Void)?

    /// Beside Try again, the generic failure does not ask to try again too.
    private var text: String {
        onRetry != nil && notice == .failed ? L10n.chatNoticeFailedShort : notice.message
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Image(systemName: "info.circle")
                    .font(.ledger(.footnote, weight: .medium))
                    .foregroundStyle(Ledger.tertiary)
                    .accessibilityHidden(true)
                Text(text)
                    .ledgerType(.label)
                    .foregroundStyle(Ledger.secondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if notice.offersNewChat, let onNewChat {
                Button(L10n.chatNewChat, action: onNewChat)
                    .buttonStyle(.ledgerSecondary)
                    .controlSize(.small)
            } else if let onRetry {
                Button(L10n.chatTryAgain, action: onRetry)
                    .buttonStyle(.ledgerSecondary)
                    .accessibilityHint(L10n.chatTryAgainHint)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

enum ChatFormatting {
    /// "5 minutes ago" / "vor 5 Minuten", in the app's language.
    static func relative(_ isoTimestamp: String?) -> String? {
        guard let isoTimestamp, let date = DateFormatting.isoDateTime(from: isoTimestamp) else { return nil }
        return date.formatted(
            Date.RelativeFormatStyle(presentation: .named, unitsStyle: .wide)
                .locale(Locale(identifier: L10n.currentLocale.rawValue))
        )
    }
}
