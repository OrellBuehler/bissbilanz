import SwiftUI

struct BrandProgressBar: View {
    let value: Double
    var tint: Color = Brand.accent
    var height: CGFloat = 8
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var clamped: Double {
        value.isFinite ? min(max(value, 0), 1) : 0
    }

    var body: some View {
        GeometryReader { proxy in
            ZStack(alignment: .leading) {
                Capsule().fill(Ledger.hairline)
                Capsule()
                    .fill(tint)
                    .frame(width: proxy.size.width * clamped)
            }
        }
        .frame(height: height)
        .animation(reduceMotion ? nil : .smooth(duration: 0.5), value: clamped)
        .accessibilityHidden(true)
    }
}
