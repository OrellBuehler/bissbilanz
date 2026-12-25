import shared
import SwiftUI

// The Weight tab's eight sections, mirroring `ui/components/insights/` on
// Android: a status word where there is a verdict, one figure, a scale, bar
// or small ink chart, then a short ledger.
//
// Several results carry a second level of nullability past the confidence check —
// a TDEE estimate needs weights the calorie series may not have, a forecast needs
// a current weight — so those get their own copy rather than an em dash.

struct AdaptiveTDEECard: View {
    let result: TDEEResult
    let rangeDays: Int

    private var trendLabel: String {
        switch result.trend {
        case "gain": L10n.insightsTrendGain
        case "loss": L10n.insightsTrendLoss
        case "maintenance": L10n.insightsTrendMaintenance
        default: result.trend.capitalizedFirst
        }
    }

    private var isInsufficient: Bool {
        result.confidence == .insufficient
    }

    var body: some View {
        InsightCardView(
            title: L10n.insightsTdeeTitle,
            sectionId: "adaptive_tdee",
            status: isInsufficient ? nil : trendLabel
        ) {
            if isInsufficient {
                InsightEmptyState(message: TDEENeedsText.message(for: result))
            } else {
                AdaptiveTDEEBody(result: result)
                if result.roughEstimate {
                    InsightRoughNote(
                        text: L10n.insightsRoughTdee(weighIns: Int(result.sampleSize), days: Int(result.calorieDays))
                    )
                }
            }
            InsightBasisNote(kind: .adaptiveTdee, rangeDays: rangeDays)
        }
    }
}

/// The estimated daily expenditure as the figure with its likely range, the
/// average intake as a bar against it, then the weekly rate.
private struct AdaptiveTDEEBody: View {
    let result: TDEEResult

    var body: some View {
        let tdee = result.estimatedTDEE?.doubleValue
        let intake = L10n.insightsKcalPerDay(result.avgIntake.rounded0)
        VStack(alignment: .leading, spacing: 10) {
            if let tdee {
                InsightHeadline(value: "\(tdee.rounded0)", caption: L10n.ledgerInsightKcalPerDayUnit)
                LikelyRangeLine(low: result.rangeLow?.doubleValue, high: result.rangeHigh?.doubleValue)
            } else {
                // Enough logged days for a trend, too few weigh-ins to divide by.
                InsightEmptyState(message: L10n.insightsTdeeInsufficientWeightData)
            }
            VStack(alignment: .leading, spacing: 0) {
                if let tdee, tdee > 0 {
                    InsightBarRow(
                        label: L10n.insightsAvgIntake,
                        value: intake,
                        progress: result.avgIntake / tdee,
                        tint: Ledger.accent,
                        valueColor: Ledger.secondary
                    )
                } else {
                    InsightRow(label: L10n.insightsAvgIntake, value: intake)
                }
                InsightRow(
                    label: L10n.insightsWeeklyRate,
                    value: L10n.insightsKgPerWeek("", result.weeklyRate.ledgerSigned(decimals: 2))
                )
            }
            .ledgerHidingLastDivider()
        }
    }
}

struct PlateauDetectionCard: View {
    let result: PlateauResult
    let rangeDays: Int

    private var isInsufficient: Bool {
        result.confidence == .insufficient
    }

    var body: some View {
        InsightCardView(
            title: L10n.insightsPlateauTitle,
            sectionId: "plateau_detect",
            status: isInsufficient ? nil : (result.isPlateaued ? L10n.insightsPlateauDetected : L10n.insightsPlateauNone),
            statusTint: result.isPlateaued ? Ledger.warning : Ledger.positive
        ) {
            if isInsufficient {
                InsightEmptyState(message: L10n.insightsNeedsWeighIns7)
            } else {
                PlateauDetectionBody(result: result)
            }
            InsightBasisNote(kind: .plateauDetection, rangeDays: rangeDays)
        }
    }
}

/// The days the test covered as the figure, then the likely cause and the
/// estimated deficit.
private struct PlateauDetectionBody: View {
    let result: PlateauResult

    private var causeLabel: String {
        switch result.cause {
        case "intake_variance": L10n.insightsPlateauCauseIntakeVariance
        case "water_retention": L10n.insightsPlateauCauseWaterRetention
        case "adaptive_metabolism": L10n.insightsPlateauCauseAdaptiveMetabolism
        default: L10n.insightsPlateauCauseNone
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            InsightHeadline(value: "\(result.plateauDays)", caption: L10n.insightsPlateauDays)
            VStack(alignment: .leading, spacing: 0) {
                LedgerRow(
                    label: L10n.ledgerInsightPlateauCause,
                    value: causeLabel,
                    minHeight: Ledger.Metric.compactRowHeight,
                    valueType: .labelMedium
                )
                if let deficit = result.estimatedDeficit?.doubleValue {
                    InsightRow(
                        label: L10n.insightsPlateauEstDeficit,
                        value: L10n.insightsKcalPerDay(deficit.rounded0)
                    )
                }
            }
            .ledgerHidingLastDivider()
        }
    }
}

