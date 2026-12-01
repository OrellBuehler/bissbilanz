import SwiftUI

/// Root-level replacement for the entire app once `UpdateRequiredGate` trips —
/// shown ahead of the normal login/app/migration routing in `BissbilanzApp`,
/// since none of those screens are safe to keep using against a server that
/// has already refused this build. The same full-screen state as `LoginView`
/// and `MigrationView`, with one action.
struct UpdateRequiredView: View {
    let minVersion: String

    private static let appStoreURL = URL(string: "https://apps.apple.com/app/id6780591258")

    var body: some View {
        LedgerFullScreenState(
            title: L10n.updateRequiredTitle,
            message: L10n.updateRequiredMessage(minVersion: minVersion)
        ) {
            LedgerAppMark()
        } actions: {
            Button(L10n.updateRequiredButton) {
                openAppStore()
            }
            .buttonStyle(.ledgerPrimaryWide)
            .controlSize(.large)
        }
    }

    private func openAppStore() {
        guard let url = Self.appStoreURL else { return }
        UIApplication.shared.open(url)
    }
}
