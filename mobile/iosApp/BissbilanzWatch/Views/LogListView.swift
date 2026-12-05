import SwiftUI

/// Quick-log list: favorites and recents synced from the phone, as ledger rows.
/// Tapping a row opens the serving adjuster. A toolbar mic offers voice logging
/// when it's actually usable — watchOS 27+, Private Cloud Compute available, and
/// the phone's "AI Estimation" setting left on (see `WatchMealEstimator`). The
/// quick-log complication sets `opensVoiceLog`, which opens the voice log under
/// the same conditions and leaves the list in front otherwise.
struct LogListView: View {
    @Environment(WatchConnectivityManager.self) private var connectivity
    @Environment(WatchMealEstimator.self) private var mealEstimator

    @Binding var opensVoiceLog: Bool

    @State private var isVoiceLogging = false
    @State private var seededFood: WatchFoodRef?

    private var state: WatchState {
        connectivity.state
    }

    private var strings: WatchStrings {
        state.strings
    }

    private var favorites: [WatchFoodRef] {
        state.snapshot.favorites.map {
            WatchFoodRef(id: $0.id, name: $0.name, calories: $0.calories, isRecipe: $0.isRecipe ?? false)
        }
    }

    private var voiceLogAvailable: Bool {
        mealEstimator.availability == .available && (state.privateCloudComputeEnabled ?? true)
    }


    var body: some View {
        Group {
            if favorites.isEmpty, state.recents.isEmpty {
                WatchEmptyMessage(text: connectivity.hasReceivedState ? strings.noFavorites : strings.noData)
            } else {
                ScrollView {
                    VStack(alignment: .leading, spacing: 0) {
                        if connectivity.pendingLogs > 0 || connectivity.failedLogs > 0 {
                            PendingLogsLabel()
                                .padding(.bottom, 8)
                        }
                        if !favorites.isEmpty {
                            LogListSection(title: strings.favorites, foods: favorites, strings: strings)
                        }
                        if !state.recents.isEmpty {
                            LogListSection(title: strings.recents, foods: state.recents, strings: strings)
                                .padding(.top, favorites.isEmpty ? 0 : 14)
                        }
                    }
                    .padding(.horizontal, WatchType.pageInset)
                }
            }
        }
        .navigationTitle(strings.log)
        .navigationDestination(item: $seededFood) { food in
            LogDetailView(food: food)
        }
        .toolbar {
            if voiceLogAvailable {
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        isVoiceLogging = true
                    } label: {
                        Image(systemName: "mic")
                            .foregroundStyle(Ledger.ink)
                    }
                    .accessibilityLabel(strings.voiceLog)
                }
            }
        }
        .sheet(isPresented: $isVoiceLogging) {
            NavigationStack {
                #if DEBUG
                if WatchScreenshotSeed.isRequested, WatchScreenshotSeed.screen == .voiceConfirm {
                    // Store screenshots: the review of an invented estimate.
                    VoiceMealConfirmView(estimate: WatchScreenshotSeed.estimate, onLogged: {})
                        .watchLedgerSheetBackground()
                } else {
                    VoiceMealLogView()
                        .watchLedgerSheetBackground()
                }
                #else
                VoiceMealLogView()
                    .watchLedgerSheetBackground()
                #endif
            }
        }
        .onChange(of: opensVoiceLog, initial: true) { _, requested in
            guard requested else { return }
            opensVoiceLog = false
            if voiceLogAvailable {
                isVoiceLogging = true
            }
        }
        .task { await openSeededScreen() }
    }

    /// Store screenshots: open the serving adjuster of the first favorite, or
    /// the voice log, once the list is on screen.
    private func openSeededScreen() async {
        #if DEBUG
        guard WatchScreenshotSeed.isRequested else { return }
        switch WatchScreenshotSeed.screen {
        case .logDetail:
            try? await Task.sleep(for: .seconds(1))
            seededFood = favorites.first
        case .voice, .voiceConfirm:
            try? await Task.sleep(for: .seconds(1))
            isVoiceLogging = true
        default:
            break
        }
        #endif
    }
}

/// An eyebrow over the section's foods as ledger rows.
private struct LogListSection: View {
    let title: String
    let foods: [WatchFoodRef]
    let strings: WatchStrings

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            WatchEyebrow(text: title)
                .padding(.bottom, 2)
            ForEach(foods) { food in
                NavigationLink {
                    LogDetailView(food: food)
                } label: {
                    LogListRow(food: food, strings: strings)
                }
                .buttonStyle(.plain)
            }
        }
    }
}

/// The food's name in ink over its calories per serving in mono, hairline below.
private struct LogListRow: View {
    let food: WatchFoodRef
    let strings: WatchStrings

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(food.name)
                .ledgerType(WatchType.body)
                .foregroundStyle(Ledger.ink)
                .lineLimit(2)
                .multilineTextAlignment(.leading)
            Text("\(strings.integer(food.calories)) \(strings.kcal)")
                .ledgerType(WatchType.rowValue)
                .foregroundStyle(Ledger.secondary)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.vertical, 8)
        .contentShape(Rectangle())
        .overlay(alignment: .bottom) { WatchHairline() }
        .accessibilityElement(children: .combine)
    }
}
