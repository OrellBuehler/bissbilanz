import SwiftUI
import WidgetKit

/// A thin progress bar: hairline track, tinted fill, fully rounded ends.
/// 6 high under a hero number, 4 under macro columns. Shared by the app, the
/// widgets and the watch, so a bar looks the same everywhere.
///
/// A widget rendered tinted or on the Lock Screen keeps only the hierarchy of
/// its colours: it passes a translucent `track`, and `accentable` puts the fill
/// in the accented group so it takes the tint.
struct LedgerBar: View {
    let value: Double
    var tint: Color = Ledger.accent
    var height: CGFloat = 4
    var track: Color = Ledger.hairline
    var accentable = false

    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var clamped: Double {
        value.isFinite ? min(max(value, 0), 1) : 0
    }

    var body: some View {
        GeometryReader { proxy in
            ZStack(alignment: .leading) {
                RoundedRectangle(cornerRadius: height / 2, style: .continuous)
                    .fill(track)
                RoundedRectangle(cornerRadius: height / 2, style: .continuous)
                    .fill(tint)
                    .frame(width: proxy.size.width * clamped)
                    .widgetAccentable(accentable)
            }
        }
        .frame(height: height)
        .animation(reduceMotion ? nil : .smooth(duration: 0.5), value: clamped)
        .accessibilityHidden(true)
    }
}
