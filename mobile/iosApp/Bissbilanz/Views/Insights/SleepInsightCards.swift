import shared
import SwiftUI

// The Sleep tab's four sections, mirroring `ui/components/insights/` on Android.
//
// `FoodSleepResult` is the one analytics result with no confidence level and no
// sample size, so its section gates on having any food impacts at all.

struct FoodSleepCard: View {
    let result: FoodSleepResult?
    let rangeDays: Int

    var body: some View {
        InsightCardView(title: L10n.insightsFoodSleepTitle, sectionId: "food_sleep") {
            if let result, !result.foodImpacts.isEmpty {
                FoodSleepBody(result: result)
            } else {
                InsightEmptyState(message: L10n.insightsNeedsLateFoodNights)
            }
            InsightBasisNote(kind: .foodSleep, rangeDays: rangeDays)
        }
    }
}

/// The average sleep quality on its 0…10 scale, then the late foods that went
/// with clearly better or worse nights, each with the difference in quality
/// and the nights it rests on.
private struct FoodSleepBody: View {
    let result: FoodSleepResult

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            InsightHeadline(value: result.overallAvgQuality.rounded1, caption: L10n.insightsOverallAvgQuality)
            InsightSleepQualityScale(quality: result.overallAvgQuality)
            VStack(alignment: .leading, spacing: 0) {
                ForEach(result.foodImpacts.prefix(5), id: \.foodId) { impact in
                    LedgerRow(
                        label: impact.foodName,
                        suffix: L10n.ledgerInsightNights(Int(impact.occurrences)),
                        value: impact.delta.ledgerSigned(decimals: 1),
                        valueColor: impact.delta >= 0 ? Ledger.positive : Ledger.destructive,
                        minHeight: Ledger.Metric.compactRowHeight
                    )
                    .accessibilityHint(impact.delta >= 0 ? L10n.insightsBetterSleep : L10n.insightsWorseSleep)
                }
            }
            .ledgerHidingLastDivider()
            .padding(.top, 4)
        }
    }
}

struct NutrientSleepCard: View {
    let correlations: [NutrientCorrelation]
    let rangeDays: Int

    private var ranked: [NutrientCorrelation] {
        correlations
            .filter { $0.correlation.confidence != .insufficient }
            .sorted { abs($0.correlation.r) > abs($1.correlation.r) }
    }

    var body: some View {
        let strongestFirst = ranked
        InsightCardView(
            title: L10n.insightsNutrientSleepTitle,
            sectionId: "nutrient_sleep",
            status: strongestFirst.first.map { insightCorrelationStrength($0.correlation.r) }
        ) {
            if strongestFirst.isEmpty {
                InsightEmptyState(message: L10n.insightsNeedsFoodSleepDays7)
            } else {
                // A plus means more of it went with better sleep.
                InsightCorrelationLedger(correlations: strongestFirst) { L10n.ledgerInsightCorrelationWithSleep($0) }
            }
            InsightBasisNote(kind: .nutrientSleep, rangeDays: rangeDays)
        }
    }
}

struct PreSleepWindowCard: View {
    let summary: MealTimingSummary?

    var body: some View {
        InsightCardView(title: L10n.insightsPreSleepWindowTitle, sectionId: "pre_sleep_window") {
            if let summary, !summary.dailyWindows.isEmpty {
                PreSleepWindowBody(summary: summary)
            } else {
                InsightEmptyState(message: L10n.insightsNeedsTimedFoodEntries)
            }
        }
    }
}

/// The average time of the last meal as the figure, then the first meal, the
/// eating window and how often a meal came late at night.
private struct PreSleepWindowBody: View {
    let summary: MealTimingSummary

    private var lateNightTint: Color {
        switch summary.lateNightFrequency {
        case ..<20: Ledger.positive
        case ...40: Ledger.warning
        default: Ledger.destructive
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            InsightHeadline(value: summary.avgLastMealTime, caption: L10n.insightsLastMeal)
            VStack(alignment: .leading, spacing: 0) {
                InsightRow(label: L10n.insightsFirstMeal, value: summary.avgFirstMealTime)
                InsightRow(
                    label: L10n.insightsEatingWindow,
                    value: L10n.ledgerInsightHours((summary.avgWindowMinutes / 60).rounded1)
                )
                LedgerRow(
                    label: L10n.insightsLateNightEating,
                    suffix: L10n.ledgerInsightOfDays,
                    value: "\(summary.lateNightFrequency.rounded0)%",
                    valueColor: lateNightTint,
                    minHeight: Ledger.Metric.compactRowHeight,
                    valueType: .rowValueStrong
                )
            }
            .ledgerHidingLastDivider()
        }
    }
}

struct CaffeineSleepCard: View {
    let result: CaffeineSleepResult?
    let rangeDays: Int

    var body: some View {
        InsightCardView(title: L10n.insightsCaffeineSleepTitle, sectionId: "caffeine_sleep") {
            if let result, result.confidence != .insufficient {
                CaffeineSleepBody(result: result)
            } else {
                InsightEmptyState(message: L10n.insightsNeedsCaffeineNights7)
            }
            InsightBasisNote(kind: .caffeineSleep, rangeDays: rangeDays)
        }
        .insightScrollAnchor("caffeine_sleep")
    }
}

/// The personal caffeine cut-off as the figure (or a note when none shows),
/// then the average sleep quality after caffeine at each hour as a bar on the
/// 0…10 scale.
private struct CaffeineSleepBody: View {
    let result: CaffeineSleepResult

    private static func clock(_ hour: Int) -> String {
        String(format: "%02d:00", hour)
    }

    private static func tint(_ quality: Double) -> Color {
        switch quality {
        case 7...: Ledger.positive
        case 5...: Ledger.warning
        default: Ledger.destructive
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            if let cutoff = result.estimatedCutoffHour.map({ Int(truncating: $0) }) {
                InsightHeadline(value: Self.clock(cutoff), caption: L10n.ledgerInsightCaffeineCutoff)
            } else {
                InsightEmptyState(message: L10n.insightsCaffeineNoCutoff)
            }
            if !result.hourlyImpact.isEmpty {
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(result.hourlyImpact.prefix(8), id: \.hour) { impact in
                        InsightBarRow(
                            label: Self.clock(Int(impact.hour)),
                            value: impact.avgQuality.rounded1,
                            progress: impact.avgQuality / 10,
                            valueColor: Self.tint(impact.avgQuality),
                            labelType: .rowValueLarge
                        )
                    }
                }
                .ledgerHidingLastDivider()
            }
        }
    }
}
