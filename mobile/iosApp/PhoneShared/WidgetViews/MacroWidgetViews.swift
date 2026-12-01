import SwiftUI
import WidgetKit

/// One metric of the day (`CaloriesWidget`, `ProteinWidget`): the small Home
/// Screen widget, the Lock Screen gauge and the inline line. Calories read as
/// on Today, the calories left; a macro reads as its column on Today, eaten
/// against the goal.
struct MacroWidgetContent: View {
    let snapshot: WidgetSnapshot
    let metric: WidgetMetric
    let family: WidgetFamily
    let tone: WidgetTone

    var body: some View {
        switch family {
        case .accessoryCircular:
            MacroWidgetCircular(snapshot: snapshot, metric: metric)
        case .accessoryInline:
            MacroWidgetInline(snapshot: snapshot, metric: metric)
        default:
            if metric == .calories {
                CaloriesSmallView(snapshot: snapshot, tone: tone)
            } else {
                MacroSmallView(snapshot: snapshot, metric: metric, tone: tone)
            }
        }
    }
}

/// "TODAY", calories left with "kcal left" under it, the bar, "2001 / 2200 kcal".
private struct CaloriesSmallView: View {
    let snapshot: WidgetSnapshot
    let tone: WidgetTone

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            WidgetEyebrow(text: snapshot.strings.today, tone: tone)
            Spacer(minLength: 4)
            WidgetCaloriesHero(snapshot: snapshot, tone: tone, figureType: WidgetType.hero, unitBeside: false, captions: .meta)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
}

/// The macro's name, what is eaten in mono with "/goal g" under it, and the
/// bar in the macro colour.
private struct MacroSmallView: View {
    let snapshot: WidgetSnapshot
    let metric: WidgetMetric
    let tone: WidgetTone

    private var strings: WidgetStrings {
        snapshot.strings
    }

    private var value: Double {
        metric.value(in: snapshot)
    }

    private var goal: Double {
        metric.goal(in: snapshot)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            WidgetEyebrow(text: metric.name(strings), tone: tone)
            Spacer(minLength: 4)
            WidgetFigure(text: strings.integer(value), type: WidgetType.hero, color: tone.ink)
            Text("/\(strings.integer(goal)) g")
                .ledgerType(LedgerType(face: .monoRegular, size: 13, relativeTo: .footnote))
                .foregroundStyle(tone.secondary)
                .lineLimit(1)
                .padding(.top, 2)
            LedgerBar(
                value: goal > 0 ? value / goal : 0,
                tint: tone.tint(metric.tint),
                height: 6,
                track: tone.hairline,
                accentable: true
            )
            .padding(.top, 10)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(metric.name(strings))
        .accessibilityValue("\(strings.integer(value)) / \(strings.integer(goal)) g")
    }
}

/// The Lock Screen gauge: the figure in Geist Mono over the system's ring of
/// what is eaten, "left" (or "over") under it for calories, "g" for a macro.
/// Lock Screen widgets are drawn monochrome, so it carries no colour of its own.
private struct MacroWidgetCircular: View {
    let snapshot: WidgetSnapshot
    let metric: WidgetMetric

    private var strings: WidgetStrings {
        snapshot.strings
    }

    private var figure: String {
        metric == .calories
            ? WidgetCaloriesLeft(snapshot).figure(strings)
            : strings.integer(metric.value(in: snapshot))
    }

    private var caption: String {
        guard metric == .calories else { return "g" }
        return WidgetCaloriesLeft(snapshot).isOver ? strings.over : strings.left
    }

    private var progress: Double {
        let goal = metric.goal(in: snapshot)
        guard goal > 0 else { return 0 }
        return min(max(metric.value(in: snapshot) / goal, 0), 1)
    }

    var body: some View {
        Gauge(value: progress) {
            Text(caption)
                .ledgerType(LedgerType(face: .medium, size: 10, relativeTo: .caption2))
        } currentValueLabel: {
            Text(figure)
                .ledgerType(LedgerType(face: .monoMedium, size: 16, tracking: -0.6, relativeTo: .body))
                .minimumScaleFactor(0.5)
        }
        .gaugeStyle(.accessoryCircular)
        .accessibilityLabel(metric.name(strings))
    }
}

/// One line beside the Lock Screen clock, in the system's font.
private struct MacroWidgetInline: View {
    let snapshot: WidgetSnapshot
    let metric: WidgetMetric

    private var strings: WidgetStrings {
        snapshot.strings
    }

    var body: some View {
        if metric == .calories {
            let calories = WidgetCaloriesLeft(snapshot)
            Text("\(calories.figure(strings)) \(calories.unit(strings))")
        } else {
            Text(
                "\(metric.name(strings)) \(strings.integer(metric.value(in: snapshot)))/\(strings.integer(metric.goal(in: snapshot))) g"
            )
        }
    }
}

/// The medium "Macros" widget: calories left as the headline over its bar and
/// the eaten and goal captions (dropped where the phone's medium widget is too
/// short for them), then protein, carbs, fat and fiber as Today's macro columns.
struct MacroSummaryContent: View {
    let snapshot: WidgetSnapshot
    let tone: WidgetTone

    var body: some View {
        ViewThatFits(in: .vertical) {
            MacroSummaryLayout(snapshot: snapshot, tone: tone, captions: .eatenGoal)
            MacroSummaryLayout(snapshot: snapshot, tone: tone, captions: .none)
        }
    }
}

private struct MacroSummaryLayout: View {
    let snapshot: WidgetSnapshot
    let tone: WidgetTone
    let captions: WidgetCaptions

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            WidgetCaloriesHero(snapshot: snapshot, tone: tone, figureType: WidgetType.heroMedium, captions: captions)
            Spacer(minLength: 10)
            WidgetMacroColumns(columns: WidgetMacroColumns.macros(snapshot), tone: tone)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
}