struct WeightForecastCard: View {
    let result: WeightForecast
    /// The forecast rests on the TDEE model's weekly rate, so it shows exactly when TDEE does.
    let tdee: TDEEResult
    let rangeDays: Int

    var body: some View {
        InsightCardView(title: L10n.insightsWeightForecastTitle, sectionId: "weight_forecast") {
            if result.confidence == .insufficient {
                InsightEmptyState(message: TDEENeedsText.message(for: tdee))
            } else if let current = result.currentWeight?.doubleValue {
                WeightForecastBody(result: result, current: current)
                if result.roughEstimate { InsightRoughNote(text: L10n.insightsRoughForecast) }
            } else {
                InsightEmptyState(message: L10n.insightsNoRecentWeightEntries)
            }
            InsightBasisNote(kind: .weightForecast, rangeDays: rangeDays)
        }
    }
}

/// The smoothed current weight as the figure, then the weekly rate and where
/// it leads in 30, 60 and 90 days.
private struct WeightForecastBody: View {
    let result: WeightForecast
    let current: Double

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            InsightHeadline(value: current.rounded1, caption: L10n.ledgerKgUnit)
            VStack(alignment: .leading, spacing: 0) {
                InsightRow(
                    label: L10n.insightsWeeklyRate,
                    value: L10n.insightsKgPerWeek("", result.weeklyRate.ledgerSigned(decimals: 2))
                )
                forecastRow(L10n.insightsForecast30Days, result.day30)
                forecastRow(L10n.insightsForecast60Days, result.day60)
                forecastRow(L10n.insightsForecast90Days, result.day90)
            }
            .ledgerHidingLastDivider()
        }
    }

    private func forecastRow(_ label: String, _ value: KotlinDouble?) -> some View {
        InsightRow(
            label: label,
            value: value.map { L10n.weightKgValue($0.doubleValue.rounded1) } ?? "\u{2014}"
        )
    }
}

struct SodiumWeightCard: View {
    let result: SodiumWeightResult
    let rangeDays: Int

    private var isInsufficient: Bool {
        result.confidence == .insufficient
    }

    var body: some View {
        InsightCardView(
            title: L10n.insightsSodiumWeightTitle,
            sectionId: "sodium_weight",
            status: isInsufficient ? nil : insightCorrelationStrength(result.correlation.r)
        ) {
            if isInsufficient {
                InsightEmptyState(message: L10n.insightsNeedsSodiumWeightDays7)
            } else {
                SodiumWeightBody(result: result)
            }
            InsightBasisNote(kind: .sodiumWeight, rangeDays: rangeDays)
        }
    }
}

/// The correlation between a day's sodium and the next day's weight on its
/// −1…+1 scale, then the average sodium, the days above the active sodium
/// ceiling and what the scale did after them.
private struct SodiumWeightBody: View {
    let result: SodiumWeightResult

    var body: some View {
        let r = result.correlation.r
        VStack(alignment: .leading, spacing: 10) {
            InsightHeadline(value: r.ledgerSigned(decimals: 2), caption: L10n.insightsSodiumCorrelationLabel)
            InsightCorrelationScale(r: r)
            VStack(alignment: .leading, spacing: 0) {
                InsightRow(label: L10n.insightsSodiumAvg, value: L10n.insightsMgPerDay(result.avgSodium.rounded0))
                LedgerRow(
                    label: L10n.ledgerInsightsSodiumHighDaysAbove,
                    suffix: "\(MacroFormat.editable(result.ceilingMg)) mg",
                    value: "\(result.highSodiumDays)",
                    minHeight: Ledger.Metric.compactRowHeight
                )
                if let delta = result.avgWeightDeltaAfterHighSodium?.doubleValue {
                    InsightRow(
                        label: L10n.ledgerInsightSodiumNextDay,
                        value: L10n.weightKgValue(delta.ledgerSigned(decimals: 2))
                    )
                }
            }
            .ledgerHidingLastDivider()
            .padding(.top, 4)
        }
    }
}

struct CaloricLagCard: View {
    let result: CaloricLagResult
    let rangeDays: Int

    private var best: CorrelationResult? {
        guard let bestLag = result.bestLag.map({ Int(truncating: $0) }) else { return nil }
        return result.results.first { Int($0.lag) == bestLag }?.correlation
    }

