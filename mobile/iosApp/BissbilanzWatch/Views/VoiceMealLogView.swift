import SwiftUI
import WatchKit

/// Voice/text meal logging: a free-text description — tapping the `TextField`
/// brings up watchOS's own text-input sheet, Dictation first — is estimated on
/// Apple's Private Cloud Compute (`WatchMealEstimator`; watchOS has no
/// on-device model to try first), reviewed as one compact quick-log entry,
/// then sent to the phone through the existing `WatchLogRequest` path (queued
/// like the other watch loggers). `LogListView`'s toolbar mic hides this entry
/// point below watchOS 27 or when the model isn't available, so this view is
/// only ever reached when `WatchMealEstimator.availability == .available`.
struct VoiceMealLogView: View {
    @Environment(WatchMealEstimator.self) private var estimator
    @Environment(WatchConnectivityManager.self) private var connectivity
    @Environment(\.dismiss) private var dismiss

    @State private var description = ""
    @State private var isEstimating = false
    @State private var errorMessage: String?
    @State private var estimate: WatchMealEstimate?

    private var strings: WatchStrings {
        connectivity.state.strings
    }

    private var trimmedDescription: String {
        description.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// Store screenshots: open on the review of an invented estimate.
    private static var seededEstimate: WatchMealEstimate? {
        #if DEBUG
        guard WatchScreenshotSeed.isRequested, WatchScreenshotSeed.screen == .voiceConfirm else { return nil }
        return WatchScreenshotSeed.estimate
        #else
        nil
        #endif
    }

    var body: some View {
        ScrollView {
            VStack(spacing: 10) {
                TextField(strings.voiceLogPlaceholder, text: $description, axis: .vertical)
                    .textFieldStyle(.plain)
                    .ledgerType(WatchType.body)
                    .foregroundStyle(Ledger.ink)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 10)
                    .frame(minHeight: Ledger.Metric.controlHeight)
                    .overlay {
                        RoundedRectangle(cornerRadius: Ledger.Radius.control, style: .continuous)
                            .strokeBorder(Ledger.ink, lineWidth: Ledger.Metric.rule)
                    }

                Button {
                    Task { await runEstimate() }
                } label: {
                    if isEstimating {
                        HStack(spacing: 6) {
                            ProgressView()
                                .tint(Ledger.onInk)
                                .frame(width: 18, height: 18)
                            Text(strings.voiceLogEstimating)
                        }
                    } else {
                        Text(strings.voiceLogEstimate)
                    }
                }
                .buttonStyle(WatchLedgerButtonStyle())
                .disabled(trimmedDescription.isEmpty || isEstimating)
            }
        }
        .navigationTitle(strings.voiceLogTitle)
        .navigationDestination(isPresented: .init(
            get: { estimate != nil },
            set: { if !$0 { estimate = nil } }
        )) {
            if let estimate {
                // Logging closes this whole sheet (via the callback), not just
                // the pushed confirm screen — `VoiceMealConfirmView` has no
                // `dismiss` of its own, since its own would only pop back to
                // this text-entry screen (mirrors `AIMealSheet`/`AIMealReviewView`
                // on the phone).
                VoiceMealConfirmView(estimate: estimate, onLogged: { dismiss() })
            }
        }
        .alert(
            strings.voiceLogFailed,
            isPresented: .init(get: { errorMessage != nil }, set: { if !$0 { errorMessage = nil } })
        ) {
            Button(strings.ok, role: .cancel) {}
        } message: {
            if let errorMessage { Text(errorMessage) }
        }
        .task {
            // Store screenshots: push the review of an invented estimate once
            // the sheet is up.
            guard let seeded = Self.seededEstimate, estimate == nil else { return }
            try? await Task.sleep(for: .seconds(1))
            estimate = seeded
        }
    }

    private func runEstimate() async {
        isEstimating = true
        errorMessage = nil
        do {
            estimate = try await estimator.estimate(description: trimmedDescription)
        } catch let error as WatchMealEstimatorError {
            errorMessage = error.localizedMessage(strings)
        } catch {
            errorMessage = error.localizedDescription
        }
        isEstimating = false
    }
}

