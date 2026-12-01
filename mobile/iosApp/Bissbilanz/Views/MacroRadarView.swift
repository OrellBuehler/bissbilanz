import SwiftUI

/// The macro balance radar in ink: hairline rings at 25, 50 and 75%, the goal
/// ring at 100% in the secondary tone, the average as a 1.5 ink outline with a
/// dot in each macro's colour, and each axis labelled with its name and its
/// mono share of the goal. The counterpart of Android's `MacroRadarChart`.
struct MacroRadarView: View {
    let axes: [(String, Double, Color)] // (label, ratio to goal, color)

    @ScaledMetric(relativeTo: .footnote) private var labelWidth: CGFloat = 88

    var body: some View {
        GeometryReader { geo in
            let center = CGPoint(x: geo.size.width / 2, y: geo.size.height / 2)
            let radius = min(geo.size.width, geo.size.height) / 2 * 0.62
            let width = min(labelWidth, max(geo.size.width / 2 - radius - 12, 40))
            ZStack {
                MacroRadarCanvas(axes: axes, center: center, radius: radius)
                ForEach(0 ..< axes.count, id: \.self) { index in
                    let angle = MacroRadarGeometry.angle(index: index, total: axes.count)
                    MacroRadarLabel(
                        name: axes[index].0,
                        share: Int((min(axes[index].1, 2.0) * 100).rounded()),
                        angle: angle,
                        width: width
                    )
                    .position(
                        MacroRadarGeometry.labelPosition(center: center, radius: radius, angle: angle, width: width)
                    )
                }
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(L10n.macroBalance)
        .accessibilityValue(
            axes.map { "\($0.0) \(Int((min($0.1, 2.0) * 100).rounded()))%" }.joined(separator: ", ")
        )
    }
}

private enum MacroRadarGeometry {
    static func angle(index: Int, total: Int) -> Double {
        let slice = 2 * .pi / Double(max(total, 1))
        return slice * Double(index) - .pi / 2
    }

    static func point(center: CGPoint, radius: Double, angle: Double) -> CGPoint {
        CGPoint(x: center.x + radius * cos(angle), y: center.y + radius * sin(angle))
    }

    static func polygon(center: CGPoint, sides: Int, radius: (Int) -> Double) -> Path {
        var path = Path()
        for index in 0 ..< sides {
            let vertex = point(center: center, radius: radius(index), angle: angle(index: index, total: sides))
            if index == 0 {
                path.move(to: vertex)
            } else {
                path.addLine(to: vertex)
            }
        }
        path.closeSubpath()
        return path
    }

    /// Where an axis label's frame sits: just outside the ring, pushed out by
    /// half its width on the sides and by half its height above and below.
    static func labelPosition(center: CGPoint, radius: Double, angle: Double, width: CGFloat) -> CGPoint {
        let anchor = point(center: center, radius: radius + 10, angle: angle)
        var x = anchor.x
        var y = anchor.y
        if cos(angle) > 0.5 {
            x += width / 2
        } else if cos(angle) < -0.5 {
            x -= width / 2
        }
        if sin(angle) < -0.5 {
            y -= 18
        } else if sin(angle) > 0.5 {
            y += 18
        }
        return CGPoint(x: x, y: y)
    }
}

private struct MacroRadarCanvas: View {
    let axes: [(String, Double, Color)]
    let center: CGPoint
    let radius: Double

    var body: some View {
        let count = axes.count
        let hairline = Ledger.hairline
        let secondary = Ledger.secondary
        let ink = Ledger.ink
        let ratios = axes.map { min(max($0.1, 0), 1.5) }
        let colors = axes.map { $0.2 }
        Canvas { context, _ in
            for level in [0.25, 0.5, 0.75] {
                let ring = MacroRadarGeometry.polygon(center: center, sides: count) { _ in radius * level }
                context.stroke(ring, with: .color(hairline), lineWidth: 1)
            }
            for index in 0 ..< count {
                var spoke = Path()
                spoke.move(to: center)
                spoke.addLine(
                    to: MacroRadarGeometry.point(
                        center: center,
                        radius: radius,
                        angle: MacroRadarGeometry.angle(index: index, total: count)
                    )
                )
                context.stroke(spoke, with: .color(hairline), lineWidth: 1)
            }
            let goal = MacroRadarGeometry.polygon(center: center, sides: count) { _ in radius }
            context.stroke(goal, with: .color(secondary), lineWidth: 1)

            let average = MacroRadarGeometry.polygon(center: center, sides: count) { radius * ratios[$0] }
            context.stroke(average, with: .color(ink), style: StrokeStyle(lineWidth: 1.5, lineJoin: .round))
            for index in 0 ..< count {
                let vertex = MacroRadarGeometry.point(
                    center: center,
                    radius: radius * ratios[index],
                    angle: MacroRadarGeometry.angle(index: index, total: count)
                )
                let dot = Path(ellipseIn: CGRect(x: vertex.x - 3.5, y: vertex.y - 3.5, width: 7, height: 7))
                context.fill(dot, with: .color(colors[index]))
            }
        }
        .accessibilityHidden(true)
    }
}

/// An axis's name over its mono share of the goal, set outside the ring:
/// leading-aligned on the right, trailing on the left, centred top and bottom.
private struct MacroRadarLabel: View {
    let name: String
    let share: Int
    let angle: Double
    let width: CGFloat

    private var alignment: HorizontalAlignment {
        let horizontal = cos(angle)
        if horizontal > 0.5 { return .leading }
        if horizontal < -0.5 { return .trailing }
        return .center
    }

    var body: some View {
        VStack(alignment: alignment, spacing: 2) {
            Text(name)
                .ledgerType(.labelMedium)
                .foregroundStyle(Ledger.ink)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
            Text(verbatim: "\(share)%")
                .ledgerType(.meta)
                .foregroundStyle(Ledger.secondary)
        }
        .frame(width: width, alignment: Alignment(horizontal: alignment, vertical: .center))
        .accessibilityHidden(true)
    }
}
