import SwiftUI
import WidgetKit

/// The calorie complication's faces, Ledger within the watch face's rules:
/// calories left in Geist Mono as the figure (the overage in the destructive
/// colour), the face's own gauge or a thin bar of what is eaten, the accent as
/// the only colour. On a tinted face the figure and the bar take the tint
/// (`widgetAccentable`) and everything else keeps only its hierarchy.
/// `accessoryInline` and the corner's curved label stay in the face's font.
/// A state the phone sent over a day ago is dimmed rather than shown as
/// today's (see `WatchComplicationTimeline`).
struct CalorieComplicationContent: View {
    let snapshot: WidgetSnapshot
    let family: WidgetFamily
    var isStale = false

    private var strings: WatchStrings {
        WatchStrings(localeCode: snapshot.localeCode)
    }

    var body: some View {
        Group {
            switch family {
            case .accessoryInline:
                CalorieComplicationInline(snapshot: snapshot, strings: strings)
            case .accessoryRectangular:
                CalorieComplicationRectangular(snapshot: snapshot, strings: strings)
            case .accessoryCorner:
                CalorieComplicationCorner(snapshot: snapshot, strings: strings)
            default:
                CalorieComplicationCircular(snapshot: snapshot, strings: strings)
            }
        }
        .opacity(isStale ? 0.5 : 1)
        .accessibilityHint(isStale ? strings.notUpdatedForADay : "")
    }
}

/// The face's gauge of what is eaten around the figure, "left" (or "over")
/// under it.
private struct CalorieComplicationCircular: View {
    let snapshot: WidgetSnapshot
    let strings: WatchStrings

    var body: some View {
        let calories = WatchCaloriesLeft(snapshot)
        Gauge(value: calories.progress) {
            Text(calories.isOver ? strings.over : strings.left)
                .ledgerType(LedgerType(face: .medium, size: 9, relativeTo: .caption2))
        } currentValueLabel: {
            Text(calories.figure(strings))
                .ledgerType(LedgerType(face: .monoMedium, size: 15, tracking: -0.6, relativeTo: .body))
                .minimumScaleFactor(0.5)
        }
        .gaugeStyle(.accessoryCircular)
        .tint(calories.color)
        .accessibilityLabel(strings.calories)
        .accessibilityValue("\(calories.figure(strings)) \(calories.unit(strings))")
    }
}

private struct CalorieComplicationInline: View {
    let snapshot: WidgetSnapshot
    let strings: WatchStrings

    var body: some View {
        let calories = WatchCaloriesLeft(snapshot)
        Text("\(calories.figure(strings)) \(calories.unit(strings))")
    }
}

/// Calories left with its unit on the baseline, a thin bar, and the macros as
/// a mono line.
private struct CalorieComplicationRectangular: View {
    let snapshot: WidgetSnapshot
    let strings: WatchStrings

    @Environment(\.widgetRenderingMode) private var renderingMode

    private var fullColor: Bool {
        renderingMode == .fullColor
    }

    var body: some View {
        let calories = WatchCaloriesLeft(snapshot)
        VStack(alignment: .leading, spacing: 4) {
            HStack(alignment: .firstTextBaseline, spacing: 4) {
                Text(calories.figure(strings))
                    .ledgerType(LedgerType(face: .monoMedium, size: 24, tracking: -0.8, relativeTo: .title2))
                    .foregroundStyle(calories.color)
                    .widgetAccentable()
                Text(calories.unit(strings))
                    .ledgerType(LedgerType(face: .medium, size: 12, relativeTo: .caption))
                    .foregroundStyle(fullColor ? Ledger.ink : .primary)
            }
            .lineLimit(1)
            .minimumScaleFactor(0.6)
            LedgerBar(
                value: calories.progress,
                tint: calories.color,
                height: 4,
                track: fullColor ? Ledger.hairline : Color.primary.opacity(0.25),
                accentable: true
            )
            Text(strings.macroLine(protein: snapshot.protein, carbs: snapshot.carbs, fat: snapshot.fat))
                .ledgerType(LedgerType(face: .monoRegular, size: 11, relativeTo: .caption2))
                .foregroundStyle(fullColor ? Ledger.secondary : .secondary)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(strings.calories)
        .accessibilityValue("\(calories.figure(strings)) \(calories.unit(strings))")
    }
}

/// The figure in the corner, the face's curved gauge along the bezel.
private struct CalorieComplicationCorner: View {
    let snapshot: WidgetSnapshot
    let strings: WatchStrings

    var body: some View {
        let calories = WatchCaloriesLeft(snapshot)
        Text(calories.figure(strings))
            .ledgerType(LedgerType(face: .monoMedium, size: 18, tracking: -0.6, relativeTo: .body))
            .foregroundStyle(calories.color)
            .widgetAccentable()
            .widgetLabel {
                Gauge(value: calories.progress) {
                    Text(strings.kcal)
                } currentValueLabel: {
                    Text(calories.figure(strings))
                }
                .tint(calories.color)
            }
    }
}
