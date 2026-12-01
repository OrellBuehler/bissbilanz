import SwiftUI

/// Something on its way: the quiet spinner and a secondary line, centred.
struct LoadingView: View {
    var message: String = L10n.loading

    var body: some View {
        VStack(spacing: 12) {
            ProgressView()
            Text(message)
                .ledgerType(.label)
                .foregroundStyle(Ledger.secondary)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .accessibilityElement(children: .combine)
    }
}
