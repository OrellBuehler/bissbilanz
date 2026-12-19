import SwiftUI

/// Asks which chat photos shared from another app go to: a new one first, then
/// the existing ones, most recently active first. A new chat can be picked
/// while the list loads; an account without any chat gets one without asking.
struct ChatSharePicker: View {
    /// The picked conversation, or nil for a new one.
    let onPick: (ChatRoute?) -> Void

    @Environment(ChatStore.self) private var store
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            LedgerScreenHeader(title: L10n.chatSharePickTitle) {
                Button(L10n.close) { dismiss() }
                    .buttonStyle(.ledgerQuiet)
            }
            .padding(.horizontal, Ledger.Metric.screenPadding)
            .padding(.top, 20)
            List {
                newChatRow
                ForEach(store.conversations) { item in
                    Button {
                        onPick(ChatRoute(id: item.id, isNew: false))
                    } label: {
                        ChatConversationRow(item: item)
                    }
                    .buttonStyle(.ledgerPress)
                    .ledgerListRow()
                }
                if store.conversations.isEmpty {
                    status
                }
            }
            .ledgerList()
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .ledgerScreenBackground()
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
        .task {
            await store.loadConversations()
            if store.hasNoConversations {
                onPick(nil)
            }
        }
    }

    private var newChatRow: some View {
        Button {
            onPick(nil)
        } label: {
            HStack(spacing: 12) {
                Image(systemName: ChatSymbols.newChat)
                    .font(.ledger(.body))
                    .accessibilityHidden(true)
                Text(L10n.chatNewChat)
                    .ledgerType(.body)
            }
            .foregroundStyle(Ledger.accent)
            .frame(maxWidth: .infinity, minHeight: Ledger.Metric.pickerRowHeight, alignment: .leading)
            .contentShape(Rectangle())
        }
        .buttonStyle(.ledgerPress)
        .ledgerListRow()
    }

    @ViewBuilder
    private var status: some View {
        Group {
            if store.hasLoadedList, store.listNotice != nil {
                Text(L10n.chatShareListFailed)
                    .ledgerType(.bodyDense)
                    .foregroundStyle(Ledger.secondary)
            } else {
                ProgressView()
            }
        }
        .frame(minHeight: Ledger.Metric.pickerRowHeight)
        .ledgerListRow()
    }
}
