import SwiftUI
import WidgetKit

/// The weight complication's faces: the latest weight in Geist Mono with its
/// unit, the day it was logged and its 7-day change. No colour of its own; on
/// a tinted face the figure takes the tint. The figures are privacy sensitive,
/// so the face hides them in Always On when the user turns on "Hide Sensitive
/// Complications". Without a weight the figure is a dash; a state over a day
/// old is dimmed (see `WatchComplicationTimeline`).
struct WeightComplicationContent: View {
    let entry: WatchComplicationTimeline.Entry
    let family: WidgetFamily

    private var strings: WatchStrings {
        WatchStrings(localeCode: entry.snapshot.localeCode)
    }

    var body: some View {
        let weight = WatchWeightFigure(entry)
        Group {
            switch family {
            case .accessoryInline:
                Text(weight.inline(localeCode: strings.localeCode))
                    .privacySensitive()
            case .accessoryRectangular:
                WeightComplicationRectangular(weight: weight, hasState: entry.hasState, strings: strings)
            default:
                WeightComplicationCircular(weight: weight, strings: strings)
            }
        }
        .complicationStaleness(entry.isStale, strings: strings)
    }
}

/// The figure over its unit on the face's own backdrop.
private struct WeightComplicationCircular: View {
    let weight: WatchWeightFigure
    let strings: WatchStrings

    @Environment(\.widgetRenderingMode) private var renderingMode

    var body: some View {
        ZStack {
            AccessoryWidgetBackground()
            VStack(spacing: 0) {
                Text(weight.value(localeCode: strings.localeCode))
                    .ledgerType(LedgerType(face: .monoMedium, size: 15, tracking: -0.6, relativeTo: .body))
                    .foregroundStyle(renderingMode == .fullColor ? Ledger.ink : .primary)
                    .minimumScaleFactor(0.5)
                    .widgetAccentable()
                    .privacySensitive()
                Text(verbatim: "kg")
                    .ledgerType(LedgerType(face: .medium, size: 9, relativeTo: .caption2))
                    .foregroundStyle(renderingMode == .fullColor ? Ledger.secondary : .secondary)
            }
            .lineLimit(1)
            .padding(.horizontal, 4)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(strings.weight)
        .accessibilityValue(weight.inline(localeCode: strings.localeCode))
    }
}

/// An eyebrow with the day on the right, the figure with its unit on the
/// baseline, and the 7-day change (or why there is no figure) under it.
private struct WeightComplicationRectangular: View {
    let weight: WatchWeightFigure
    let hasState: Bool
    let strings: WatchStrings

    @Environment(\.widgetRenderingMode) private var renderingMode

    private var fullColor: Bool {
        renderingMode == .fullColor
    }

    private var secondary: Color {
        fullColor ? Ledger.secondary : .secondary
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(alignment: .firstTextBaseline, spacing: 4) {
                Text(strings.weight)
                    .ledgerType(WatchType.eyebrow)
                Spacer(minLength: 4)
                if let day = weight.day {
                    Text(strings.dayLabel(day))
                        .ledgerType(LedgerType(face: .monoRegular, size: 11, relativeTo: .caption2))
                }
            }
            .foregroundStyle(secondary)
            .lineLimit(1)
            HStack(alignment: .firstTextBaseline, spacing: 4) {
                Text(weight.value(localeCode: strings.localeCode))
                    .ledgerType(LedgerType(face: .monoMedium, size: 24, tracking: -0.8, relativeTo: .title2))
                    .foregroundStyle(fullColor ? Ledger.ink : .primary)
                    .widgetAccentable()
                    .privacySensitive()
                Text(verbatim: "kg")
                    .ledgerType(LedgerType(face: .medium, size: 12, relativeTo: .caption))
                    .foregroundStyle(secondary)
            }
            .lineLimit(1)
            .minimumScaleFactor(0.6)
            WeightComplicationCaption(weight: weight, hasState: hasState, strings: strings)
                .foregroundStyle(secondary)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(strings.weight)
        .accessibilityValue(weight.inline(localeCode: strings.localeCode))
    }
}

/// "−0.4 kg 7-day trend", or "No weight logged yet" once the phone has sent a
/// state without one.
private struct WeightComplicationCaption: View {
    let weight: WatchWeightFigure
    let hasState: Bool
    let strings: WatchStrings

    var body: some View {
        if let delta = weight.delta(localeCode: strings.localeCode) {
            HStack(alignment: .firstTextBaseline, spacing: 4) {
                Text(delta)
                    .ledgerType(LedgerType(face: .monoRegular, size: 11, relativeTo: .caption2))
                    .privacySensitive()
                Text(strings.sevenDayTrend)
                    .ledgerType(LedgerType(face: .regular, size: 11, relativeTo: .caption2))
            }
            .lineLimit(1)
            .minimumScaleFactor(0.7)
        } else if hasState, !weight.hasWeight {
            Text(strings.noWeight)
                .ledgerType(LedgerType(face: .regular, size: 11, relativeTo: .caption2))
                .lineLimit(1)
                .minimumScaleFactor(0.7)
        }
    }
}

/// The quick-log complication: the accent "+" of Ledger's add affordance on
/// the face's own backdrop, or in the corner with "Log food" curved along the
/// bezel. Its tap opens the watch app on logging (`WatchDeepLink.quickLog`).
/// It shows no figures, so it is never dimmed.
struct QuickLogComplicationContent: View {
    let localeCode: String
    let family: WidgetFamily

    private var strings: WatchStrings {
        WatchStrings(localeCode: localeCode)
    }

    var body: some View {
        Group {
            switch family {
            case .accessoryCorner:
                QuickLogPlus(size: 20)
                    .widgetLabel {
                        Text(strings.logFood)
                    }
            default:
                ZStack {
                    AccessoryWidgetBackground()
                    QuickLogPlus(size: 22)
                }
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(strings.logFood)
        .accessibilityAddTraits(.isButton)
    }
}

private struct QuickLogPlus: View {
    let size: CGFloat

    var body: some View {
        Image(systemName: "plus")
            .font(.system(size: size, weight: .semibold))
            .foregroundStyle(Ledger.accent)
            .widgetAccentable()
    }
}
