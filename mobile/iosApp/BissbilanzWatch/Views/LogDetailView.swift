import SwiftUI
import WatchKit

/// Serving adjuster for a selected food: the servings in an outlined stepper
/// the Digital Crown drives (with haptic detents), the meal it goes to, and a
/// solid ink checkmark in the toolbar that relays the entry to the phone.
struct LogDetailView: View {
    @Environment(WatchConnectivityManager.self) private var connectivity
    @Environment(\.dismiss) private var dismiss

    let food: WatchFoodRef

    @State private var servings: Double = 1.0
    @State private var mealType: String
    @State private var isLogging = false
    @State private var didFail = false
    @FocusState private var crownFocused: Bool

    init(food: WatchFoodRef) {
        self.food = food
        _mealType = State(initialValue: Self.defaultMealForNow())
    }

    private var strings: WatchStrings {
        connectivity.state.strings
    }

    private var mealTypes: [String] {
        connectivity.state.mealTypes
    }

    private var totalCalories: Double {
        food.calories * servings
    }

    var body: some View {
        ScrollView {
            VStack(spacing: 8) {
                Text(food.name)
                    .ledgerType(WatchType.title)
                    .foregroundStyle(Ledger.ink)
                    .multilineTextAlignment(.center)
                    .lineLimit(2)
                    .frame(maxWidth: .infinity)

                WatchStepper(
                    isActive: crownFocused,
                    strings: strings,
                    onDecrement: { servings = max(servings - 0.25, 0.25) },
                    onIncrement: { servings = min(servings + 0.25, 20) }
                ) {
                    WatchStepperValue(text: strings.servingsValue(servings))
                        .focusable()
                        .focused($crownFocused)
                        .digitalCrownRotation(
                            $servings,
                            from: 0.25,
                            through: 20,
                            by: 0.25,
                            sensitivity: .medium,
                            isContinuous: false,
                            isHapticFeedbackEnabled: true
                        )
                }
                .accessibilityElement(children: .contain)
                .accessibilityLabel(strings.servings)

                WatchCaption(label: strings.servings, figure: "\(strings.integer(totalCalories)) \(strings.kcal)")

                WatchMealPickerLink(selection: $mealType, mealTypes: mealTypes, strings: strings)
                    .padding(.top, 4)

                if didFail {
                    LogFailedText(strings: strings)
                }
            }
        }
        .navigationTitle(strings.log)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                ConfirmButton(isLogging: isLogging, label: strings.log, action: log)
            }
        }
        .sensoryFeedback(.increase, trigger: servings)
        .onAppear {
            crownFocused = true
            // Fall back to a valid meal if the time-of-day default isn't offered.
            if !mealTypes.contains(mealType), let first = mealTypes.first {
                mealType = first
            }
        }
    }

    private func log() {
        isLogging = true
        didFail = false
        let now = Date()
        let request = WatchLogRequest(
            foodId: food.isRecipe ? nil : food.id,
            recipeId: food.isRecipe ? food.id : nil,
            mealType: mealType,
            servings: servings,
            date: WidgetSnapshotStore.isoDateString(from: now),
            requestId: UUID().uuidString,
            eatenAt: WatchLogRequest.timestamp(now)
        )
        Task {
            let outcome = await connectivity.log(request)
            isLogging = false
            WKInterfaceDevice.current().play(outcome.haptic)
            if outcome == .failed {
                didFail = true
            } else {
                dismiss()
            }
        }
    }

    /// Time-of-day meal default, matching the phone's favorite quick-log
    /// heuristic.
    private static func defaultMealForNow() -> String {
        switch Calendar.current.component(.hour, from: Date()) {
        case 5 ..< 11: "Breakfast"
        case 11 ..< 14: "Lunch"
        case 14 ..< 17: "Snacks"
        default: "Dinner"
        }
    }
}

/// A caption under a stepper: a word in Geist, the figure in Geist Mono
/// ("Servings · 187 kcal").
struct WatchCaption: View {
    let label: String
    let figure: String

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 4) {
            Text(label)
                .ledgerType(WatchType.label)
            Text(verbatim: "·")
                .ledgerType(WatchType.label)
            Text(figure)
                .ledgerType(WatchType.meta)
        }
        .foregroundStyle(Ledger.secondary)
        .lineLimit(1)
        .minimumScaleFactor(0.7)
        .accessibilityElement(children: .combine)
    }
}

/// The toolbar checkmark that commits a log: Ledger's primary action, solid ink
/// with an on-ink glyph (watchOS fills a tinted toolbar button with its tint),
/// swapping to a spinner while the phone round-trip is in flight.
struct ConfirmButton: View {
    let isLogging: Bool
    let label: String
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            if isLogging {
                ProgressView()
                    .tint(Ledger.onInk)
            } else {
                Image(systemName: "checkmark")
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundStyle(Ledger.onInk)
            }
        }
        .tint(Ledger.ink)
        .disabled(isLogging)
        .accessibilityLabel(label)
    }
}

extension WatchConnectivityManager.LogOutcome {
    /// Distinct haptics, so a queued log never feels like one that landed.
    var haptic: WKHapticType {
        switch self {
        case .confirmed: .success
        case .queued: .notification
        case .failed: .failure
        }
    }
}

/// Shown in a logger that stays open after the write failed, so the user can
/// try again instead of guessing from a haptic.
struct LogFailedText: View {
    let strings: WatchStrings

    var body: some View {
        Text(strings.logFailed)
            .ledgerType(WatchType.label)
            .foregroundStyle(Ledger.destructive)
            .multilineTextAlignment(.center)
            .frame(maxWidth: .infinity)
    }
}

/// Logs still waiting for the iPhone, and any the system gave up delivering —
/// a queued log isn't on the glance yet, and saying nothing would read as if
/// it had been lost or had landed. Tapping the failure line dismisses it.
/// Renders nothing when there are none.
struct PendingLogsLabel: View {
    @Environment(WatchConnectivityManager.self) private var connectivity

    private var strings: WatchStrings {
        connectivity.state.strings
    }

    var body: some View {
        VStack(spacing: 2) {
            if connectivity.pendingLogs > 0 {
                Text(strings.pendingLogs(connectivity.pendingLogs))
                    .foregroundStyle(Ledger.secondary)
            }
            if connectivity.failedLogs > 0 {
                Button {
                    connectivity.dismissFailedLogs()
                } label: {
                    Text(strings.failedLogs(connectivity.failedLogs))
                        .foregroundStyle(Ledger.destructive)
                }
                .buttonStyle(.plain)
            }
        }
        .ledgerType(WatchType.label)
        .multilineTextAlignment(.center)
        .lineLimit(2)
        .minimumScaleFactor(0.7)
        .frame(maxWidth: .infinity)
    }
}
