import SwiftUI

/// Quick-log list: favorites and recents synced from the phone, as ledger rows.
/// Tapping a row opens the serving adjuster. A toolbar mic offers voice logging
/// when it's actually usable — watchOS 27+, Private Cloud Compute available, and
/// the phone's "AI Estimation" setting left on (see `WatchMealEstimator`).
struct LogListView: View {
    @Environment(WatchConnectivityManager.self) private var connectivity
    @Environment(WatchMealEstimator.self) private var mealEstimator

    @State private var isVoiceLogging = Self.seededVoiceLog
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

    private static var seededVoiceLog: Bool {
        #if DEBUG
        WatchScreenshotSeed.isRequested && WatchScreenshotSeed.screen == .voiceConfirm
        #else
        false
        #endif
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
                VoiceMealLogView()
            }
        }
        .onAppear(perform: openSeededScreen)
    }

    /// Store screenshots: open the serving adjuster of the first favorite.
    private func openSeededScreen() {
        #if DEBUG
        if WatchScreenshotSeed.isRequested, WatchScreenshotSeed.screen == .logDetail, seededFood == nil {
            seededFood = favorites.first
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
