import SwiftUI

/// Root-level replacement for the whole app when the on-device database cannot be
/// opened in Local (anonymous) mode. The device holds the only copy of that data,
/// so the app must not carry on against an empty stand-in store: it says what
/// happened and leaves the original files untouched. Same full-screen state as
/// `UpdateRequiredView`.
struct StoreUnavailableView: View {
    let hasBackup: Bool

    private static let supportURL = URL(string: "https://bissbilanz.orellbuehler.ch/support")

    var body: some View {
        LedgerFullScreenState(
            title: L10n.storeUnavailableTitle,
            message: L10n.storeUnavailableMessage
        ) {
            LedgerAppMark()
        } extra: {
            if hasBackup {
                SettingCaption(L10n.storeUnavailableBackupNote)
            }
        } actions: {
            if let url = Self.supportURL {
                Link(destination: url) {
                    Text(L10n.storeUnavailableSupport)
                }
                .buttonStyle(.ledgerPrimaryWide)
                .controlSize(.large)
            }
        }
    }
}