/// Compact confirmation: the name, the calories in Geist Mono in the accent and
/// the four macros, plus the meal the entry goes to, before it is relayed to
/// the phone as a quick-log `WatchLogRequest`.
private struct VoiceMealConfirmView: View {
    @Environment(WatchConnectivityManager.self) private var connectivity

    let estimate: WatchMealEstimate
    let onLogged: () -> Void

    @State private var mealType: String
    @State private var isLogging = false

    init(estimate: WatchMealEstimate, onLogged: @escaping () -> Void) {
        self.estimate = estimate
        self.onLogged = onLogged
        _mealType = State(initialValue: Self.defaultMealForNow())
    }

    private var strings: WatchStrings {
        connectivity.state.strings
    }

    private var mealTypes: [String] {
        connectivity.state.mealTypes
    }

    private var macros: [WatchMacroColumns.Column] {
        [
            .init(id: "protein", label: strings.proteinShort, value: estimate.protein, goal: nil, tint: Ledger.protein),
            .init(id: "carbs", label: strings.carbsShort, value: estimate.carbs, goal: nil, tint: Ledger.carbs),
            .init(id: "fat", label: strings.fatShort, value: estimate.fat, goal: nil, tint: Ledger.fat),
            .init(id: "fiber", label: strings.fiberShort, value: estimate.fiber, goal: nil, tint: Ledger.fiber),
        ]
    }

    var body: some View {
        ScrollView {
            VStack(spacing: 10) {
                Text(estimate.name)
                    .ledgerType(WatchType.title)
                    .foregroundStyle(Ledger.ink)
                    .multilineTextAlignment(.center)
                    .lineLimit(2)
                    .frame(maxWidth: .infinity)

                HStack(alignment: .firstTextBaseline, spacing: 4) {
                    Text(strings.integer(estimate.calories))
                        .ledgerType(WatchType.figure)
                        .foregroundStyle(Ledger.accent)
                        .lineLimit(1)
                        .minimumScaleFactor(0.6)
                    Text(strings.kcal)
                        .ledgerType(WatchType.unit)
                        .foregroundStyle(Ledger.ink)
                }
                .accessibilityElement(children: .combine)

                WatchMacroColumns(columns: macros, strings: strings, unit: " g")

                WatchMealPickerLink(selection: $mealType, mealTypes: mealTypes, strings: strings)
                    .padding(.top, 4)
            }
            .padding(.vertical, 4)
        }
        .navigationTitle(strings.log)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                ConfirmButton(isLogging: isLogging, label: strings.log, action: log)
            }
        }
        .onAppear {
            // Fall back to a valid meal if the time-of-day default isn't offered.
            if !mealTypes.contains(mealType), let first = mealTypes.first {
                mealType = first
            }
        }
    }

    private func log() {
        isLogging = true
        let request = WatchLogRequest(
            mealType: mealType,
            servings: 1,
            date: WidgetSnapshotStore.isoDateString(from: Date()),
            quickName: estimate.name,
            quickCalories: estimate.calories,
            quickProtein: estimate.protein,
            quickCarbs: estimate.carbs,
            quickFat: estimate.fat,
            quickFiber: estimate.fiber,
            requestId: UUID().uuidString
        )
        Task {
            let outcome = await connectivity.log(request)
            isLogging = false
            switch outcome {
            case .confirmed, .queued:
                WKInterfaceDevice.current().play(.success)
                onLogged()
            case .failed:
                WKInterfaceDevice.current().play(.failure)
            }
        }
    }

    /// Time-of-day meal default, matching `LogDetailView`'s heuristic.
    private static func defaultMealForNow() -> String {
        switch Calendar.current.component(.hour, from: Date()) {
        case 5 ..< 11: "Breakfast"
        case 11 ..< 14: "Lunch"
        case 14 ..< 17: "Snacks"
        default: "Dinner"
        }
    }
}
