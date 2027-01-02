import SwiftData
import SwiftUI

/// Account actions — signed-in only; sign-in itself sits in the status section
/// at the top.
struct SettingsAccountActionsSection: View {
    @Environment(BissbilanzAPI.self) private var api
    @Environment(AuthManager.self) private var authManager
    @Environment(AppModeManager.self) private var appModeManager
    @Environment(SyncManager.self) private var syncManager
    @Environment(BulkUploadManager.self) private var bulkUploadManager
    @Environment(\.modelContext) private var modelContext
    @Environment(LocalDataMigrator.self) private var migrator
    @Environment(FoodImageLoader.self) private var foodImageLoader
    @Environment(FoodEnrichmentController.self) private var foodEnrichment
    @Environment(FoodLabelSweepController.self) private var foodLabelSweep
    @Environment(AiTaskStore.self) private var aiTaskStore
    @Environment(Outbox.self) private var outbox
    @Environment(PreferencesRepository.self) private var preferencesRepository
    @Environment(WorkoutStore.self) private var workoutStore
    @Binding var errorMessage: String?
    @Binding var showMoveServer: Bool

    @State private var showLogoutConfirmation = false
    @State private var isSigningOut = false
    @State private var showUnsentWorkout = false
    @State private var showDeleteAccountConfirmation = false
    @State private var isDeletingAccount = false
    @State private var isExportingData = false
    @State private var exportedArchive: ExportedArchive?
    @State private var showDowngradeSheet = false
    @State private var downgradePhase: AccountDowngrader.Phase?
    @State private var downgradeFinished = false
    @State private var downgradeError: String?

    var body: some View {
        if !appModeManager.isLocal {
            LedgerFormSection(L10n.account, endsOnRow: true) {
                LedgerValueRow(label: L10n.serverLabel, value: ServerUrl.displayName(api.baseURL), isNumeric: false)
                exportButton
                SettingActionRow(L10n.moveServer, systemImage: "chevron.right") {
                    showMoveServer = true
                }
                signOutButton
                deleteAccountButton
            }
        }
    }

    private var exportButton: some View {
        SettingActionRow(L10n.exportData, systemImage: "square.and.arrow.up", isBusy: isExportingData) {
            exportData()
        }
    }

    /// What signing out costs: the local data, and everything that never reached
    /// the server.
    private var signOutMessage: String {
        var message = L10n.signOutConfirmation
        if bulkUploadManager.hasWork {
            let unsynced = bulkUploadManager.pendingCount + bulkUploadManager.failedCount
            message += "\n\n" + L10n.signOutBulkWarning(unsynced)
        }
        let unsent = syncManager.pendingCount + syncManager.failedCount + outbox.items.count
        if unsent > 0 {
            message += "\n\n" + L10n.signOutUnsentWarning(unsent)
        }
        return message
    }

    private var signOutButton: some View {
        SettingActionRow(L10n.signOut, role: .destructive, isBusy: isSigningOut) {
            showLogoutConfirmation = true
        }
        .disabled(isSigningOut)
        // Anchor the confirmation to the sign-out row itself — attached to
        // the enclosing screen it presents as a popover pointing at an
        // unrelated row.
        .confirmationDialog(
            L10n.signOut + "?",
            isPresented: $showLogoutConfirmation,
            titleVisibility: .visible
        ) {
            Button(L10n.signOut, role: .destructive) {
                signOut()
            }
            Button(L10n.cancel, role: .cancel) {}
        } message: {
            Text(signOutMessage)
        }
        .alert(L10n.trainingSignOutTitle, isPresented: $showUnsentWorkout) {
            Button(L10n.trainingSignOutAnyway, role: .destructive) {
                tearDownAccount()
            }
            Button(L10n.cancel, role: .cancel) {}
        } message: {
            Text(L10n.trainingSignOutMessage)
        }
    }

    /// A workout that runs goes to the server first: signing out wipes this device.
    private func signOut() {
        guard workoutStore.workout != nil else {
            tearDownAccount()
            return
        }
        isSigningOut = true
        Task {
            let isSent = await workoutStore.handOver()
            isSigningOut = false
            if isSent { tearDownAccount() } else { showUnsentWorkout = true }
        }
    }

    private var deleteAccountButton: some View {
        SettingActionRow(L10n.deleteAccount, role: .destructive) {
            showDeleteAccountConfirmation = true
        }
        .disabled(isDeletingAccount)
        .confirmationDialog(
            L10n.deleteAccountTitle,
            isPresented: $showDeleteAccountConfirmation,
            titleVisibility: .visible
        ) {
            Button(L10n.downgradeOption) {
                showDowngradeSheet = true
            }
            Button(L10n.exportDataFirst) {
                exportData()
            }
            Button(L10n.deleteAccountConfirm, role: .destructive) {
                deleteAccount()
            }
            Button(L10n.cancel, role: .cancel) {}
        } message: {
            Text(L10n.deleteAccountConfirmation)
        }
        .sheet(item: $exportedArchive) { archive in
            ShareSheet(url: archive.url)
                .ledgerSheet()
        }
        .sheet(isPresented: $showDowngradeSheet) {
            SettingsDowngradeSheet(
                isFinished: downgradeFinished,
                phase: downgradePhase,
                error: downgradeError,
                onConfirm: { downgradeToLocal() },
                onClose: { showDowngradeSheet = false }
            )
            .ledgerSheet()
        }
    }

