import SwiftUI

/// One message of the transcript: the user's on the right as a raised block,
/// the assistant's as plain text on the ground, full width, its parts top to
/// bottom with its tool steps folded into rows.
struct ChatMessageView: View {
    let message: ChatMessage
    /// The answer that is still streaming: its text is parsed on every delta,
    /// the others come from the cache.
    var isStreaming = false
    /// The step groups open on this screen, by `ChatStepGroup.id`.
    var expandedSteps: Binding<Set<String>> = .constant([])
    var onNewChat: () -> Void

    var body: some View {
        if message.isFromUser {
            ChatUserMessage(message: message)
        } else {
            ChatAssistantMessage(
                message: message,
                isStreaming: isStreaming,
                expandedSteps: expandedSteps,
                onNewChat: onNewChat
            )
        }
    }
}

private struct ChatUserMessage: View {
    let message: ChatMessage
    @State private var galleryIndex: Int?

    private var text: String {
        message.parts.filter { $0.type == ChatMessagePart.textType }.compactMap(\.text).joined(separator: "\n")
    }

    private var imageUrls: [String] {
        message.parts.filter { $0.type == ChatMessagePart.imageType }.compactMap(\.url)
    }

    var body: some View {
        VStack(alignment: .trailing, spacing: 6) {
            if !imageUrls.isEmpty {
                ChatPhotoStrip(count: imageUrls.count) { index in
                    Button {
                        galleryIndex = index
                    } label: {
                        FoodImageView(imageUrl: imageUrls[index])
                            .frame(width: 88, height: 88)
                            .clipShape(RoundedRectangle(cornerRadius: Ledger.Radius.large, style: .continuous))
                    }
                    .buttonStyle(.ledgerPress)
                    .accessibilityLabel(L10n.chatPhoto(index + 1))
                }
            }
            if !text.isEmpty {
                ChatUserBubble(text: text)
            }
        }
        .frame(maxWidth: .infinity, alignment: .trailing)
        .padding(.leading, 48)
        .fullScreenCover(isPresented: Binding(
            get: { galleryIndex != nil },
            set: { if !$0 { galleryIndex = nil } }
        )) {
            AiTaskImageViewer(imageUrls: imageUrls, initialIndex: galleryIndex ?? 0) {
                galleryIndex = nil
            }
            .ledgerSheet()
        }
    }
}

/// The user's words as the one raised block of the transcript: raised fill,
/// radius 12, ink text. A long press offers Copy.
struct ChatUserBubble: View {
    let text: String

    var body: some View {
        Text(text)
            .ledgerType(.body)
            .foregroundStyle(Ledger.ink)
            .padding(.horizontal, 14)
            .padding(.vertical, 11)
            .background(Ledger.raised, in: RoundedRectangle(cornerRadius: Ledger.Radius.large, style: .continuous))
            .contentShape(
                .contextMenuPreview,
                RoundedRectangle(cornerRadius: Ledger.Radius.large, style: .continuous)
            )
            .contextMenu {
                ChatCopyMenuItem { text }
            }
            .accessibilityLabel(L10n.chatYou + ": " + text)
            .accessibilityAction(named: L10n.chatCopy) {
                UIPasteboard.general.string = text
            }
    }
}

/// "Copy" in a message's long-press menu. The text is built on the tap.
struct ChatCopyMenuItem: View {
    let text: () -> String

    var body: some View {
        Button {
            UIPasteboard.general.string = text()
        } label: {
            Label(L10n.chatCopy, systemImage: "doc.on.doc")
        }
    }
}

/// Photos in a row, trailing-aligned like the bubble under them.
struct ChatPhotoStrip<Item: View>: View {
    let count: Int
    @ViewBuilder let item: (Int) -> Item

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 6) {
                ForEach(0 ..< count, id: \.self) { index in
                    item(index)
                }
            }
        }
        .scrollBounceBehavior(.basedOnSize)
        .defaultScrollAnchor(.trailing)
        .frame(height: 88)
    }
}

/// An answer: its blocks from `ChatMessageLayout`, then, once it has finished
/// with some text, the copy button. A long press offers Copy too.
private struct ChatAssistantMessage: View {
    let message: ChatMessage
    let isStreaming: Bool
    let expandedSteps: Binding<Set<String>>
    var onNewChat: () -> Void

