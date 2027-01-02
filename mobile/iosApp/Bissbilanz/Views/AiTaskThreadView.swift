import SwiftUI

/// The conversation under the summary of a task Claude processed on the
/// server and, while one is possible, the box to reply to it. Only a task that
/// carries a `claudeThread` gets one; every other task looks as it always did.
/// A typographic transcript: the user's requests as raised blocks, the
/// answers as plain text on the ground.
struct AiTaskThreadView: View {
    @Environment(AiTaskStore.self) private var store

    let task: AiTask
    let thread: AiTaskClaudeThread

    /// The field's own text, so an over-long paste can be cut back reliably.
    /// Every edit is written to the store, whose copy is what survives the row.
    @State private var text = ""
    /// Closed until the user asks to reply, so a list of finished meals is not
    /// a column of empty text fields.
    @State private var isComposing = false
    @State private var focusOnAppear = false
    /// Re-read when a `Retry-After` wait ends, so Send turns back on.
    @State private var now = Date()
    @FocusState private var isFocused: Bool

    private var composerState: AiTaskReplyComposer {
        store.replyComposer(for: task.id)
    }

    private var isSending: Bool {
        store.sendingReplies.contains(task.id)
    }

    private var canSend: Bool {
        !isSending && !AiTaskReplyDraft.trimmed(text).isEmpty && !composerState.isBlocked(at: now)
    }

    private var hint: String {
        let remaining = thread.repliesRemaining
        guard (1 ... 2).contains(remaining) else { return L10n.aiTasksReplyHint }
        return "\(L10n.aiTasksReplyHint) \(L10n.aiTasksRepliesRemaining(remaining))"
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            ForEach(thread.messages) { message in
                AiTaskThreadMessageRow(message: message)
            }
            footer
        }
        .onAppear { text = composerState.text }
        // The store changes the text on its own only when the reply it held
        // went out or came back to be edited; ordinary edits never come back,
        // so they cannot fight typing or marked-text input.
        .onChange(of: store.replySettleCount(for: task.id)) { _, _ in
            text = composerState.text
        }
        .task(id: composerState.blockedUntil) {
            guard let until = composerState.blockedUntil else { return }
            let wait = until.timeIntervalSinceNow
            if wait > 0 {
                // The sleep only throws on cancellation (the row went away or
                // the wait changed), which the check below acts on.
                try? await Task.sleep(for: .seconds(wait))
                if Task.isCancelled { return }
            }
            now = Date()
        }
    }

    /// A correction in flight wins over the reply box: the server takes no
    /// reply until it ends, and the user should see that it is happening.
    @ViewBuilder
    private var footer: some View {
        let correction = thread.correction
        if let waiting = store.waitingReply(for: task.id) {
            waitingReply(waiting)
        } else if correction.isInFlight {
            working(correction)
        } else if thread.canReply {
            if isComposing || !composerState.text.isEmpty || composerState.failure != nil {
                composer
            } else {
                Button {
                    focusOnAppear = true
                    isComposing = true
                } label: {
                    Label(L10n.aiTasksReplyLabel, systemImage: "arrowshape.turn.up.left")
                }
                .buttonStyle(.ledgerSecondary)
                .controlSize(.small)
            }
        } else if let reason = thread.shownBlockedReason {
            Label(L10n.aiTasksReplyBlocked(reason), systemImage: "info.circle")
                .ledgerType(.label)
                .foregroundStyle(Ledger.secondary)
        }
    }

    /// The reply as it will stand in the thread, and why it does not yet.
    private func waitingReply(_ reply: AiTaskWaitingReply) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            AiTaskUserBlock(text: reply.text)
            switch reply.phase {
            case .sending:
                HStack(spacing: 8) {
                    ProgressView()
                        .controlSize(.small)
                    Text(L10n.chatSending)
                        .ledgerType(.label)
                        .foregroundStyle(Ledger.secondary)
                }
                .accessibilityElement(children: .combine)
            case .waiting:
                OfflineWaitingText()
                LedgerFormNote(L10n.offlineWaitingHint)
            case .refused:
                LedgerFormNote(L10n.aiTasksReplyFailure(reply.failure ?? .invalid), tint: Ledger.destructive)
            }
            if reply.phase != .sending {
                HStack(spacing: 8) {
                    Button(L10n.edit) {
                        isComposing = true
                        store.editWaitingReply(for: task.id)
                    }
                    Button(L10n.chatRemoveQueued, role: .destructive) {
                        store.discardWaitingReply(for: task.id)
                    }
                }
                .buttonStyle(.ledgerSecondary)
                .controlSize(.small)
                .lineLimit(1)
            }
        }
    }

    private func working(_ correction: AiTaskCorrectionState) -> some View {
        HStack(spacing: 8) {
            ProgressView()
                .controlSize(.small)
            Text(correction == .retrying ? L10n.aiTasksClaudeState(.retrying) : L10n.aiTasksReplyWorking)
                .ledgerType(.label)
                .foregroundStyle(Ledger.secondary)
        }
        .accessibilityElement(children: .combine)
    }

    private var composer: some View {
        VStack(alignment: .leading, spacing: 8) {
            LedgerFieldChrome {
                TextField(L10n.aiTasksReplyPlaceholder, text: $text, axis: .vertical)
                    .ledgerType(.bodyDense)
                    .lineLimit(2 ... 6)
                    .focused($isFocused)
                    .disabled(isSending)
                    .padding(.vertical, 10)
                    .accessibilityLabel(L10n.aiTasksReplyLabel)
                    .onAppear {
                        guard focusOnAppear else { return }
                        focusOnAppear = false
                        isFocused = true
                    }
                    .onChange(of: text) { _, newValue in
                        let clamped = AiTaskReplyDraft.clamped(newValue)
                        guard clamped == newValue else {
                            text = clamped
                            return
                        }
                        store.setReplyText(newValue, for: task.id)
                    }
                    .onChange(of: isFocused) { _, focused in
                        // Left empty, the box folds back into the Reply button.
                        if !focused, AiTaskReplyDraft.trimmed(text).isEmpty, !isSending {
                            isComposing = false
                        }
                    }
            }
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(hint)
                    .ledgerType(.label)
                    .foregroundStyle(Ledger.secondary)
                    .fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: 0)
                if !text.isEmpty {
                    Text(verbatim: "\(AiTaskReplyDraft.length(text))/\(AiTaskReplyDraft.maxLength)")
                        .ledgerType(.meta)
                        .foregroundStyle(Ledger.secondary)
                }
            }
            if let failure = composerState.failure {
                Text(L10n.aiTasksReplyFailure(failure))
                    .ledgerType(.label)
                    .foregroundStyle(Ledger.destructive)
            }
            Button {
                Task { await send() }
            } label: {
                HStack(spacing: 6) {
                    if isSending {
                        ProgressView()
                            .controlSize(.small)
                            .tint(Ledger.onInk)
                    } else {
                        Image(systemName: "paperplane.fill")
                            .accessibilityHidden(true)
                    }
                    Text(L10n.aiTasksReplySend)
                }
            }
            .buttonStyle(.ledgerPrimaryWide)
            .disabled(!canSend)
        }
    }

    /// The store keeps the typed text and the reason when the send fails, so
    /// the user can fix or resend it, and clears both once the reply is in.
    private func send() async {
        switch await store.sendReply(taskId: task.id, text: text) {
        case .sent, .waiting:
            isFocused = false
            isComposing = false
        case .failed:
            now = Date()
        case .skipped:
            break
        }
    }
}