    /// The local store and pending queue belong to the signed-out account —
    /// wipe them so nothing leaks into the next session (Local mode or
    /// another account), then flip the auth state.
    private func tearDownAccount() {
        bulkUploadManager.reset()
        foodEnrichment.reset()
        foodLabelSweep.reset()
        outbox.clear()
        aiTaskStore.resetAccountState()
        migrator.wipeLocalData()
        preferencesRepository.clearClaudeCapability()
        // wipeLocalData clears the files; this also drops the decoded images
        // the loader still holds in memory, which outlive them.
        foodImageLoader.clear()
        authManager.logout()
        // Reset the mode so the next start shows the login screen with the
        // mode choice again.
        appModeManager.clear()
    }

    private func downgradeToLocal() {
        guard downgradePhase == nil else { return }
        downgradeError = nil
        downgradePhase = .syncing
        Task {
            do {
                let downgrader = AccountDowngrader(
                    api: api,
                    context: modelContext,
                    syncManager: syncManager,
                    authManager: authManager,
                    appModeManager: appModeManager
                )
                try await downgrader.downgrade { phase in
                    downgradePhase = phase
                }
                downgradeFinished = true
            } catch let error as AccountDowngrader.DowngradeError {
                ErrorReporter.captureWarning(
                    "Account downgrade blocked by pending changes",
                    context: ["reason": ErrorReporter.reason(for: error)]
                )
                downgradeError = L10n.downgradePendingChanges
            } catch {
                ErrorReporter.captureWarning(
                    "Account downgrade failed",
                    context: ["reason": ErrorReporter.reason(for: error)]
                )
                downgradeError = L10n.downgradeFailed
            }
            downgradePhase = nil
        }
    }

    private func exportData() {
        guard !isExportingData else { return }
        isExportingData = true
        Task {
            defer { isExportingData = false }
            do {
                let data = try await api.exportAccountData()
                let date = Date().ISO8601Format().prefix(10)
                let url = FileManager.default.temporaryDirectory
                    .appendingPathComponent("bissbilanz-export-\(date).zip")
                try data.write(to: url, options: .atomic)
                exportedArchive = ExportedArchive(url: url)
            } catch {
                ErrorReporter.captureWarning(
                    "Account data export failed",
                    context: ["reason": ErrorReporter.reason(for: error)]
                )
                errorMessage = L10n.exportDataFailed
            }
        }
    }

    private func deleteAccount() {
        isDeletingAccount = true
        Task {
            do {
                try await api.deleteAccount()
                tearDownAccount()
            } catch {
                ErrorReporter.captureWarning(
                    "Account deletion failed",
                    context: ["reason": ErrorReporter.reason(for: error)]
                )
                errorMessage = L10n.deleteAccountFailed
            }
            isDeletingAccount = false
        }
    }
}

private struct SettingsDowngradeSheet: View {
    let isFinished: Bool
    let phase: AccountDowngrader.Phase?
    let error: String?
    let onConfirm: () -> Void
    let onClose: () -> Void

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                LedgerScreenHeader(eyebrow: L10n.account, title: L10n.downgradeTitle) {
                    if phase == nil, !isFinished {
                        Button(L10n.cancel, action: onClose)
                            .buttonStyle(.ledgerQuiet)
                    }
                }
                SettingsDowngradeContent(
                    isFinished: isFinished,
                    phase: phase,
                    error: error,
                    onConfirm: onConfirm,
                    onClose: onClose
                )
            }
            .padding(.horizontal, Ledger.Metric.screenPadding)
            .padding(.top, 20)
            .padding(.bottom, 24)
        }
        .ledgerScreenBackground()
        .interactiveDismissDisabled(phase != nil)
        .presentationDetents([.medium])
        .presentationBackground(Ledger.ground)
    }
}

private struct SettingsDowngradeContent: View {
    let isFinished: Bool
    let phase: AccountDowngrader.Phase?
    let error: String?
    let onConfirm: () -> Void
    let onClose: () -> Void

    var body: some View {
        if isFinished {
            Text(L10n.downgradeDone)
                .ledgerType(.body)
                .foregroundStyle(Ledger.ink)
                .fixedSize(horizontal: false, vertical: true)
            Button(L10n.close, action: onClose)
                .buttonStyle(.ledgerPrimaryWide)
                .controlSize(.large)
        } else if let phase {
            HStack(spacing: 12) {
                ProgressView()
                Text(phaseLabel(phase))
                    .ledgerType(.bodyDense)
                    .foregroundStyle(Ledger.secondary)
            }
            .accessibilityElement(children: .combine)
        } else {
            Text(L10n.downgradeMessage)
                .ledgerType(.body)
                .foregroundStyle(Ledger.secondary)
                .fixedSize(horizontal: false, vertical: true)
            if let error {
                LedgerFormNote(error, tint: Ledger.destructive)
            }
            Button(L10n.downgradeConfirm, action: onConfirm)
                .buttonStyle(.ledgerPrimaryWide)
                .controlSize(.large)
        }
    }

    private func phaseLabel(_ phase: AccountDowngrader.Phase) -> String {
        switch phase {
        case .syncing: L10n.downgradeProgressSync
        case .downloading: L10n.downgradeProgressDownload
        case .deleting: L10n.downgradeProgressDelete
        }
    }
}
