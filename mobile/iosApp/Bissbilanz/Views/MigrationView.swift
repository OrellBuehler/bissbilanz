import SwiftUI

/// Shown when a user signs in while in Local mode: uploads the local data to
/// the account (or lets the user discard it when the account already has
/// data). Routing leaves this screen automatically once the app mode flips to
/// Synced. Mirrors the Android `MigrationScreen`.
struct MigrationView: View {
    @Environment(LocalDataMigrator.self) private var migrator
    @Environment(AppModeManager.self) private var appModeManager
    @Environment(AuthManager.self) private var authManager
    @Environment(BissbilanzAPI.self) private var api

    @State private var phase: Phase = .deciding
    @State private var showDiscardConfirmation = false

    private enum Phase: Equatable {
        case deciding
        case choice(localItemCount: Int)
        case migrating
        case preflightFailed(String)
    }

    var body: some View {
        content
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .ledgerScreenBackground()
            .task { await decide() }
            .confirmationDialog(L10n.migrationDiscardTitle, isPresented: $showDiscardConfirmation) {
                Button(L10n.discard, role: .destructive) {
                    migrator.discardLocalData()
                }
                Button(L10n.cancel, role: .cancel) {}
            } message: {
                Text(L10n.migrationDiscardMessage)
            }
    }

    @ViewBuilder
    private var content: some View {
        switch phase {
        case .deciding:
            ProgressView()

        case let .choice(localItemCount):
            choiceState(localItemCount: localItemCount)

        case let .preflightFailed(message):
            failureState(message: message)

        case .migrating:
            switch migrator.state {
            case let .running(done, total, step):
                MigrationProgressState(done: done, total: total, step: step)
            case let .failed(message):
                failureState(message: message)
            case .idle, .completed:
                // Idle: migrate() is about to start. Completed: the mode flips
                // to Synced and the root routing leaves this screen.
                ProgressView()
            }
        }
    }

    // MARK: - States

    private func choiceState(localItemCount: Int) -> some View {
        let movedBack = MovedFromServer.matches(baseURL: api.baseURL)
        return LedgerFullScreenState(
            title: L10n.migrationAccountHasData,
            message: movedBack ? L10n.migrationChoiceMovedBack : L10n.migrationChoiceDescription
        ) {
            LedgerAppMark()
        } actions: {
            if movedBack {
                // Uploading would send this server its own copy a second time, so
                // its data is the one to take. Discarding is still confirmed.
                Button(L10n.migrationUseServerData) {
                    showDiscardConfirmation = true
                }
                .buttonStyle(.ledgerPrimaryWide)
                .controlSize(.large)

                Button(L10n.migrationUploadItems(localItemCount)) {
                    Task { await startUpload() }
                }
                .buttonStyle(.ledgerSecondaryWide)
                .controlSize(.large)
            } else {
                Button(L10n.migrationUploadItems(localItemCount)) {
                    Task { await startUpload() }
                }
                .buttonStyle(.ledgerPrimaryWide)
                .controlSize(.large)

                Button(L10n.migrationStartFresh) {
                    showDiscardConfirmation = true
                }
                .buttonStyle(.ledgerSecondaryWide)
                .controlSize(.large)
            }
        }
    }

    private func failureState(message: String) -> some View {
        LedgerFullScreenState(
            title: L10n.migrationFailedTitle,
            message: L10n.migrationFailureSafe
        ) {
            LedgerAppMark()
        } extra: {
            LedgerFormNote(message, tint: Ledger.destructive)
        } actions: {
            Button(L10n.retry) {
                Task { await retry() }
            }
            .buttonStyle(.ledgerPrimaryWide)
            .controlSize(.large)

            Button(L10n.continueWithoutAccount) {
                // Abandons the sign-in: the mode stays Local, the local
                // data is kept and routing returns to the anonymous app.
                // The normalization marker must not survive the abandoned
                // run — a later sign-in (possibly a different account)
                // needs a fresh normalization pass.
                migrator.abandonMigration()
                authManager.logout()
            }
            .buttonStyle(.ledgerSecondaryWide)
            .controlSize(.large)
        }
    }

    // MARK: - Flow

    /// Nothing local → flip straight to Synced; account already has data →
    /// ask the user; otherwise start uploading immediately (Android parity).
    private func decide() async {
        phase = .deciding
        let localItemCount = migrator.plan().total
        if localItemCount == 0 {
            MovedFromServer.forget()
            appModeManager.setMode(.synced)
            return
        }
        do {
            if try await migrator.serverHasData() {
                phase = .choice(localItemCount: localItemCount)
            } else {
                await startUpload()
            }
        } catch {
            phase = .preflightFailed(error.localizedDescription)
        }
    }

    private func startUpload() async {
        phase = .migrating
        await migrator.migrate()
    }

    private func retry() async {
        if phase == .migrating {
            await startUpload()
        } else {
            await decide()
        }
    }
}

/// The upload under way: the mark, the title, an ink progress bar and what is
/// being uploaded, with the count in mono.
private struct MigrationProgressState: View {
    let done: Int
    let total: Int
    let step: MigrationStep

    var body: some View {
        LedgerFullScreenState(title: L10n.migrationUploading) {
            LedgerAppMark()
        } extra: {
            VStack(alignment: .leading, spacing: 10) {
                LedgerBar(value: total > 0 ? Double(done) / Double(total) : 0, tint: Ledger.ink, height: 6)
                HStack(alignment: .firstTextBaseline) {
                    Text(L10n.migrationStepLabel(step))
                        .ledgerType(.label)
                        .foregroundStyle(Ledger.secondary)
                    Spacer(minLength: 12)
                    Text(verbatim: "\(done)/\(total)")
                        .ledgerType(.meta)
                        .foregroundStyle(Ledger.secondary)
                }
            }
            .padding(.top, 8)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(L10n.migrationStepLabel(step))
            .accessibilityValue("\(done)/\(total)")
        } actions: {
            EmptyView()
        }
    }
}
