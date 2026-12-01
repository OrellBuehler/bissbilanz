import SwiftUI
import WidgetKit

/// Today on the Home Screen: the day as eyebrow, calories left with its bar and
/// captions, the macro columns, calories per meal as ledger rows and a solid ink
/// "Log food". The large widget is between 324 and 382 points tall depending on
/// the phone, so the first of a few layouts that fits is drawn: fewer meal rows
/// and no captions on a short one.
struct DayOverviewContent: View {
    let snapshot: WidgetSnapshot
    let tone: WidgetTone
    /// The iPad's extra-large portrait canvas: a bigger figure and every meal.
    var expanded = false

    var body: some View {
        if expanded {
            DayOverviewLayout(
                snapshot: snapshot,
                tone: tone,
                figureType: LedgerType(face: .monoMedium, size: 64, tracking: -3, relativeTo: .largeTitle),
                captions: .eatenGoal,
                mealLimit: 12
            )
        } else {
            ViewThatFits(in: .vertical) {
                DayOverviewLayout(snapshot: snapshot, tone: tone, captions: .eatenGoal, mealLimit: 5)
                DayOverviewLayout(snapshot: snapshot, tone: tone, captions: .eatenGoal, mealLimit: 4)
                DayOverviewLayout(snapshot: snapshot, tone: tone, captions: .none, mealLimit: 4)
                DayOverviewLayout(snapshot: snapshot, tone: tone, captions: .none, mealLimit: 3)
                DayOverviewLayout(snapshot: snapshot, tone: tone, captions: .none, mealLimit: 2)
            }
        }
    }
}

struct DayOverviewMeal: Identifiable {
    let key: String
    let calories: Double

    var id: String {
        key
    }

    /// The four standard meals always show (at zero when nothing is logged),
    /// custom meal types with entries after them, sorted by name.
    static func rows(_ snapshot: WidgetSnapshot) -> [DayOverviewMeal] {
        let standardMeals = ["breakfast", "lunch", "dinner", "snacks"]
        let byType = Dictionary(snapshot.meals.map { ($0.mealType.lowercased(), $0.calories) }, uniquingKeysWith: +)
        let original = Dictionary(snapshot.meals.map { ($0.mealType.lowercased(), $0.mealType) }, uniquingKeysWith: { first, _ in first })
        let standard = standardMeals.map { DayOverviewMeal(key: $0, calories: byType[$0] ?? 0) }
        let custom = byType.keys
            .filter { !standardMeals.contains($0) && $0 != "snack" }
            .sorted()
            .map { DayOverviewMeal(key: original[$0] ?? $0, calories: byType[$0] ?? 0) }
        let snack = byType["snack"].map { calories in
            standard.map { $0.key == "snacks" ? DayOverviewMeal(key: "snacks", calories: $0.calories + calories) : $0 }
        }
        return (snack ?? standard) + custom
    }

    /// At most `limit` rows, in their order: meals with calories go first when
    /// not all fit, so a dropped row is an empty one.
    static func visible(_ rows: [DayOverviewMeal], limit: Int) -> [DayOverviewMeal] {
        guard rows.count > limit else { return rows }
        let kept = rows.indices
            .sorted { lhs, rhs in
                let lhsEmpty = rows[lhs].calories <= 0
                let rhsEmpty = rows[rhs].calories <= 0
                return lhsEmpty == rhsEmpty ? lhs < rhs : !lhsEmpty
            }
            .prefix(limit)
            .sorted()
        return kept.map { rows[$0] }
    }
}

private struct DayOverviewLayout: View {
    let snapshot: WidgetSnapshot
    let tone: WidgetTone
    var figureType: LedgerType = WidgetType.heroLarge
    let captions: WidgetCaptions
    let mealLimit: Int

    private var strings: WidgetStrings {
        snapshot.strings
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            if let day = strings.headerDay(fromIso: snapshot.date) {
                WidgetEyebrow(text: day, tone: tone)
                    .padding(.bottom, 4)
            }
            WidgetCaloriesHero(snapshot: snapshot, tone: tone, figureType: figureType, captions: captions)
            WidgetMacroColumns(columns: WidgetMacroColumns.macros(snapshot), tone: tone)
                .padding(.top, 14)
            DayOverviewMealRows(
                meals: DayOverviewMeal.visible(DayOverviewMeal.rows(snapshot), limit: mealLimit),
                strings: strings,
                tone: tone
            )
            .padding(.top, 12)
            Spacer(minLength: 8)
            DayOverviewLogFood(strings: strings, tone: tone)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }
}

/// Calories per meal as ledger rows: the meal on the left, its calories in mono
/// on the right, a hairline above the first and below each.
private struct DayOverviewMealRows: View {
    let meals: [DayOverviewMeal]
    let strings: WidgetStrings
    let tone: WidgetTone

    var body: some View {
        VStack(spacing: 0) {
            WidgetHairline(tone: tone)
            ForEach(meals) { meal in
                HStack(alignment: .firstTextBaseline, spacing: 8) {
                    Text(strings.mealName(meal.key))
                        .ledgerType(WidgetType.row)
                        .foregroundStyle(meal.calories > 0 ? tone.ink : tone.secondary)
                        .lineLimit(1)
                    Spacer(minLength: 0)
                    Text(meal.calories > 0 ? strings.integer(meal.calories) : "–")
                        .ledgerType(WidgetType.rowValue)
                        .foregroundStyle(tone.secondary)
                        .lineLimit(1)
                }
                .padding(.vertical, 4)
                .overlay(alignment: .bottom) {
                    WidgetHairline(tone: tone)
                }
                .accessibilityElement(children: .combine)
            }
        }
    }
}

/// The solid ink "Log food" button: opens the app's food log.
private struct DayOverviewLogFood: View {
    let strings: WidgetStrings
    let tone: WidgetTone

    var body: some View {
        if let url = WidgetDeepLink.logFood {
            Link(destination: url) {
                WidgetInkButtonLabel(title: strings.logFood, tone: tone)
            }
        }
    }
}
