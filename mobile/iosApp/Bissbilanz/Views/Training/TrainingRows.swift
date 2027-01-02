import SwiftUI

/// A ledger line of the training screens: a title with an optional second line under it and a
/// mono value on the right. The caller wraps it in a `Button` when it opens something.
struct TrainingRow: View {
    let title: String
    /// Behind the title in the secondary colour, such as the day of a workout.
    var suffix: String?
    var subtitle: String?
    var subtitleLines = 2
    var value: String?
    var valueColor: Color = Ledger.secondary
    var titleType: LedgerType = .bodyDense
    var titleColor: Color = Ledger.ink
    var divider = true

    @ScaledMetric(relativeTo: .subheadline) private var minHeight: CGFloat = Ledger.Metric.formRowHeight

    var body: some View {
        LedgerLabelValueLayout {
            VStack(alignment: .leading, spacing: 2) {
                titleLine
                if let subtitle, !subtitle.isEmpty {
                    Text(ChatNumberStyle.styled(subtitle, type: .label))
                        .foregroundStyle(Ledger.secondary)
                        .lineLimit(subtitleLines)
                }
            }
            .multilineTextAlignment(.leading)
            .frame(maxWidth: .infinity, alignment: .leading)
            Text(value ?? "")
                .ledgerType(.rowValueLarge)
                .foregroundStyle(valueColor)
                .multilineTextAlignment(.trailing)
                .lineLimit(2)
        }
        .padding(.vertical, 8)
        .frame(minHeight: minHeight)
        .ledgerDivider(divider)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }

    private var titleLine: some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            Text(title)
                .ledgerType(titleType)
                .foregroundStyle(titleColor)
                .lineLimit(2)
            if let suffix, !suffix.isEmpty {
                Text(ChatNumberStyle.styled(suffix, type: .label))
                    .foregroundStyle(Ledger.secondary)
                    .lineLimit(1)
                    .fixedSize()
            }
        }
    }
}

/// A group of the training screens: its header on the ink rule, then its rows.
struct TrainingSection<Content: View>: View {
    let title: String
    var total: String?
    @ViewBuilder let content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            LedgerSectionHeader(title) {
                if let total {
                    LedgerSectionTotal(total)
                }
            }
            content
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// Buttons or chips in rows, as many in each as fit.
struct TrainingFlow: Layout {
    var spacing: CGFloat = 8

    private func rows(_ subviews: Subviews, width: CGFloat) -> [[(index: Int, size: CGSize)]] {
        var rows: [[(index: Int, size: CGSize)]] = []
        var used: CGFloat = 0
        for index in subviews.indices {
            let ideal = subviews[index].sizeThatFits(.unspecified)
            let size = ideal.width <= width
                ? ideal : subviews[index].sizeThatFits(ProposedViewSize(width: width, height: nil))
            if rows.isEmpty || used + spacing + size.width > width {
                rows.append([])
                used = size.width
            } else {
                used += spacing + size.width
            }
            rows[rows.count - 1].append((index, size))
        }
        return rows
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache _: inout ()) -> CGSize {
        let width = proposal.width ?? .infinity
        let rows = rows(subviews, width: width)
        var widest: CGFloat = 0
        var height: CGFloat = 0
        for row in rows {
            var rowWidth: CGFloat = 0
            var rowHeight: CGFloat = 0
            for item in row {
                rowWidth += item.size.width
                rowHeight = max(rowHeight, item.size.height)
            }
            rowWidth += spacing * CGFloat(max(row.count - 1, 0))
            widest = max(widest, rowWidth)
            height += rowHeight
        }
        height += spacing * CGFloat(max(rows.count - 1, 0))
        return CGSize(width: width.isFinite ? width : widest, height: height)
    }

    func placeSubviews(in bounds: CGRect, proposal _: ProposedViewSize, subviews: Subviews, cache _: inout ()) {
        var top = bounds.minY
        for row in rows(subviews, width: bounds.width) {
            let height = row.map(\.size.height).max() ?? 0
            var leading = bounds.minX
            for (index, size) in row {
                subviews[index].place(
                    at: CGPoint(x: leading, y: top + height / 2),
                    anchor: .leading,
                    proposal: ProposedViewSize(size)
                )
                leading += size.width + spacing
            }
            top += height + spacing
        }
    }
}