    var body: some View {
        let items = ChatMessageLayout.items(for: message, isStreaming: isStreaming)
        let canCopy = ChatCopyText.canCopy(message)
        VStack(alignment: .leading, spacing: 10) {
            ForEach(items) { item in
                ChatMessageItemView(
                    item: item,
                    isStreaming: isStreaming && item.partIndex == message.parts.count - 1,
                    isExpanded: expansion(of: item.id),
                    onNewChat: onNewChat
                )
            }
            if canCopy {
                ChatCopyButton(message: message)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .contextMenu {
            if canCopy {
                ChatCopyMenuItem { ChatCopyText.text(for: message) }
            }
        }
    }

    private func expansion(of id: String) -> Binding<Bool> {
        Self.membership(of: id, in: expandedSteps)
    }

    private static func membership(of id: String, in ids: Binding<Set<String>>) -> Binding<Bool> {
        Binding(
            get: { ids.wrappedValue.contains(id) },
            set: { isMember in
                if isMember {
                    ids.wrappedValue.insert(id)
                } else {
                    ids.wrappedValue.remove(id)
                }
            }
        )
    }
}

private struct ChatMessageItemView: View {
    let item: ChatMessageItem
    let isStreaming: Bool
    let isExpanded: Binding<Bool>
    var onNewChat: () -> Void

    var body: some View {
        switch item {
        case let .text(_, text):
            ChatMarkdownView(text: text, isStreaming: isStreaming)
        case let .steps(group):
            ChatStepGroupView(group: group, isExpanded: isExpanded)
        case let .action(_, part):
            ChatActionCard(part: part)
        case let .image(_, url):
            FoodImageView(imageUrl: url)
                .frame(width: 120, height: 120)
                .clipShape(RoundedRectangle(cornerRadius: Ledger.Radius.large, style: .continuous))
        case let .notice(notice):
            ChatNoticeRow(notice: notice, onNewChat: onNewChat)
        }
    }
}

/// A quiet copy icon under a finished answer, with a full touch target that
/// does not push the transcript apart. A tap copies the answer as it reads
/// (`ChatCopyText`), turns the icon into a check for a moment and says so.
struct ChatCopyButton: View {
    let message: ChatMessage

    @State private var copiedAt: Date?

    var body: some View {
        Button(action: copy) {
            Image(systemName: copiedAt == nil ? "doc.on.doc" : "checkmark")
                .font(.ledger(.subheadline))
                .foregroundStyle(Ledger.secondary)
                .frame(width: Ledger.Metric.touchTarget, height: Ledger.Metric.touchTarget, alignment: .leading)
        }
        .buttonStyle(.ledgerPress)
        .padding(.vertical, -10)
        .accessibilityLabel(copiedAt == nil ? L10n.chatCopyMessage : L10n.chatCopied)
        .task(id: copiedAt) {
            guard copiedAt != nil else { return }
            do {
                try await Task.sleep(for: .milliseconds(1500))
                copiedAt = nil
            } catch {
                ErrorReporter.capture(error, context: ["operation": "chatCopyConfirmation"])
            }
        }
    }

    private func copy() {
        UIPasteboard.general.string = ChatCopyText.text(for: message)
        UIImpactFeedbackGenerator(style: .light).impactOccurred()
        AccessibilityNotification.Announcement(L10n.chatCopied).post()
        copiedAt = Date()
    }
}

/// A message not yet taken by the server: sending, or failed with a retry
/// that reuses the same message id.
struct ChatPendingMessageView: View {
    let message: ChatPendingMessage
    let onRetry: () -> Void
    let onDiscard: () -> Void
    let onEdit: () -> Void
    let onNewChat: () -> Void

    var body: some View {
        VStack(alignment: .trailing, spacing: 6) {
            if !message.images.isEmpty {
                ChatPhotoStrip(count: message.images.count) { index in
                    Image(uiImage: message.images[index])
                        .resizable()
                        .scaledToFill()
                        .frame(width: 88, height: 88)
                        .clipShape(RoundedRectangle(cornerRadius: Ledger.Radius.large, style: .continuous))
                        .accessibilityLabel(L10n.chatPhoto(index + 1))
                }
            }
            ChatUserBubble(text: message.text)
                .opacity(isSending ? 0.6 : 1)
            status
        }
        .frame(maxWidth: .infinity, alignment: .trailing)
        .padding(.leading, 48)
    }

    private var isSending: Bool {
        message.state == .sending
    }

    @ViewBuilder
    private var status: some View {
        switch message.state {
        case .sending:
            HStack(spacing: 6) {
                ProgressView()
                    .controlSize(.mini)
                Text(L10n.chatSending)
                    .ledgerType(.label)
                    .foregroundStyle(Ledger.secondary)
            }
            .accessibilityElement(children: .combine)
        case let .failed(notice):
            ChatPendingFailure(
                notice: notice, onRetry: onRetry, onDiscard: onDiscard, onEdit: onEdit, onNewChat: onNewChat
            )
        }
    }
}

private struct ChatPendingFailure: View {
    let notice: ChatNotice
    let onRetry: () -> Void
    let onDiscard: () -> Void
    let onEdit: () -> Void
    let onNewChat: () -> Void

    var body: some View {
        VStack(alignment: .trailing, spacing: 6) {
            Text(L10n.chatNotSent + ": " + notice.message)
                .ledgerType(.label)
                .foregroundStyle(Ledger.warning)
                .multilineTextAlignment(.trailing)
                .fixedSize(horizontal: false, vertical: true)
            HStack(spacing: 8) {
                if notice.returnsToComposer {
                    Button(L10n.edit, action: onEdit)
                } else {
                    Button(L10n.delete, role: .destructive, action: onDiscard)
                    if notice.offersNewChat {
                        Button(L10n.chatNewChat, action: onNewChat)
                    } else {
                        Button(L10n.retry, action: onRetry)
                    }
                }
            }
            .buttonStyle(.ledgerSecondary)
            .controlSize(.small)
            .lineLimit(1)
        }
    }
}

/// "Thinking…" while the run works on something the transcript does not show
/// yet: before the first part, and between a finished tool call and the next.
struct ChatThinkingRow: View {
    let text: String

    var body: some View {
        HStack(spacing: 8) {
            ProgressView()
                .controlSize(.small)
            Text(text)
                .ledgerType(.label)
                .foregroundStyle(Ledger.secondary)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }
}
