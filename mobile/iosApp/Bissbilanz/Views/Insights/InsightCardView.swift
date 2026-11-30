import SwiftUI

/// One insight as a collapsible Ledger section: eyebrow title with an optional
/// status on the right, the ink rule, then the content. The counterpart of
/// Android's `CollapsibleCard`, down to the `insights.<sectionId>.collapsed`
/// preference key, so a section the user folded away stays folded on both
/// platforms.
struct InsightCardView<Content: View>: View {
    let title: String
    let sectionId: String
    let status: String?
    let statusTint: Color
    private let content: Content

    @AppStorage private var collapsed: Bool
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    init(
        title: String,
        sectionId: String,
        status: String? = nil,
        statusTint: Color = Ledger.secondary,
        @ViewBuilder content: () -> Content
    ) {
        self.title = title
        self.sectionId = sectionId
        self.status = status
        self.statusTint = statusTint
        self.content = content()
        _collapsed = AppStorage(wrappedValue: false, "insights.\(sectionId).collapsed")
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Button {
                if reduceMotion {
                    collapsed.toggle()
                } else {
                    withAnimation(.easeInOut(duration: 0.2)) { collapsed.toggle() }
                }
            } label: {
                LedgerSectionHeader(title) {
                    HStack(spacing: 8) {
                        if let status {
                            LedgerSectionStatus(text: status, tint: statusTint)
                        }
                        Image(systemName: "chevron.down")
                            .font(.ledger(.caption, weight: .semibold))
                            .foregroundStyle(Ledger.tertiary)
                            .rotationEffect(.degrees(collapsed ? -90 : 0))
                            .accessibilityHidden(true)
                    }
                }
                .contentShape(.rect)
            }
            .buttonStyle(.plain)
            .accessibilityLabel(title)
            .accessibilityValue(status ?? "")
            .accessibilityHint(collapsed ? L10n.foodDetailExpand : L10n.foodDetailCollapse)
            .accessibilityAddTraits(.isHeader)

            if !collapsed {
                content
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// The "not enough data yet" body every card falls back to.
///
/// The shared analytics never return nil on thin data — they return a zeroed
/// result stamped `ConfidenceLevel.insufficient` — so this is what a card shows
/// for that, matching Android's `insights_not_enough_data`.
struct InsightEmptyState: View {
    var message: String = L10n.insightsNotEnoughData

    var body: some View {
        Text(message)
            .ledgerType(.bodyDense)
            .foregroundStyle(Ledger.secondary)
            .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// The headline figure every card leads with: mono 44 with its caption on the
/// baseline. The figure stays in ink; judgement lives in the section status
/// and the scale under it. `tint` is kept for the call sites.
struct InsightHeadline: View {
    let value: String
    let caption: String
    var tint: Color = .primary

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 10) {
            Text(value)
                .ledgerType(.figure)
                .foregroundStyle(Ledger.ink)
                .lineLimit(1)
                .minimumScaleFactor(0.5)
                .layoutPriority(1)
            Text(caption)
                .ledgerType(.bodyDense)
                .foregroundStyle(Ledger.ink)
                .lineLimit(2)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(caption)
        .accessibilityValue(value)
    }
}

/// Label/value line — the detail rows under a card's headline, as a ledger row.
struct InsightRow: View {
    let label: String
    let value: String
    var tint: Color = .primary

    var body: some View {
        LedgerRow(label: label, value: value, minHeight: Ledger.Metric.compactRowHeight)
    }
}

/// Trailing explanatory line, e.g. what a card's sample size was.
struct InsightFootnote: View {
    let text: String

    var body: some View {
        Text(text)
            .ledgerType(.label)
            .foregroundStyle(Ledger.secondary)
            .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// A secondary figure beside the headline — cards that show two numbers side by
/// side (mean/stddev, avg per meal / meals below threshold) use a pair of these.
struct InsightStat: View {
    let value: String
    let caption: String
    var tint: Color = .primary

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(value)
                .ledgerType(.value)
                .foregroundStyle(Ledger.ink)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
            Text(caption)
                .ledgerType(.label)
                .foregroundStyle(Ledger.secondary)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(caption)
        .accessibilityValue(value)
    }
}
