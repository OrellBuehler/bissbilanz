import SwiftData
import SwiftUI

/// Moves a signed-in account to another server: the account's data is
/// downloaded to this device first (the downgrade's download), the session on
/// the old server ends — and the account there is deleted only when asked to —
/// and the server sheet opens in the same sheet. Signing in on the new server
/// uploads the data through `LocalDataMigrator`. Cancelling at any point
/// leaves the app in Local mode with everything on the device.
struct SettingsMoveServerSheet: View {
    @Environment(BissbilanzAPI.self) private var api
    @Environment(AuthManager.self) private var authManager
    @Environment(AppModeManager.self) private var appModeManager
    @Environment(SyncManager.self) private var syncManager
    @Environment(BulkUploadManager.self) private var bulkUploadManager
    @Environment(Outbox.self) private var outbox
    @Environment(PreferencesRepository.self) private var preferencesRepository
    @Environment(\.modelContext) private var modelContext
    @Environment(\.dismiss) private var dismiss

    @State private var deletesAccount = false
    @State private var phase: AccountDowngrader.Phase?
    @State private var errorMessage: String?
    @State private var hasMoved = false

    private var oldHost: String {
        ServerUrl.displayName(api.baseURL)
    }

    private var hasUnsyncedChanges: Bool {
        syncManager.pendingCount > 0 || syncManager.failedCount > 0 || bulkUploadManager.hasWork
            || !outbox.items.isEmpty
    }

    var body: some View {
        if hasMoved {
            ServerSheet()
        } else {
            ScrollView {
                VStack(alignment: .leading, spacing: 20) {
                    LedgerScreenHeader(eyebrow: L10n.account, title: L10n.moveServer) {
                        if phase == nil {
                            Button(L10n.cancel) { dismiss() }
                                .buttonStyle(.ledgerQuiet)
                        }
                    }
                    if let phase {
                        HStack(spacing: 12) {
                            ProgressView()
                            Text(phaseLabel(phase))
                                .ledgerType(.bodyDense)
                                .foregroundStyle(Ledger.secondary)
                        }
                        .accessibilityElement(children: .combine)
                    } else {
                        form
                    }
                }
                .padding(.horizontal, Ledger.Metric.screenPadding)
                .padding(.top, 20)
                .padding(.bottom, 24)
            }
            .ledgerScreenBackground()
            .interactiveDismissDisabled(phase != nil)
            .presentationDetents([.medium, .large])
            .presentationBackground(Ledger.ground)
        }
    }

    @ViewBuilder
    private var form: some View {
        Text(L10n.moveServerMessage)
            .ledgerType(.body)
            .foregroundStyle(Ledger.secondary)
            .fixedSize(horizontal: false, vertical: true)
        LedgerToggleRow(
            L10n.moveServerDeleteAccount(oldHost),
            supportingText: L10n.moveServerDeleteHint,
            isOn: $deletesAccount
        )
        if hasUnsyncedChanges {
            LedgerFormNote(L10n.moveServerPending, tint: Ledger.warning)
        }
        if let errorMessage {
            LedgerFormNote(errorMessage, tint: Ledger.destructive)
        }
        Button(L10n.moveServerConfirm) {
            move()
        }
        .buttonStyle(.ledgerPrimaryWide)
        .controlSize(.large)
        .disabled(hasUnsyncedChanges)
    }

    private func phaseLabel(_ phase: AccountDowngrader.Phase) -> String {
        switch phase {
        case .syncing: L10n.downgradeProgressSync
        case .downloading: L10n.downgradeProgressDownload
        case .deleting: L10n.downgradeProgressDelete
        }
    }

    private func move() {
        guard phase == nil, !hasUnsyncedChanges else { return }
        errorMessage = nil
        phase = .syncing
        Task {
            do {
                let downgrader = AccountDowngrader(
                    api: api,
                    context: modelContext,
                    syncManager: syncManager,
                    authManager: authManager,
                    appModeManager: appModeManager
                )
                try await downgrader.moveToLocal(deletingAccount: deletesAccount) { step in
                    phase = step
                }
                bulkUploadManager.reset()
                preferencesRepository.clearClaudeCapability()
                hasMoved = true
            } catch let error as AccountDowngrader.DowngradeError {
                ErrorReporter.captureWarning(
                    "Move to another server blocked by pending changes",
                    context: ["reason": ErrorReporter.reason(for: error)]
                )
                errorMessage = L10n.moveServerPending
            } catch {
                ErrorReporter.captureWarning(
                    "Move to another server failed",
                    context: ["reason": ErrorReporter.reason(for: error)]
                )
                errorMessage = L10n.moveServerFailed
            }
            phase = nil
        }
    }
}
