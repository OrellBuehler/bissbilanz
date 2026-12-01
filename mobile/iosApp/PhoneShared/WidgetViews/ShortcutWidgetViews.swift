import SwiftUI
import WidgetKit

/// The scan widget: Log food's scan button on the ground, a solid ink square
/// with the plain barcode glyph. On the Lock Screen, the glyph on the system's
/// round backdrop.
struct QuickScanContent: View {
    let family: WidgetFamily
    let strings: WidgetStrings
    let tone: WidgetTone

    var body: some View {
        if family == .accessoryCircular {
            ZStack {
                AccessoryWidgetBackground()
                Image(systemName: "barcode")
                    .font(.system(size: 22, weight: .medium))
            }
            .accessibilityLabel(strings.scanControlDisplayName)
        } else {
            VStack(spacing: 12) {
                QuickScanButton(tone: tone)
                Text(strings.scan)
                    .ledgerType(WidgetType.message)
                    .foregroundStyle(tone.secondary)
                    .lineLimit(1)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(strings.scanControlDisplayName)
        }
    }
}

private struct QuickScanButton: View {
    let tone: WidgetTone

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: Ledger.Radius.large, style: .continuous)
        Image(systemName: "barcode")
            .font(.system(size: 28, weight: .medium))
            .foregroundStyle(tone.fullColor ? Ledger.onInk : tone.ink)
            .frame(width: 64, height: 64)
            .background {
                if tone.fullColor {
                    shape.fill(Ledger.ink)
                } else {
                    shape.strokeBorder(tone.ink, lineWidth: Ledger.Metric.rule)
                }
            }
    }
}

/// The weight widget: "Today" once today's weight is in ("Weight" before), the
/// latest weight in mono with its unit, and the outlined "+" that logs today's.
/// The whole widget opens the weight log.
struct QuickWeightContent: View {
    let snapshot: WidgetSnapshot
    let tone: WidgetTone

    private var strings: WidgetStrings {
        snapshot.strings
    }

    private var isToday: Bool {
        snapshot.latestWeightDate == snapshot.date
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .top) {
                WidgetEyebrow(text: isToday ? strings.today : strings.weight, tone: tone)
                    .padding(.top, 4)
                Spacer(minLength: 4)
                QuickWeightAddGlyph(tone: tone)
                    .accessibilityLabel(strings.logWeight)
            }
            Spacer(minLength: 4)
            if let weight = snapshot.latestWeightKg {
                HStack(alignment: .firstTextBaseline, spacing: 4) {
                    WidgetFigure(text: strings.weightValue(weight), type: WidgetType.hero, color: tone.ink)
                    Text(verbatim: "kg")
                        .ledgerType(WidgetType.unit)
                        .foregroundStyle(tone.secondary)
                        .layoutPriority(1)
                }
                .accessibilityElement(children: .combine)
            } else {
                WidgetFigure(text: "–", type: WidgetType.hero, color: tone.secondary)
                    .accessibilityHidden(true)
            }
            Text(isToday ? strings.loggedToday : strings.tapToLog)
                .ledgerType(WidgetType.label)
                .foregroundStyle(tone.secondary)
                .lineLimit(1)
                .minimumScaleFactor(0.8)
                .padding(.top, 6)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
}

/// The secondary look at 32 points: a 1.5 ink outline around a "+".
private struct QuickWeightAddGlyph: View {
    let tone: WidgetTone

    var body: some View {
        Image(systemName: "plus")
            .font(.system(size: 14, weight: .semibold))
            .foregroundStyle(tone.ink)
            .frame(width: 32, height: 32)
            .overlay {
                RoundedRectangle(cornerRadius: Ledger.Radius.control, style: .continuous)
                    .strokeBorder(tone.ink, lineWidth: Ledger.Metric.rule)
            }
    }
}
