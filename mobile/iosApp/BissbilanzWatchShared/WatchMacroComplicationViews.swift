import SwiftUI
import WidgetKit

/// The protein complication's faces: today's protein in Geist Mono against its
/// goal, the macro's red only on the face's gauge or a thin bar. On a tinted
/// face the figure and the bar take the tint (`widgetAccentable`).
/// `accessoryInline` and the corner's curved label stay in the face's font.
/// Before the phone has sent anything the figure is a dash; a state over a day
/// old is dimmed (see `WatchComplicationTimeline`).
struct ProteinComplicationContent: View {
    let entry: WatchComplicationTimeline.Entry
    let family: WidgetFamily

    private var strings: WatchStrings {
        WatchStrings(localeCode: entry.snapshot.localeCode)
    }

    var body: some View {
        let protein = WatchMacroFigure(.protein, of: entry)
        Group {
            switch family {
            case .accessoryInline:
                Text("\(strings.protein) \(protein.amount)")
            case .accessoryRectangular:
                ProteinComplicationRectangular(protein: protein, strings: strings)
            case .accessoryCorner:
                ProteinComplicationCorner(protein: protein, strings: strings)
            default:
                ProteinComplicationCircular(protein: protein, strings: strings)
            }
        }
        .complicationStaleness(entry.isStale, strings: strings)
    }
}

/// The face's gauge of the goal around the grams eaten, "P" under them.
private struct ProteinComplicationCircular: View {
    let protein: WatchMacroFigure
    let strings: WatchStrings

    var body: some View {
        Gauge(value: protein.progress) {
            Text(strings.proteinShort)
                .ledgerType(LedgerType(face: .medium, size: 9, relativeTo: .caption2))
        } currentValueLabel: {
            Text(protein.value)
                .ledgerType(LedgerType(face: .monoMedium, size: 15, tracking: -0.6, relativeTo: .body))
                .minimumScaleFactor(0.5)
        }
        .gaugeStyle(.accessoryCircular)
        .tint(Ledger.protein)
        .accessibilityLabel(strings.protein)
        .accessibilityValue(protein.amount)
    }
}

/// An eyebrow, the grams with the goal on the baseline, and a thin bar.
private struct ProteinComplicationRectangular: View {
    let protein: WatchMacroFigure
    let strings: WatchStrings

    @Environment(\.widgetRenderingMode) private var renderingMode

    private var fullColor: Bool {
        renderingMode == .fullColor
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(strings.protein)
                .ledgerType(WatchType.eyebrow)
                .foregroundStyle(fullColor ? Ledger.secondary : .secondary)
                .lineLimit(1)
            HStack(alignment: .firstTextBaseline, spacing: 3) {
                Text(protein.value)
                    .ledgerType(LedgerType(face: .monoMedium, size: 24, tracking: -0.8, relativeTo: .title2))
                    .foregroundStyle(fullColor ? Ledger.ink : .primary)
                    .widgetAccentable()
                if let suffix = protein.suffix {
                    Text(suffix)
                        .ledgerType(LedgerType(face: .monoRegular, size: 12, relativeTo: .caption))
                        .foregroundStyle(fullColor ? Ledger.secondary : .secondary)
                }
            }
            .lineLimit(1)
            .minimumScaleFactor(0.6)
            LedgerBar(
                value: protein.progress,
                tint: Ledger.protein,
                height: 4,
                track: fullColor ? Ledger.hairline : Color.primary.opacity(0.25),
                accentable: true
            )
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(strings.protein)
        .accessibilityValue(protein.amount)
    }
}

/// The grams in the corner, the face's curved gauge of the goal along the
/// bezel.
private struct ProteinComplicationCorner: View {
    let protein: WatchMacroFigure
    let strings: WatchStrings

    var body: some View {
        Text(protein.value)
            .ledgerType(LedgerType(face: .monoMedium, size: 18, tracking: -0.6, relativeTo: .body))
            .foregroundStyle(Ledger.ink)
            .widgetAccentable()
            .widgetLabel {
                Gauge(value: protein.progress) {
                    Text(strings.proteinShort)
                } currentValueLabel: {
                    Text(protein.value)
                }
                .tint(Ledger.protein)
            }
            .accessibilityLabel(strings.protein)
            .accessibilityValue(protein.amount)
    }
}

/// The macros complication's faces: protein, carbs, fat and fiber as columns
/// of label, grams and a thin bar of the goal in the macro's colour, as on the
/// watch app's Today page; the inline slot holds the first three as a mono
/// line. On a tinted face the bars take the tint.
struct MacrosComplicationContent: View {
    let entry: WatchComplicationTimeline.Entry
    let family: WidgetFamily

    private var strings: WatchStrings {
        WatchStrings(localeCode: entry.snapshot.localeCode)
    }

    var body: some View {
        let macros = WatchMacroFigure.all(of: entry)
        Group {
            switch family {
            case .accessoryInline:
                Text(strings.macroLine(macros.filter { $0.macro != .fiber }))
            default:
                MacrosComplicationRectangular(macros: macros, strings: strings)
            }
        }
        .complicationStaleness(entry.isStale, strings: strings)
    }
}

private struct MacrosComplicationRectangular: View {
    let macros: [WatchMacroFigure]
    let strings: WatchStrings

    @Environment(\.widgetRenderingMode) private var renderingMode

    var body: some View {
        HStack(alignment: .top, spacing: 6) {
            ForEach(macros, id: \.macro) { figure in
                MacroComplicationColumn(
                    figure: figure,
                    strings: strings,
                    fullColor: renderingMode == .fullColor
                )
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

private struct MacroComplicationColumn: View {
    let figure: WatchMacroFigure
    let strings: WatchStrings
    let fullColor: Bool

    var body: some View {
        VStack(spacing: 2) {
            Text(strings.shortLabel(figure.macro))
                .ledgerType(WatchType.macroLabel)
                .foregroundStyle(fullColor ? Ledger.secondary : .secondary)
            Text(figure.value)
                .ledgerType(LedgerType(face: .monoMedium, size: 15, tracking: -0.4, relativeTo: .footnote))
                .foregroundStyle(fullColor ? Ledger.ink : .primary)
                .minimumScaleFactor(0.7)
            LedgerBar(
                value: figure.progress,
                tint: figure.macro.tint,
                height: 4,
                track: fullColor ? Ledger.hairline : Color.primary.opacity(0.25),
                accentable: true
            )
            .padding(.top, 2)
        }
        .lineLimit(1)
        .frame(maxWidth: .infinity)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(strings.name(figure.macro))
        .accessibilityValue(figure.amount)
    }
}

extension WatchMacroFigure.Macro {
    /// The macro's colour, for its bar only.
    var tint: Color {
        switch self {
        case .protein: Ledger.protein
        case .carbs: Ledger.carbs
        case .fat: Ledger.fat
        case .fiber: Ledger.fiber
        }
    }
}

extension View {
    /// Dims a state the phone sent over a day ago (`WatchComplicationTimeline`)
    /// and says so to VoiceOver, as the calorie complication does.
    func complicationStaleness(_ isStale: Bool, strings: WatchStrings) -> some View {
        opacity(isStale ? 0.5 : 1)
            .accessibilityHint(isStale ? strings.notUpdatedForADay : "")
    }
}
