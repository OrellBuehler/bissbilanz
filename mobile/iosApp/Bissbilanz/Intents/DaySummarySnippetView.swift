import Foundation
import SwiftUI

/// The card shown under Siri's spoken answer for a single day.
///
/// Self-contained on purpose: a snippet is rendered outside the app's view
/// hierarchy, so it reads nothing from the environment and pulls every value
/// off the entity it was handed. Ledger type: values in Geist Mono, colour
/// only on the thin bars.
struct DaySummarySnippetView: View {
    let summary: DaySummaryEntity

    private var locale: Locale {
        DaySummaryFormat.locale
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(DaySummaryFormat.longDate(summary.date, locale: locale))
                .ledgerType(.bodyStrong)
                .foregroundStyle(Ledger.ink)

            HStack(alignment: .top, spacing: 14) {
                macro(label: "Cal", value: summary.calories, goal: summary.calorieGoal, color: Ledger.accent)
                macro(label: "P", value: summary.protein, goal: summary.proteinGoal, color: Ledger.protein)
                macro(label: "C", value: summary.carbs, goal: summary.carbGoal, color: Ledger.carbs)
                macro(label: "F", value: summary.fat, goal: summary.fatGoal, color: Ledger.fat)
            }

            if let remaining = summary.remainingCalories {
                let value = DaySummaryFormat.number(abs(remaining), locale: locale)
                Text(remaining >= 0 ? L10n.intentCaloriesLeft(value) : L10n.intentCaloriesOver(value))
                    .ledgerType(.label)
                    .foregroundStyle(remaining >= 0 ? Ledger.secondary : Ledger.destructive)
            }

            if summary.isFastingDay {
                Text(L10n.fastingDay)
                    .ledgerType(.label)
                    .foregroundStyle(Ledger.secondary)
            }
        }
        .padding()
    }

    private func macro(label: String, value: Double, goal: Double?, color: Color) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(label)
                .ledgerType(.caption)
                .foregroundStyle(Ledger.secondary)
            HStack(alignment: .firstTextBaseline, spacing: 0) {
                Text(DaySummaryFormat.number(value, locale: locale))
                    .ledgerType(.rowValueStrong)
                    .foregroundStyle(Ledger.ink)
                if let goal {
                    Text("/\(DaySummaryFormat.number(goal, locale: locale))")
                        .ledgerType(.valueSuffix)
                        .foregroundStyle(Ledger.secondary)
                }
            }
            .lineLimit(1)
            .minimumScaleFactor(0.7)
            if let goal {
                LedgerBar(value: goal > 0 ? value / goal : 0, tint: color, height: 4)
                    .padding(.top, 2)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}
