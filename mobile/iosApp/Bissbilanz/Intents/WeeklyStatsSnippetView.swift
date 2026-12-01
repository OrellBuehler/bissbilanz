import Foundation
import SwiftUI

/// The card shown under Siri's spoken answer for the last seven days: the daily
/// averages over the days that were actually logged, plus how many that was.
/// Ledger type: values in Geist Mono, labels secondary.
struct WeeklyStatsSnippetView: View {
    let stats: WeeklyNutritionStats

    private var locale: Locale {
        DaySummaryFormat.locale
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(L10n.intentWeekAverage)
                .ledgerType(.bodyStrong)
                .foregroundStyle(Ledger.ink)

            HStack(alignment: .top, spacing: 14) {
                macro(label: "Cal", value: stats.averageCalories)
                macro(label: "P", value: stats.averageProtein)
                macro(label: "C", value: stats.averageCarbs)
                macro(label: "F", value: stats.averageFat)
            }

            Text("\(L10n.intentWeekDaysLogged): \(stats.daysLogged)/7")
                .ledgerType(.label)
                .foregroundStyle(Ledger.secondary)
        }
        .padding()
    }

    private func macro(label: String, value: Double) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(label)
                .ledgerType(.caption)
                .foregroundStyle(Ledger.secondary)
            Text(DaySummaryFormat.number(value, locale: locale))
                .ledgerType(.rowValueStrong)
                .foregroundStyle(Ledger.ink)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}
