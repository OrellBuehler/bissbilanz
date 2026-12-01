import SwiftUI
import WatchKit

/// Sleep tab: a single glance (last night's duration + quality). Logging opens
/// as a sheet from the toolbar — duration and quality each on the Digital Crown.
struct SleepView: View {
    @Environment(WatchConnectivityManager.self) private var connectivity

    @State private var isLogging = Self.seededLogger

    private var strings: WatchStrings {
        connectivity.state.strings
    }

    private var sleep: WatchSleepInfo? {
        connectivity.state.sleep
    }

    private static var seededLogger: Bool {
        #if DEBUG
        WatchScreenshotSeed.isRequested && WatchScreenshotSeed.screen == .sleepLog
        #else
        false
        #endif
    }

    var body: some View {
        VStack(spacing: 6) {
            SleepGlance(sleep: sleep, strings: strings)
            PendingLogsLabel()
        }
        .navigationTitle(strings.sleep)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button {
                    isLogging = true
                } label: {
                    Image(systemName: "plus")
                        .foregroundStyle(Ledger.ink)
                }
                .accessibilityLabel(strings.log)
            }
        }
        .sheet(isPresented: $isLogging) {
            NavigationStack {
                SleepLoggerView(startMinutes: sleep?.durationMinutes, startQuality: sleep?.quality)
                    .watchLedgerSheetBackground()
            }
        }
    }
}

/// Last night's duration in Geist Mono, then the quality as a ledger line over
/// a thin bar.
private struct SleepGlance: View {
    let sleep: WatchSleepInfo?
    let strings: WatchStrings

    var body: some View {
        if let sleep {
            VStack(spacing: 10) {
                VStack(spacing: 2) {
                    Text(strings.sleepDuration(sleep.durationMinutes))
                        .ledgerType(WatchType.figure)
                        .foregroundStyle(Ledger.ink)
                        .lineLimit(1)
                        .minimumScaleFactor(0.6)
                    Text(strings.lastNight)
                        .ledgerType(WatchType.label)
                        .foregroundStyle(Ledger.secondary)
                }
                .accessibilityElement(children: .combine)

                SleepQualityLine(quality: sleep.quality, strings: strings)
                    .padding(.horizontal, 6)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        } else {
            WatchEmptyMessage(text: strings.noSleep)
        }
    }
}

/// "Quality ······ 8/10" over a thin ink bar of the 1–10 score.
private struct SleepQualityLine: View {
    let quality: Double
    let strings: WatchStrings

    var body: some View {
        VStack(spacing: 5) {
            HStack(alignment: .firstTextBaseline) {
                Text(strings.quality)
                    .ledgerType(WatchType.label)
                    .foregroundStyle(Ledger.secondary)
                Spacer(minLength: 6)
                Text(strings.qualityScore(quality))
                    .ledgerType(WatchType.rowValue)
                    .foregroundStyle(Ledger.ink)
            }
            LedgerBar(value: quality / 10, tint: Ledger.ink, height: 4)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(strings.quality)
        .accessibilityValue(strings.qualityScore(quality))
    }
}

/// Sleep logger: duration in 15-minute steps and quality on the app's real
/// 1–10 scale, each an outlined stepper the Digital Crown drives. Tapping a
/// value moves crown focus to it; the ink outline marks which one it steps.
private struct SleepLoggerView: View {
    private enum CrownField: Hashable {
        case duration
        case quality
    }

    @Environment(WatchConnectivityManager.self) private var connectivity
    @Environment(\.dismiss) private var dismiss

    @State private var minutes: Double
    @State private var quality: Double
    @State private var isLogging = false
    @State private var didFail = false
    @FocusState private var focusedField: CrownField?

    /// The server rejects a sleep entry without a positive duration, so the
    /// crown stops at one step rather than at zero.
    private static let minMinutes: Double = 15
    private static let maxMinutes: Double = 720

    init(startMinutes: Int?, startQuality: Double?) {
        _minutes = State(initialValue: min(max(Double(startMinutes ?? 450), Self.minMinutes), Self.maxMinutes))
        _quality = State(initialValue: min(max((startQuality ?? 7).rounded(), 1), 10))
    }

    private var strings: WatchStrings {
        connectivity.state.strings
    }

    var body: some View {
        VStack(spacing: 8) {
            WatchStepper(
                isActive: focusedField == .duration,
                strings: strings,
                onDecrement: { minutes = max(minutes - 15, Self.minMinutes) },
                onIncrement: { minutes = min(minutes + 15, Self.maxMinutes) }
            ) {
                WatchStepperValue(text: strings.sleepDuration(Int(minutes)))
                    .focusable()
                    .focused($focusedField, equals: .duration)
                    .digitalCrownRotation(
                        $minutes,
                        from: Self.minMinutes,
                        through: Self.maxMinutes,
                        by: 15,
                        sensitivity: .medium,
                        isContinuous: false,
                        isHapticFeedbackEnabled: true
                    )
            }
            .accessibilityElement(children: .contain)
            .accessibilityLabel(strings.sleep)

            WatchStepper(
                isActive: focusedField == .quality,
                strings: strings,
                onDecrement: { quality = max(quality - 1, 1) },
                onIncrement: { quality = min(quality + 1, 10) }
            ) {
                WatchStepperValue(text: strings.qualityScore(quality))
                    .focusable()
                    .focused($focusedField, equals: .quality)
                    .digitalCrownRotation(
                        $quality,
                        from: 1,
                        through: 10,
                        by: 1,
                        sensitivity: .low,
                        isContinuous: false,
                        isHapticFeedbackEnabled: true
                    )
            }
            .accessibilityElement(children: .contain)
            .accessibilityLabel(strings.quality)

            LedgerBar(value: quality / 10, tint: Ledger.ink, height: 4)
                .padding(.horizontal, 4)

            if didFail {
                LogFailedText(strings: strings)
            }
        }
        .frame(maxHeight: .infinity)
        .navigationTitle(strings.sleep)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                ConfirmButton(isLogging: isLogging, label: strings.log, action: log)
            }
        }
        .sensoryFeedback(.increase, trigger: minutes)
        .sensoryFeedback(.selection, trigger: quality)
        .onAppear { focusedField = .duration }
    }

    private func log() {
        isLogging = true
        didFail = false
        let request = WatchSleepLogRequest(
            durationMinutes: Int(minutes),
            quality: quality.rounded(),
            date: WidgetSnapshotStore.isoDateString(from: Date()),
            requestId: UUID().uuidString
        )
        Task {
            let outcome = await connectivity.logSleep(request)
            isLogging = false
            WKInterfaceDevice.current().play(outcome.haptic)
            if outcome == .failed {
                didFail = true
            } else {
                dismiss()
            }
        }
    }
}
