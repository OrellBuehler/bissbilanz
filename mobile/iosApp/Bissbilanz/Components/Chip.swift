import SwiftUI

struct Chip: View {
    let text: String
    let systemImage: String?
    let tint: Color

    init(_ text: String, systemImage: String? = nil, tint: Color = Brand.accent) {
        self.text = text
        self.systemImage = systemImage
        self.tint = tint
    }

    /// No capsule in Ledger: a small mono figure in its colour.
    var body: some View {
        HStack(spacing: 4) {
            if let systemImage {
                Image(systemName: systemImage)
                    .font(.ledger(.caption2, weight: .semibold))
                    .accessibilityHidden(true)
            }
            Text(text)
                .ledgerType(.metaLarge)
                .lineLimit(1)
        }
        .foregroundStyle(tint)
    }
}
