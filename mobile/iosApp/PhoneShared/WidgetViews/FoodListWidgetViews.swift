import AppIntents
import SwiftUI
import WidgetKit

/// Up to six foods as ledger rows in two columns, hairlines between. Shared by
/// the Favorites and Quick Add widgets. Always three row slots sharing the
/// widget's height, so a short list keeps the rhythm of a full one.
private struct FoodRowsGrid<Cell: View>: View {
    let count: Int
    let columns: Int
    let tone: WidgetTone
    @ViewBuilder let cell: (Int) -> Cell

    /// Two-line rows: a 13 name over an 11 mono line.
    static var rowSlots: Int {
        3
    }

    private var filledRows: Int {
        min((count + columns - 1) / columns, Self.rowSlots)
    }

    var body: some View {
        VStack(spacing: 0) {
            ForEach(0 ..< Self.rowSlots, id: \.self) { row in
                HStack(spacing: 16) {
                    ForEach(0 ..< columns, id: \.self) { column in
                        let index = row * columns + column
                        Group {
                            if index < count {
                                cell(index)
                            } else {
                                Color.clear
                            }
                        }
                        .frame(maxWidth: .infinity, minHeight: 34, maxHeight: .infinity)
                        .overlay(alignment: .bottom) {
                            if row < filledRows - 1, index < count {
                                WidgetHairline(tone: tone)
                            }
                        }
                    }
                }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
    }
}

/// The Favorites widget: each row opens its food in the app, its accent "+"
/// logs one serving in place (`QuickAddFoodIntent`, run by the widget
/// extension). The two are siblings, never nested, so the system never has to
/// pick one tap target inside another.
struct FavoritesContent: View {
    let foods: [WidgetSnapshot.FavoriteFood]
    let strings: WidgetStrings
    let tone: WidgetTone

    private var shown: [WidgetSnapshot.FavoriteFood] {
        Array(foods.prefix(6))
    }

    var body: some View {
        if shown.isEmpty {
            WidgetMessage(text: strings.noFavorites, tone: tone)
        } else {
            FoodRowsGrid(count: shown.count, columns: 2, tone: tone) { index in
                FavoriteWidgetRow(food: shown[index], strings: strings, tone: tone)
            }
        }
    }
}

private struct FavoriteWidgetRow: View {
    let food: WidgetSnapshot.FavoriteFood
    let strings: WidgetStrings
    let tone: WidgetTone

    var body: some View {
        HStack(spacing: 2) {
            if let url = WidgetDeepLink.favorite(food) {
                Link(destination: url) {
                    WidgetFoodLabel(food: food, strings: strings, tone: tone, showsThumbnail: true)
                }
            } else {
                WidgetFoodLabel(food: food, strings: strings, tone: tone, showsThumbnail: true)
            }
            Button(intent: QuickAddFoodIntent(foodId: food.id, foodName: food.name)) {
                WidgetPlusGlyph(tone: tone)
            }
            .buttonStyle(.plain)
            .accessibilityLabel(strings.addFood(food.name))
        }
    }
}

/// The Quick Add widget: every row is the log action (`QuickAddFoodIntent`),
/// one column on the small widget and two on the medium one. Plain rows
/// without photos, the accent "+" at the end.
struct QuickAddContent: View {
    let foods: [WidgetSnapshot.FavoriteFood]
    let mealType: MealTypeAppEnum?
    let family: WidgetFamily
    let strings: WidgetStrings
    let tone: WidgetTone

    private var columns: Int {
        family == .systemSmall ? 1 : 2
    }

    private var shown: [WidgetSnapshot.FavoriteFood] {
        Array(foods.prefix(columns * 3))
    }

    var body: some View {
        if shown.isEmpty {
            WidgetMessage(text: strings.noFavorites, tone: tone)
        } else {
            FoodRowsGrid(count: shown.count, columns: columns, tone: tone) { index in
                QuickAddWidgetRow(food: shown[index], mealType: mealType, strings: strings, tone: tone)
            }
        }
    }
}

private struct QuickAddWidgetRow: View {
    let food: WidgetSnapshot.FavoriteFood
    let mealType: MealTypeAppEnum?
    let strings: WidgetStrings
    let tone: WidgetTone

    var body: some View {
        Button(intent: QuickAddFoodIntent(foodId: food.id, foodName: food.name, meal: mealType)) {
            HStack(spacing: 2) {
                WidgetFoodLabel(food: food, strings: strings, tone: tone)
                WidgetPlusGlyph(tone: tone)
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(strings.addFood(food.name))
    }
}