private struct AiTaskUserBlock: View {
    let text: String

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(L10n.aiTasksReplyYou)
                .ledgerType(.eyebrow)
                .foregroundStyle(Ledger.secondary)
            Text(text)
                .ledgerType(.bodyDense)
                .foregroundStyle(Ledger.ink)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 14)
        .padding(.vertical, 12)
        .background(Ledger.raised, in: RoundedRectangle(cornerRadius: Ledger.Radius.large, style: .continuous))
        .accessibilityElement(children: .combine)
    }
}

/// One message: the user's own as a raised block, Claude's as plain text on
/// the ground under a line that says who answered and what it did to the meal.
private struct AiTaskThreadMessageRow: View {
    let message: AiTaskThreadMessage

    var body: some View {
        if message.isFromUser {
            AiTaskUserBlock(text: message.text)
        } else {
            answer
        }
    }

    private var answer: some View {
        VStack(alignment: .leading, spacing: 6) {
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 10) { badges }
                VStack(alignment: .leading, spacing: 4) { badges }
            }
            Text(message.text)
                .ledgerType(.bodyDense)
                .foregroundStyle(Ledger.ink)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder
    private var badges: some View {
        Text(L10n.aiTasksReplyClaude)
            .ledgerType(.eyebrow)
            .foregroundStyle(Ledger.ink)
        switch message.replyOutcome {
        case .changed:
            LedgerStatusText(text: L10n.aiTasksReplyChanged, systemImage: "checkmark", tint: Ledger.positive)
        case .failed:
            LedgerStatusText(text: L10n.aiTasksReplyFailed, systemImage: "exclamationmark.triangle", tint: Ledger.warning)
        case .answered:
            EmptyView()
        }
        if message.unread {
            UnreadChip()
        }
    }
}

/// The "New" mark on an unread dismissal, a task with an unread answer, and
/// the answer itself: accent text, no fill.
struct UnreadChip: View {
    var body: some View {
        LedgerStatusText(text: L10n.aiTasksUnread, tint: Ledger.accent)
    }
}
