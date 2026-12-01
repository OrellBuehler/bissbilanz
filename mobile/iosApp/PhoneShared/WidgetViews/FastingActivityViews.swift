import AppIntents
import SwiftUI
import WidgetKit

// The fasting Live Activity's views, as the app's running fast draws it: the
// elapsed time in Geist Mono as the figure, a thin bar towards the target, the
// target and the time to go as captions, a solid ink "End Fast".
//
// All timers are date-relative (`Text(timerInterval:)`,
// `ProgressView(timerInterval:)`), so the system advances them with no app
// process and no push. A date-relative `ProgressView` ignores custom styles, so
// the bar is the system's linear one in ink; the compact and minimal Dynamic
// Island keep the system ring, the only thing that fits there.

private enum FastingType {
    static var figure: LedgerType { LedgerType(face: .monoMedium, size: 34, tracking: -1.2, relativeTo: .largeTitle) }
    static var figureSmall: LedgerType { LedgerType(face: .monoMedium, size: 26, tracking: -0.8, relativeTo: .title) }
    static var island: LedgerType { LedgerType(face: .monoMedium, size: 22, tracking: -0.6, relativeTo: .title2) }
    static var meta: LedgerType { LedgerType(face: .monoRegular, size: 12, relativeTo: .caption) }
}

/// The Lock Screen banner (and StandBy): eyebrow and target, the elapsed time
/// beside "End Fast", the bar, when the fast ends and the time to go.
struct FastingBannerView: View {
    let state: FastingActivityAttributes.ContentState
    let strings: WidgetStrings

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .firstTextBaseline) {
                Text(strings.fasting)
                    .ledgerType(WidgetType.eyebrow)
                    .foregroundStyle(Ledger.secondary)
                Spacer(minLength: 8)
                Text(strings.fastingTarget(state.targetHours))
                    .ledgerType(WidgetType.label)
                    .foregroundStyle(Ledger.secondary)
            }
            .lineLimit(1)
            HStack(alignment: .center, spacing: 12) {
                Text(timerInterval: state.elapsedRange, countsDown: false)
                    .ledgerType(FastingType.figure)
                    .foregroundStyle(Ledger.ink)
                    .lineLimit(1)
                    .minimumScaleFactor(0.6)
                    .frame(maxWidth: .infinity, alignment: .leading)
                FastingEndButton(strings: strings, height: 36)
                    .fixedSize()
            }
            .padding(.top, 6)
            FastingProgressBar(state: state)
                .padding(.top, 10)
            HStack(alignment: .firstTextBaseline) {
                Text(strings.fastingEndsAt(state.targetEndDate))
                    .ledgerType(WidgetType.label)
                    .lineLimit(1)
                Spacer(minLength: 8)
                Text(timerInterval: state.progressRange, countsDown: true)
                    .ledgerType(FastingType.meta)
                    .lineLimit(1)
                    .multilineTextAlignment(.trailing)
                    .frame(maxWidth: 72, alignment: .trailing)
            }
            .foregroundStyle(Ledger.secondary)
            .padding(.top, 6)
        }
        .padding(16)
    }
}

/// The Apple Watch Smart Stack (`ActivityFamily.small`): what the card has to
/// answer at a glance — a fast is running, for how long, and how much is left.
struct FastingSmartStackView: View {
    let state: FastingActivityAttributes.ContentState
    let strings: WidgetStrings

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            HStack(alignment: .firstTextBaseline, spacing: 4) {
                Text(strings.fasting)
                    .ledgerType(WidgetType.eyebrow)
                Spacer(minLength: 4)
                Text("\(state.targetHours) h")
                    .ledgerType(FastingType.meta)
            }
            .foregroundStyle(Ledger.secondary)
            .lineLimit(1)
            Text(timerInterval: state.elapsedRange, countsDown: false)
                .ledgerType(FastingType.figureSmall)
                .foregroundStyle(Ledger.ink)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
            HStack(spacing: 6) {
                FastingProgressBar(state: state)
                Text(timerInterval: state.progressRange, countsDown: true)
                    .ledgerType(FastingType.meta)
                    .foregroundStyle(Ledger.secondary)
                    .lineLimit(1)
                    .multilineTextAlignment(.trailing)
                    .frame(maxWidth: 56, alignment: .trailing)
            }
        }
        .padding(.horizontal, 4)
    }
}