    var body: some View {
        InsightCardView(
            title: L10n.insightsCaloricLagTitle,
            sectionId: "caloric_lag",
            status: best.map { insightCorrelationStrength($0.r) }
        ) {
            if let bestLag = result.bestLag.map({ Int(truncating: $0) }) {
                CaloricLagBody(result: result, bestLag: bestLag)
            } else {
                InsightEmptyState(message: L10n.insightsCaloricLagNone)
            }
            InsightBasisNote(kind: .caloricLag, rangeDays: rangeDays)
        }
        .insightScrollAnchor("caloric_lag")
    }
}

/// How many days after a day's intake the scale moves as the figure, then
/// every tested lag with its correlation, the winning one in ink.
private struct CaloricLagBody: View {
    let result: CaloricLagResult
    let bestLag: Int

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            InsightHeadline(value: "\(bestLag)", caption: L10n.ledgerInsightDayLag(bestLag))
            VStack(alignment: .leading, spacing: 0) {
                // Lags without enough paired days carry no correlation and are
                // left out entirely rather than shown as a blank row.
                ForEach(result.results, id: \.lag) { lagResult in
                    if let correlation = lagResult.correlation {
                        let isBest = Int(lagResult.lag) == bestLag
                        LedgerRow(
                            label: L10n.insightsCaloricLagDay(Int(lagResult.lag)),
                            value: correlation.r.ledgerSigned(decimals: 2),
                            valueColor: isBest ? Ledger.ink : Ledger.secondary,
                            minHeight: Ledger.Metric.compactRowHeight,
                            valueType: isBest ? .rowValueStrong : .rowValue
                        )
                    }
                }
            }
            .ledgerHidingLastDivider()
        }
    }
}

struct MacroImpactCard: View {
    let correlations: [NutrientCorrelation]
    let rangeDays: Int

    /// Strongest relationships first; anything the shared analytics marked
    /// insufficient never reaches the card.
    private var ranked: [NutrientCorrelation] {
        correlations
            .filter { $0.correlation.confidence != .insufficient }
            .sorted { abs($0.correlation.r) > abs($1.correlation.r) }
    }

    var body: some View {
        let strongestFirst = ranked
        InsightCardView(
            title: L10n.insightsMacroImpactTitle,
            sectionId: "macro_impact",
            status: strongestFirst.first.map { insightCorrelationStrength($0.correlation.r) }
        ) {
            if strongestFirst.isEmpty {
                InsightEmptyState(message: L10n.insightsNeedsMacroWeightDays7)
            } else {
                // A plus means more of it went with a higher weight.
                InsightCorrelationLedger(correlations: strongestFirst) { L10n.ledgerInsightCorrelationWithWeight($0) }
            }
            InsightBasisNote(kind: .macroImpact, rangeDays: rangeDays)
        }
    }
}

struct MealTimingWeightCard: View {
    let summary: MealTimingSummary?

    var body: some View {
        InsightCardView(title: L10n.insightsMealTimingTitle, sectionId: "meal_timing_weight") {
            if let summary, !summary.dailyWindows.isEmpty {
                MealTimingWeightBody(summary: summary)
            } else {
                InsightEmptyState(message: L10n.insightsNeedsTimedFoodEntries)
            }
        }
        .insightScrollAnchor("meal_timing_weight")
    }
}

/// The average eating window as the figure, the meals per hour of the day as
/// a small ink chart, then the first and last meal and how often one came late.
private struct MealTimingWeightBody: View {
    let summary: MealTimingSummary

    var body: some View {
        let hours = insightInts(summary.hourlyDistribution)
        VStack(alignment: .leading, spacing: 10) {
            InsightHeadline(
                value: (summary.avgWindowMinutes / 60).rounded1,
                caption: L10n.ledgerInsightEatingWindowFigure
            )
            if hours.contains(where: { $0 > 0 }) {
                InsightHourHistogram(counts: hours)
                    .padding(.top, 4)
            }
            VStack(alignment: .leading, spacing: 0) {
                InsightRow(label: L10n.insightsFirstMeal, value: summary.avgFirstMealTime)
                InsightRow(label: L10n.insightsLastMeal, value: summary.avgLastMealTime)
                LedgerRow(
                    label: L10n.insightsLateNightEating,
                    suffix: L10n.ledgerInsightOfDays,
                    value: "\(summary.lateNightFrequency.rounded0)%",
                    minHeight: Ledger.Metric.compactRowHeight
                )
            }
            .ledgerHidingLastDivider()
        }
    }
}

struct NutrientAdequacyCard: View {
    let items: [NutrientAdequacyItem]
    /// Days in the range with food logged.
    let days: Int
    let references: NutrientReferenceBasis
    let biologicalSex: String?

