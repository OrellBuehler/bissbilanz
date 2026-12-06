import SwiftUI
import WatchKit

/// Weight tab: a single glance (latest weight + 7-day trend). Logging opens
/// as a sheet from the toolbar, seeded from the latest weight.
struct WeightView: View {
    @Environment(WatchConnectivityManager.self) private var connectivity

    @State private var isLogging = Self.seededLogger

    private var strings: WatchStrings {
        connectivity.state.strings
    }

    /// The weight the weight complication shows: the phone's glance or, from a
    /// phone build that sends none, the snapshot's latest weight.
    private var weight: WatchWeightInfo {
        connectivity.state.complicationWeight ?? .empty
    }

    private static var seededLogger: Bool {
        #if DEBUG
        WatchScreenshotSeed.isRequested && WatchScreenshotSeed.screen == .weightLog
        #else
        false
        #endif
    }

    var body: some View {
        VStack(spacing: 6) {
            WeightGlance(weight: weight, strings: strings)
            PendingLogsLabel()
        }
        .navigationTitle(strings.weight)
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
                WeightLoggerView(startKg: weight.latestKg)
                    .watchLedgerSheetBackground()
            }
        }
    }
}

/// The latest weight in Geist Mono with its unit on the baseline, and the
/// 7-day change under it.
private struct WeightGlance: View {
    let weight: WatchWeightInfo
    let strings: WatchStrings

    var body: some View {
        if let latest = weight.latestKg {
            VStack(spacing: 6) {
                HStack(alignment: .firstTextBaseline, spacing: 4) {
                    Text(strings.kg(latest))
                        .ledgerType(WatchType.figure)
                        .foregroundStyle(Ledger.ink)
                        .lineLimit(1)
                        .minimumScaleFactor(0.6)
                    Text(verbatim: "kg")
                        .ledgerType(WatchType.unit)
                        .foregroundStyle(Ledger.secondary)
                }
                .accessibilityElement(children: .combine)

                if let delta = weight.delta7dKg {
                    HStack(alignment: .firstTextBaseline, spacing: 6) {
                        Text(strings.signedKg(delta))
                            .ledgerType(WatchType.meta)
                        Text(strings.sevenDayTrend)
                            .ledgerType(WatchType.label)
                    }
                    .foregroundStyle(Ledger.secondary)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
                    .accessibilityElement(children: .combine)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        } else {
            WatchEmptyMessage(text: strings.noWeight)
        }
    }
}

/// Digital-Crown weight logger. Seeds from the latest known weight so a small
/// adjustment is all most weigh-ins need.
private struct WeightLoggerView: View {
    @Environment(WatchConnectivityManager.self) private var connectivity
    @Environment(\.dismiss) private var dismiss

    @State private var kg: Double
    @State private var isLogging = false
    @State private var didFail = false
    @FocusState private var crownFocused: Bool

    init(startKg: Double?) {
        let seed = startKg ?? 75
        _kg = State(initialValue: (seed * 10).rounded() / 10)
    }

    private var strings: WatchStrings {
        connectivity.state.strings
    }

    var body: some View {
        VStack(spacing: 8) {
            WatchStepper(
                isActive: crownFocused,
                strings: strings,
                onDecrement: { kg = max(((kg - 0.1) * 10).rounded() / 10, 30) },
                onIncrement: { kg = min(((kg + 0.1) * 10).rounded() / 10, 250) }
            ) {
                WatchStepperValue(text: strings.kg(kg))
                    .focusable()
                    .focused($crownFocused)
                    .digitalCrownRotation(
                        $kg,
                        from: 30,
                        through: 250,
                        by: 0.1,
                        sensitivity: .low,
                        isContinuous: false,
                        isHapticFeedbackEnabled: true
                    )
            }
            .accessibilityElement(children: .contain)
            .accessibilityLabel(strings.weight)

            Text(verbatim: "kg")
                .ledgerType(WatchType.label)
                .foregroundStyle(Ledger.secondary)

            if didFail {
                LogFailedText(strings: strings)
            }
        }
        .frame(maxHeight: .infinity)
        .navigationTitle(strings.weight)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                ConfirmButton(isLogging: isLogging, label: strings.log, action: log)
            }
        }
        .sensoryFeedback(.increase, trigger: kg)
        .onAppear { crownFocused = true }
    }

    private func log() {
        isLogging = true
        didFail = false
        let request = WatchWeightLogRequest(
            weightKg: kg,
            date: WidgetSnapshotStore.isoDateString(from: Date()),
            requestId: UUID().uuidString
        )
        Task {
            let outcome = await connectivity.logWeight(request)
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
