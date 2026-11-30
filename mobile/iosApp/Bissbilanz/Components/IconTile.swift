import SwiftUI

struct IconTile: View {
    let systemImage: String
    let tint: Color
    @ScaledMetric private var size: CGFloat

    init(systemImage: String, tint: Color = Brand.accent, size: CGFloat = 36) {
        self.systemImage = systemImage
        self.tint = tint
        _size = ScaledMetric(wrappedValue: size, relativeTo: .body)
    }

    /// Ledger has no tinted tiles: the glyph stands alone in the secondary
    /// colour, in a frame of the old size so rows keep their alignment.
    var body: some View {
        Image(systemName: systemImage)
            .font(.system(size: size * 0.5, weight: .medium))
            .foregroundStyle(Ledger.secondary)
            .frame(width: size, height: size)
            .accessibilityHidden(true)
    }
}
