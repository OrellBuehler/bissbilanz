import SwiftUI

struct LoadingView: View {
    var message: String = L10n.loading

    var body: some View {
        VStack(spacing: 12) {
            ProgressView()
            Text(message)
                .font(.ledger(.subheadline))
                .foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}
