import SwiftUI

/// A screen that could not load: what went wrong in the Ledger empty-state
/// type, top-left on the ground like every other empty state, and Retry.
struct ErrorView: View {
    let error: Error
    var retryAction: (() -> Void)?

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(L10n.somethingWentWrong)
                .ledgerType(.bodyStrong)
                .foregroundStyle(Ledger.ink)
                .accessibilityAddTraits(.isHeader)

            Text(error.localizedDescription)
                .ledgerType(.bodyDense)
                .foregroundStyle(Ledger.secondary)
                .fixedSize(horizontal: false, vertical: true)

            if let retryAction {
                Button(L10n.retry, action: retryAction)
                    .buttonStyle(.ledgerSecondary)
                    .padding(.top, 10)
            }
        }
        .padding(.horizontal, Ledger.Metric.screenPadding)
        .padding(.vertical, 24)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
}