    /// Below the normal 7 days but at or above the rough floor: shown as a rough estimate.
    private var isRough: Bool {
        InsightKind.nutrientAdequacy.isRoughEstimate(
            confidence: CorrelationKt.getConfidenceLevel(sampleSize: Int32(days)),
            sampleSize: Int32(days)
        )
    }

    private var isInsufficient: Bool {
        items.isEmpty || (CorrelationKt.getConfidenceLevel(sampleSize: Int32(days)) == .insufficient && !isRough)
    }

    var body: some View {
        InsightCardView(title: L10n.insightsNutrientAdequacyTitle, sectionId: "nutrient_adequacy") {
            if isInsufficient {
                InsightEmptyState(
                    message: L10n.insightsNeedsFoodDays(Int(GeneratedAnalyticsConstantsKt.INSIGHT_ROUGH_MIN_DAYS))
                )
            } else {
                NutrientAdequacyBody(items: items, references: references, biologicalSex: biologicalSex)
                if isRough { InsightRoughNote(text: L10n.insightsRoughDays(days)) }
            }
        }
    }
}

/// How many measured nutrients are likely adequate as the figure, then each
/// with its share of the reference as a bar, the verdict, the average intake
/// and the days it was measured on; nutrients nothing measured are listed
/// apart, since unknown is not adequate. A lower bound, which supplements
/// brought while most food carried no value, reads "≥" and "at least".
private struct NutrientAdequacyBody: View {
    let items: [NutrientAdequacyItem]
    let references: NutrientReferenceBasis
    let biologicalSex: String?

    var body: some View {
        let measured = items.filter { $0.coveredDays > 0 }
        let unmeasured = items.filter { $0.coveredDays == 0 }
        VStack(alignment: .leading, spacing: 10) {
            if !measured.isEmpty {
                let adequate = measured.count { $0.assessment.verdict == "likely_adequate" }
                InsightHeadline(value: "\(adequate)/\(measured.count)", caption: L10n.ledgerInsightsAdequacyLabel)
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(measured, id: \.rda.nutrientKey) { item in
                        NutrientAdequacyRow(item: item, set: references.set)
                    }
                }
                .ledgerHidingLastDivider()
            }
            if !unmeasured.isEmpty {
                VStack(alignment: .leading, spacing: 6) {
                    Text(L10n.analyticsAdequacyUnmeasured(unmeasured.count))
                        .ledgerType(.eyebrow)
                        .foregroundStyle(Ledger.secondary)
                    InsightFootnote(
                        text: unmeasured.map { nutrientDisplayName($0.rda.nutrientKey) }.joined(separator: ", ")
                    )
                    InsightFootnote(text: L10n.analyticsAdequacyUnmeasuredHint)
                }
                .padding(.top, 4)
            }
            InsightFootnote(text: NutrientAdequacyText.basis(set: references.set, sex: biologicalSex))
            if measured.contains(where: \.lowerBound) {
                InsightFootnote(text: L10n.ledgerInsightsAdequacyLowerBoundNote)
            }
            if biologicalSex == nil {
                InsightFootnote(text: L10n.insightsAdequacySetSex)
            }
        }
    }
}

private struct NutrientAdequacyRow: View {
    let item: NutrientAdequacyItem
    let set: NutrientReferenceSet

    private var assessment: AdequacyAssessment {
        item.assessment
    }

    private var caption: String {
        let label = NutrientAdequacyText.label(
            verdict: assessment.verdict,
            type: assessment.type,
            source: NutrientReferenceSet(stored: item.rda.source),
            set: set,
            limit: NutrientAdequacyText.limit(target: assessment.target, unit: item.rda.unit),
            lowerBound: item.lowerBound
        )
        return NutrientAdequacyText.caption(
            label: label,
            avgIntake: item.avgIntake,
            unit: item.rda.unit,
            days: Int(item.coveredDays),
            lowerBound: item.lowerBound
        )
    }

    private var tone: Color {
        switch assessment.verdict {
        case "likely_adequate": Ledger.ink
        case "uncertain", "depends_on_sex", "above_limit": Ledger.warning
        case "likely_inadequate": Ledger.destructive
        default: Ledger.secondary
        }
    }

    var body: some View {
        InsightBarRow(
            label: nutrientDisplayName(item.rda.nutrientKey),
            value: NutrientAdequacyText.percent(
                pct: assessment.pct,
                low: assessment.pctLow,
                high: assessment.pctHigh,
                lowerBound: item.lowerBound
            ),
            progress: min(max(assessment.pct, 0), 100) / 100,
            tint: assessment.verdict == "no_conclusion" ? Ledger.tertiary : Ledger.ink,
            valueColor: tone,
            caption: caption,
            captionType: .label
        )
    }
}
