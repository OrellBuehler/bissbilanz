import SwiftUI

struct ErrorView: View {
    let error: Error
    var retryAction: (() -> Void)?

    var body: some View {
        VStack(spacing: 16) {
            Image(systemName: "exclamationmark.triangle")
                .font(.ledger(.largeTitle))
                .foregroundStyle(.secondary)

            Text(L10n.somethingWentWrong)
                .font(.ledger(.headline))

            Text(error.localizedDescription)
                .font(.ledger(.subheadline))
                .foregroundStyle(.secondary)
                .multilineTextAlignment(.center)

            if let retryAction {
                Button(L10n.retry, action: retryAction)
                    .buttonStyle(.ledgerSecondary)
            }
        }
        .padding()
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}
