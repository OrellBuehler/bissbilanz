import SwiftUI

// Chart keys: legend entries, the swatch that ties a row to a chart colour,
// and the ink steps for series without a colour of their own.

/// One key of a chart legend: the mark it stands for, then its label.
struct LedgerLegendKey: View {
    enum Mark {
        case dot
        case line
        case dashed
        case bar
    }

    let mark: Mark
    let label: String
    var tint: Color = Ledger.ink

    var body: some View {
        HStack(spacing: 6) {
            swatch
                .frame(width: 16, height: 10)
                .accessibilityHidden(true)
            Text(label)
                .ledgerType(.label)
                .foregroundStyle(Ledger.secondary)
                .lineLimit(1)
                .minimumScaleFactor(0.8)
        }
    }

    @ViewBuilder
    private var swatch: some View {
        switch mark {
        case .dot:
            Circle().fill(tint).frame(width: 6, height: 6)
        case .line:
            Capsule().fill(tint).frame(height: 2)
        case .dashed:
            LedgerDashedLine()
                .stroke(tint, style: StrokeStyle(lineWidth: 1.5, dash: [4, 3]))
                .frame(height: 2)
        case .bar:
            RoundedRectangle(cornerRadius: Ledger.Radius.segment, style: .continuous)
                .fill(tint)
                .frame(width: 8, height: 10)
        }
    }
}

/// A horizontal line through the middle of its frame, for dashed keys.
struct LedgerDashedLine: Shape {
    func path(in rect: CGRect) -> Path {
        var path = Path()
        path.move(to: CGPoint(x: rect.minX, y: rect.midY))
        path.addLine(to: CGPoint(x: rect.maxX, y: rect.midY))
        return path
    }
}

/// The small square that ties a ledger row to its segment of a split bar or
/// its colour on a chart; `outlined` draws only a frame (a "no data" key).
struct LedgerSwatch: View {
    var tint: Color = Ledger.ink
    var outlined = false

    @ScaledMetric(relativeTo: .footnote) private var size: CGFloat = 10

    var body: some View {
        RoundedRectangle(cornerRadius: Ledger.Radius.segment, style: .continuous)
            .fill(outlined ? Color.clear : tint)
            .overlay {
                if outlined {
                    RoundedRectangle(cornerRadius: Ledger.Radius.segment, style: .continuous)
                        .strokeBorder(Ledger.tertiary, lineWidth: Ledger.Metric.hairline)
                }
            }
            .frame(width: size, height: size)
            .accessibilityHidden(true)
    }
}

/// Steps of ink for series that have no colour of their own (meals in a split
/// bar, heatmap steps): 0 is solid ink, each further step lighter.
func ledgerInkShade(_ index: Int) -> Color {
    switch index {
    case 0: Ledger.ink
    case 1: Ledger.ink.opacity(0.62)
    case 2: Ledger.ink.opacity(0.36)
    case 3: Ledger.ink.opacity(0.18)
    default: Ledger.ink.opacity(max(0.18 - 0.03 * Double(index - 3), 0.08))
    }
}
