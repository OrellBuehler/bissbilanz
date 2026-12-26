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

/// When to stop, as the figure: the personal cut-off that held up in the test,
/// else the time for the usual dose. Then the times by dose, the bedtime they
/// count back from, what they rest on, and the average sleep quality after
/// caffeine at each hour.
private struct CaffeineSleepBody: View {
    let result: CaffeineSleepResult

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            if let figure = CaffeineSleepText.figure(for: result) {
                InsightHeadline(value: figure.time, caption: figure.caption)
            }
            VStack(alignment: .leading, spacing: 0) {
                ForEach(Array(result.doseCutoffs.enumerated()), id: \.offset) { index, dose in
                    // Only the smallest and the largest dose were measured.
                    CaffeineDoseRow(dose: dose, isEstimate: index > 0 && dose.maxMg != nil)
                }
            }
            .ledgerHidingLastDivider()
            LedgerNumberText(CaffeineSleepText.bedtime(of: result))
            LedgerNumberText(L10n.ledgerInsightsCaffeineEvidence, type: .label)
            if !result.hourlyImpact.isEmpty {
                CaffeineHourRows(
                    impacts: Array(result.hourlyImpact.prefix(8)),
                    cutoffHour: result.estimatedCutoffHour?.intValue
                )
            }
        }
    }
}

/// One dose with the time until which it leaves the night alone.
private struct CaffeineDoseRow: View {
    let dose: DoseCutoff
    let isEstimate: Bool

    var body: some View {
        LedgerRow(
            label: dose.maxMg.map { L10n.ledgerInsightsCaffeineUpTo($0.intValue) } ?? L10n.ledgerInsightsCaffeineMore,
            suffix: isEstimate ? L10n.ledgerInsightsCaffeineEstimate : nil,
            value: L10n.ledgerInsightsCaffeineUntil(CaffeineSleepText.clock(Int(dose.cutoffMinutes))),
            minHeight: Ledger.Metric.compactRowHeight
        )
    }
}

/// The average sleep quality after caffeine at each hour as a bar on the 0…10
/// scale; hours after a personal cut-off say so.
private struct CaffeineHourRows: View {
    let impacts: [HourlyImpact]
    let cutoffHour: Int?

    private static func tint(_ quality: Double) -> Color {
        switch quality {
        case 7...: Ledger.positive
        case 5...: Ledger.warning
        default: Ledger.destructive
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(L10n.analyticsCaffeineQuality)
                .ledgerType(.label)
                .foregroundStyle(Ledger.secondary)
            ForEach(impacts, id: \.hour) { impact in
                let isAfterCutoff = cutoffHour.map { Int(impact.hour) >= $0 } ?? false
                InsightBarRow(
                    label: CaffeineSleepText.clock(Int(impact.hour) * 60),
                    suffix: isAfterCutoff ? L10n.ledgerInsightsCaffeineAfterCutoff : nil,
                    value: impact.avgQuality.rounded1,
                    progress: impact.avgQuality / 10,
                    tint: isAfterCutoff ? Ledger.tertiary : Ledger.ink,
                    valueColor: Self.tint(impact.avgQuality),
                    labelType: .rowValueLarge
                )
            }
        }
        .ledgerHidingLastDivider()
    }
}

/// What the caffeine card prints, worded as on the web.
enum CaffeineSleepText {
    /// Nil while there is neither a personal cut-off nor a usual dose.
    static func figure(for result: CaffeineSleepResult) -> (time: String, caption: String)? {
        if let hour = result.estimatedCutoffHour?.intValue {
            return (clock(hour * 60), L10n.ledgerInsightsCaffeineCutoff)
        }
        guard let minutes = result.usualCutoffMinutes?.intValue, let mg = result.usualDoseMg?.intValue
        else { return nil }
        return (clock(minutes), L10n.ledgerInsightsCaffeineUsual(mg))
    }

    static func bedtime(of result: CaffeineSleepResult) -> String {
        let time = clock(Int(result.bedtimeMinutes))
        if result.bedtimeAssumed { return L10n.ledgerInsightsCaffeineBedtimeAssumed(time) }
        return L10n.ledgerInsightsCaffeineBedtime(
            time,
            nights: Int(GeneratedAnalyticsConstantsKt.CAFFEINE_BEDTIME_NIGHTS)
        )
    }

    /// "19:45" for a count of minutes since midnight.
    static func clock(_ minutes: Int) -> String {
        String(format: "%02d:%02d", minutes / 60, minutes % 60)
    }
}
