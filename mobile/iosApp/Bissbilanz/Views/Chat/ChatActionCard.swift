import SwiftUI

/// A call that waits for the user, as a ledger group: what it does as the
/// header (with the expiry, or the outcome once decided), the server's preview
/// (one summary line and every field the call sets) as rows, Reject and
/// Approve while it is open. An open card past `expiresAt` shows as expired; the
/// server ends the run on its own.
struct ChatActionCard: View {
    let part: ChatMessagePart

    @Environment(ChatStore.self) private var store
    @State private var now = Date()

    private var actionId: String? {
        part.actionId
    }

    private var expiresAt: Date? {
        part.expiresAt.flatMap(DateFormatting.isoDateTime(from:))
    }

    private var isServerPending: Bool {
        part.status == ChatActionStatus.pending
    }

    private var hasExpired: Bool {
        guard let expiresAt else { return false }
        return expiresAt <= now
    }

    private var isOpen: Bool {
        isServerPending && !hasExpired
    }

    private var isDeciding: Bool {
        actionId.map { store.actionsInFlight.contains($0) } ?? false
    }

    private var notice: ChatNotice? {
        actionId.flatMap { store.actionNotices[$0] }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            LedgerSectionHeader(part.label ?? L10n.chatActionNeedsConfirmation) {
                if isOpen, let expiresAt {
                    LedgerSectionStatus(
                        text: L10n.chatActionExpires(DateFormatting.timeString(from: expiresAt)),
                        tint: Ledger.warning
                    )
                } else if !isOpen {
                    ChatActionOutcome(status: isServerPending ? ChatActionStatus.expired : part.status)
                }
            }
            ChatActionPreviewText(preview: part.preview)
            if isOpen {
                buttons
                    .padding(.top, 14)
            }
            if let notice {
                Text(notice.message)
                    .ledgerType(.label)
                    .foregroundStyle(Ledger.warning)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.top, 10)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.top, 6)
        .accessibilityElement(children: .contain)
        .task(id: part.expiresAt) {
            guard isServerPending, let expiresAt else { return }
            let wait = expiresAt.timeIntervalSinceNow
            if wait > 0 {
                // Only throws on cancellation (the card went away), checked below.
                try? await Task.sleep(for: .seconds(wait))
                if Task.isCancelled { return }
            }
            now = Date()
        }
    }

    private var buttons: some View {
        HStack(spacing: 10) {
            Button {
                decide(approve: false)
            } label: {
                Text(L10n.chatReject)
                    .lineLimit(1)
            }
            .buttonStyle(.ledgerSecondaryWide)

            Button {
                decide(approve: true)
            } label: {
                ZStack {
                    Text(L10n.chatApprove)
                        .lineLimit(1)
                        .opacity(isDeciding ? 0 : 1)
                    if isDeciding {
                        ProgressView()
                            .controlSize(.small)
                    }
                }
            }
            .buttonStyle(.ledgerPrimaryWide)
        }
        .disabled(isDeciding || actionId == nil)
    }

    private func decide(approve: Bool) {
        guard let actionId else { return }
        Task { await store.decide(actionId: actionId, approve: approve) }
    }
}

/// The summary and every detail line, none shortened. A preview can hold up
/// to 200 lines, some of them long, so a long one scrolls inside the card and
/// Approve and Reject stay close.
private struct ChatActionPreviewText: View {
    let preview: ChatActionPreview?

    private var details: [String] {
        preview?.details ?? []
    }

    private var isLong: Bool {
        details.count > 12 || details.reduce(0) { $0 + $1.count } > 1200
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if let summary = preview?.summary, !summary.isEmpty {
                Text(summary)
                    .ledgerType(.bodyStrong)
                    .foregroundStyle(Ledger.ink)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.vertical, 12)
                    .ledgerDivider()
            }
            if isLong {
                ScrollView {
                    detailLines
                }
                .frame(height: 280)
                .scrollIndicators(.visible)
            } else {
                detailLines
            }
        }
    }

    private var detailLines: some View {
        LazyVStack(alignment: .leading, spacing: 0) {
            ForEach(Array(details.enumerated()), id: \.offset) { _, line in
                Text(ChatNumberStyle.styled(line, type: .bodyDense))
                    .foregroundStyle(Ledger.ink)
                    .fixedSize(horizontal: false, vertical: true)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.vertical, 9)
                    .ledgerDivider()
            }
        }
    }
}

private struct ChatActionOutcome: View {
    let status: String?

    private var label: String {
        switch status ?? "" {
        case ChatActionStatus.approved: L10n.chatActionApproved
        case ChatActionStatus.rejected: L10n.chatActionRejected
        case ChatActionStatus.expired: L10n.chatActionExpired
        case ChatActionStatus.cancelled: L10n.chatActionCancelled
        default: L10n.chatActionResolved
        }
    }

    var body: some View {
        LedgerSectionStatus(
            text: label,
            tint: status == ChatActionStatus.approved ? Ledger.positive : Ledger.secondary
        )
    }
}