/// The system's linear bar of the fast towards its target, in ink.
struct FastingProgressBar: View {
    let state: FastingActivityAttributes.ContentState

    var body: some View {
        ProgressView(timerInterval: state.progressRange, countsDown: false) {
            EmptyView()
        } currentValueLabel: {
            EmptyView()
        }
        .progressViewStyle(.linear)
        .tint(Ledger.ink)
    }
}

/// "End Fast" as Ledger's primary button: solid ink, on-ink text, radius 10.
/// Runs `EndFastIntent` in the app's process straight from the Lock Screen.
struct FastingEndButton: View {
    let strings: WidgetStrings
    var height: CGFloat = 40

    var body: some View {
        Button(intent: EndFastIntent()) {
            Text(strings.endFast)
                .ledgerType(WidgetType.button)
                .foregroundStyle(Ledger.onInk)
                .lineLimit(1)
                .padding(.horizontal, 14)
                .frame(maxWidth: .infinity, minHeight: height)
                .background(Ledger.ink, in: RoundedRectangle(cornerRadius: Ledger.Radius.control, style: .continuous))
        }
        .buttonStyle(.plain)
    }
}

// MARK: - Dynamic Island

/// Expanded, leading: "ELAPSED" over the elapsed time.
struct FastingIslandElapsed: View {
    let state: FastingActivityAttributes.ContentState
    let strings: WidgetStrings

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(strings.elapsed)
                .ledgerType(WidgetType.eyebrow)
                .foregroundStyle(Ledger.secondary)
                .lineLimit(1)
            Text(timerInterval: state.elapsedRange, countsDown: false)
                .ledgerType(FastingType.island)
                .foregroundStyle(Ledger.ink)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
        }
        .padding(.leading, 4)
    }
}

/// Expanded, trailing: "REMAINING" over the time to go.
struct FastingIslandRemaining: View {
    let state: FastingActivityAttributes.ContentState
    let strings: WidgetStrings

    var body: some View {
        VStack(alignment: .trailing, spacing: 2) {
            Text(strings.remaining)
                .ledgerType(WidgetType.eyebrow)
                .foregroundStyle(Ledger.secondary)
                .lineLimit(1)
            Text(timerInterval: state.progressRange, countsDown: true)
                .ledgerType(FastingType.island)
                .foregroundStyle(Ledger.ink)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
                .multilineTextAlignment(.trailing)
                .frame(maxWidth: 100, alignment: .trailing)
        }
        .padding(.trailing, 4)
    }
}

/// Expanded, bottom: the bar and "End Fast".
struct FastingIslandBottom: View {
    let state: FastingActivityAttributes.ContentState
    let strings: WidgetStrings

    var body: some View {
        VStack(spacing: 10) {
            FastingProgressBar(state: state)
            FastingEndButton(strings: strings)
        }
        .padding(.top, 4)
    }
}

/// Compact, leading: the timer glyph.
struct FastingIslandGlyph: View {
    let strings: WidgetStrings

    var body: some View {
        Image(systemName: "timer")
            .foregroundStyle(Ledger.ink)
            .accessibilityLabel(strings.fasting)
    }
}

/// Compact trailing and minimal: the system ring of the fast, in ink.
struct FastingIslandRing: View {
    let state: FastingActivityAttributes.ContentState

    var body: some View {
        ProgressView(timerInterval: state.progressRange, countsDown: false) {
            EmptyView()
        } currentValueLabel: {
            EmptyView()
        }
        .progressViewStyle(.circular)
        .tint(Ledger.ink)
    }
}
