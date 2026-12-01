import SwiftUI

/// The calorie figure for the amount being logged, with the recipe's photo
/// beside it, then the macro split and columns.
struct LogRecipeHeadline: View {
    let recipe: Recipe
    let servings: Double
    let caption: String

    @ScaledMetric(relativeTo: .title) private var imageSize: CGFloat = 56

    private var protein: Double { (recipe.proteinPerServing ?? 0) * servings }
    private var carbs: Double { (recipe.carbsPerServing ?? 0) * servings }
    private var fat: Double { (recipe.fatPerServing ?? 0) * servings }
    private var fiber: Double { (recipe.fiberPerServing ?? 0) * servings }

    private var split: (Int, Int, Int) {
        LedgerSplitBar.macroPercents(protein: protein, carbs: carbs, fat: fat)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack(alignment: .top, spacing: 12) {
                LedgerHeroNumber(
                    value: MacroFormat.kcal((recipe.caloriesPerServing ?? 0) * servings),
                    unit: "kcal",
                    type: .figure,
                    leadingCaption: caption
                )
                .frame(maxWidth: .infinity, alignment: .leading)
                if recipe.imageUrl != nil {
                    FoodImageView(imageUrl: recipe.imageUrl)
                        .frame(width: imageSize, height: imageSize)
                        .clipShape(RoundedRectangle(cornerRadius: Ledger.Radius.control, style: .continuous))
                        .accessibilityHidden(true)
                }
            }
            VStack(alignment: .leading, spacing: 10) {
                LedgerSplitBar(
                    segments: LedgerSplitBar.macros(protein: protein, carbs: carbs, fat: fat),
                    accessibilityLabel: L10n.ledgerCalorieSplit(protein: split.0, carbs: split.1, fat: split.2)
                )
                LedgerMacroColumns(columns: [
                    LedgerMacroColumn(id: "protein", label: L10n.protein, value: MacroFormat.nutrient(protein), suffix: " g"),
                    LedgerMacroColumn(id: "carbs", label: L10n.carbs, value: MacroFormat.nutrient(carbs), suffix: " g"),
                    LedgerMacroColumn(id: "fat", label: L10n.fat, value: MacroFormat.nutrient(fat), suffix: " g"),
                    LedgerMacroColumn(id: "fiber", label: L10n.fiber, value: MacroFormat.nutrient(fiber), suffix: " g"),
                ], spacing: 2)
            }
        }
    }
}

/// Servings or, for a recipe with a cooked weight, grams eaten.
struct LogRecipeAmountGroup: View {
    let hasWeight: Bool
    @Binding var logByWeight: Bool
    @Binding var servings: Double
    @Binding var gramsText: String

    var body: some View {
        LedgerFormSection(L10n.amount) {
            if hasWeight {
                LedgerSegmentedRange(
                    selection: $logByWeight,
                    options: [false, true],
                    label: { $0 ? L10n.logByWeight : L10n.logByServings },
                    accessibilityLabel: L10n.amount,
                    isNumeric: false
                )
                .padding(.top, 14)
                .padding(.bottom, 6)
            }
            if logByWeight, hasWeight {
                LedgerFieldRow(L10n.gramsEaten, suffix: "g", fieldWidth: 112) {
                    TextField("0", text: $gramsText)
                        .keyboardType(.decimalPad)
                }
            } else {
                LedgerFormRow(L10n.servings) {
                    ServingsField(servings: $servings, height: Ledger.Metric.controlHeight)
                }
            }
        }
    }
}

/// Meal, day and time of the entry.
struct LogRecipeWhenGroup: View {
    @Binding var mealType: String
    let mealTypes: [String]
    @Binding var date: Date
    @Binding var eatenTime: Date

    var body: some View {
        LedgerFormSection(L10n.ledgerRecipesWhen) {
            LedgerChoiceRow(L10n.meal, selection: $mealType, options: mealTypes) { L10n.mealName($0) }
            LedgerDateRow(L10n.date, selection: $date)
            LedgerTimeRow(L10n.time, selection: $eatenTime)
        }
    }
}

/// An optional note on the entry, in an outlined field.
struct LogRecipeNotesGroup: View {
    @Binding var notes: String

    var body: some View {
        LedgerTextAreaSection(L10n.notes, text: $notes)
    }
}
