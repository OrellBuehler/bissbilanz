import SwiftUI

/// What the assistant may do in the chat without asking: one switch for
/// everything, and one per kind while that is off.
struct ChatApprovalsSheet: View {
    @Environment(\.dismiss) private var dismiss
    @Binding var preferences: Preferences

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                LedgerScreenHeader(eyebrow: L10n.chatListTitle, title: L10n.chatApprovals) {
                    Button(L10n.close) { dismiss() }
                        .buttonStyle(.ledgerQuiet)
                }
                VStack(alignment: .leading, spacing: 8) {
                    LedgerFormNote(L10n.chatApprovalsIntro)
                    ChatApprovalRow(approval: .all, preferences: $preferences, divider: false)
                }
                LedgerFormSection(L10n.chatApprovalsByKind, endsOnRow: true) {
                    ForEach(ChatApproval.kinds, id: \.self) { approval in
                        ChatApprovalRow(approval: approval, preferences: $preferences)
                    }
                }
            }
            .padding(.horizontal, Ledger.Metric.screenPadding)
            .padding(.top, 20)
            .padding(.bottom, 24)
        }
        .ledgerScreenBackground()
    }
}

private struct ChatApprovalRow: View {
    @Environment(PreferencesRepository.self) private var preferencesRepository
    let approval: ChatApproval
    @Binding var preferences: Preferences
    var divider: Bool?

    private var isCovered: Bool {
        approval != .all && ChatApproval.all.isOn(in: preferences)
    }

    var body: some View {
        LedgerToggleRow(
            L10n.chatApprovalLabel(approval),
            supportingText: L10n.chatApprovalHint(approval),
            isOn: Binding(
                get: { isCovered || approval.isOn(in: preferences) },
                set: { newValue in
                    Task { await save(newValue) }
                }
            ),
            divider: divider
        )
        .disabled(isCovered)
    }

    private func save(_ isOn: Bool) async {
        do {
            preferences = try await preferencesRepository.update(approval.update(on: isOn))
        } catch {
            ErrorReporter.capture(error, context: ["operation": "ChatApprovalRow.save"])
            preferences = preferencesRepository.preferences() ?? .defaults
        }
    }
}

/// The settings row that opens the approvals; gone where the account has no
/// chat or the server no switches.
struct SettingsChatApprovalsRow: View {
    @Environment(PreferencesRepository.self) private var preferencesRepository
    @Binding var preferences: Preferences

    @State private var isPresented = false

    var body: some View {
        if ChatApproval.isConfigurable(preferences, capability: preferencesRepository.claudeCapability?.chat) {
            Button {
                isPresented = true
            } label: {
                LedgerRowFrame {
                    HStack(spacing: 12) {
                        LedgerRowLabel(
                            label: L10n.chatApprovalsSetting,
                            supportingText: L10n.chatApprovalsStatus(preferences)
                        )
                        LedgerRowMark()
                    }
                }
            }
            .buttonStyle(.ledgerPress)
            .sheet(isPresented: $isPresented) {
                ChatApprovalsSheet(preferences: $preferences)
                    .ledgerSheet()
            }
        }
    }
}
