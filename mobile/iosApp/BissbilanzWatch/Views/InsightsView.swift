import SwiftUI

/// Insights tab: today's headline on a single screen (no scroll), with a second
/// vertical page breaking the day down by meal. Values are read from the synced
/// state and zeroed automatically on a later day.
struct InsightsView: View {
    @Environment(WatchConnectivityManager.self) private var connectivity

    private var state: WatchState {
        connectivity.state.resetIfStale(on: Date())
    }

    private var strings: WatchStrings {
        state.strings
    }

    private enum Page: Hashable {
        case headline
        case meals
    }

    @State private var page: Page = Self.initialPage

    private static var initialPage: Page {
        #if DEBUG
        WatchScreenshotSeed.isRequested && WatchScreenshotSeed.screen == .meals ? .meals : .headline
        #else
        .headline
        #endif
    }

    var body: some View {
        TabView(selection: $page) {
            WatchTodayHeadline(snapshot: state.snapshot, strings: strings)
                .watchLedgerBackground()
                .tag(Page.headline)
            WatchMealBreakdown(
                snapshot: state.snapshot,
                strings: strings,
                hasReceivedState: connectivity.hasReceivedState
            )
            .watchLedgerBackground()
            .tag(Page.meals)
        }
        .tabViewStyle(.verticalPage)
        .navigationTitle(strings.today)
    }
}

/// Today's headline as on the phone: the calories left in the accent (or by how
/// much the goal is exceeded, in the destructive colour) over a 6-high bar of
/// what is eaten and "1640 / 2200 kcal", then the four macros as label, value
/// and a thin bar in the macro colour. Sized to fit the smallest watch without
/// scrolling.
private struct WatchTodayHeadline: View {
    let snapshot: WidgetSnapshot
    let strings: WatchStrings

    private var calories: WatchCaloriesLeft {
        WatchCaloriesLeft(snapshot)
    }

    var body: some View {
        VStack(spacing: 0) {
            Text(calories.figure(strings))
                .ledgerType(WatchType.hero)
                .foregroundStyle(calories.color)
                .lineLimit(1)
                .minimumScaleFactor(0.6)
                // Geist's line box is 1.3 em tall around its digits; trim it.
                .padding(.vertical, -WatchType.hero.size * 0.14)
            Text(calories.unit(strings))
                .ledgerType(WatchType.unit)
                .foregroundStyle(Ledger.ink)
                .lineLimit(1)
                .padding(.top, 2)
            LedgerBar(value: calories.progress, tint: calories.color, height: 6)
                .padding(.top, 8)
            Text(strings.calorieProgress(calories.eaten, calories.goal))
                .ledgerType(WatchType.meta)
                .foregroundStyle(Ledger.secondary)
                .lineLimit(1)
                .minimumScaleFactor(0.8)
                .padding(.top, 5)
            WatchMacroColumns(columns: WatchMacroColumns.today(snapshot, strings: strings), strings: strings)
                .padding(.top, 10)
        }
        .padding(.horizontal, 6)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .accessibilityElement(children: .contain)
    }
}

/// Where today's calories went, meal by meal, as ledger rows.
private struct WatchMealBreakdown: View {
    let snapshot: WidgetSnapshot
    let strings: WatchStrings
    let hasReceivedState: Bool

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 0) {
                HStack(alignment: .firstTextBaseline) {
                    WatchEyebrow(text: strings.byMeal)
                    Text(strings.kcal)
                        .ledgerType(WatchType.meta)
                        .foregroundStyle(Ledger.secondary)
                }
                .padding(.bottom, 4)
                if snapshot.meals.isEmpty {
                    Text(hasReceivedState ? strings.nothingLogged : strings.noData)
                        .ledgerType(WatchType.label)
                        .foregroundStyle(Ledger.secondary)
                        .padding(.top, 8)
                } else {
                    ForEach(snapshot.meals, id: \.mealType) { meal in
                        WatchValueRow(label: strings.mealName(meal.mealType), value: strings.integer(meal.calories))
                    }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, WatchType.pageInset)
        }
    }
}
