import SwiftUI

/// Insights' screen header: the covered days as eyebrow ("24 – 30 Nov"), the
/// title, and the 7d / 30d / 90d range on the right.
struct InsightsHeader: View {
    @Binding var range: Int
    /// Off when the screen is pushed and the navigation bar carries the title.
    var showsTitle = true

    private static let ranges = [7, 30, 90]

    private var eyebrow: String {
        let today = AppClock.now
        let start = today.adding(days: -(range - 1))
        return LedgerDateFormat.dayRange(from: start, to: today)
    }

    var body: some View {
        LedgerScreenHeader(eyebrow: eyebrow) {
            if showsTitle {
                LedgerTitle(L10n.insights)
            }
        } trailing: {
            LedgerSegmentedRange(
                selection: $range,
                options: Self.ranges,
                label: { L10n.ledgerRangeShort($0) },
                accessibilityLabel: L10n.period
            )
        }
    }
}
