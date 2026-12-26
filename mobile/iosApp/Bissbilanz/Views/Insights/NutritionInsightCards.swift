import shared
import SwiftUI

// The Nutrition tab's ten cards. Each mirrors its Android counterpart in
// `ui/components/insights/`: same section id, same strings, same thresholds.
// The numbers all come from the shared `InsightsBundle`, so nothing here
// computes anything — these views only decide how a result is shown. Scores
// are drawn on a scale (Ledger), not shown as bare numbers.

struct NOVAScoreCard: View {
    let result: NOVAResult

    /// NOVA 1–4, from whole foods (ink) to ultra-processed (destructive).
    private struct Group: Identifiable {
        let id: Int
        let label: String
        let tint: Color
    }

    private var groups: [Group] {
        [
            Group(id: 1, label: L10n.insightsNovaGroup1, tint: Ledger.ink),
            Group(id: 2, label: L10n.foodDetailNova2, tint: Ledger.secondary),
            Group(id: 3, label: L10n.foodDetailNova3, tint: Ledger.tertiary),
            Group(id: 4, label: L10n.insightsNovaGroup4, tint: Ledger.destructive),
        ]
    }

    private var isInsufficient: Bool {
        result.confidence == .insufficient
    }

    var body: some View {
        InsightCardView(
            title: L10n.insightsNovaScoreTitle,
            sectionId: "nova_score",
            status: isInsufficient
                ? nil
                : L10n.ledgerNovaEntries(Int(result.sampleSize), tagged: result.coveragePct.rounded0)
        ) {
            if isInsufficient {
                InsightEmptyState(message: L10n.insightsNeedsFoodEntries7)
            } else {
                NOVAScoreBody(result: result, groups: groups.map { ($0.id, $0.label, $0.tint) })
            }
        }
    }
}

private struct NOVAScoreBody: View {
    let result: NOVAResult
    let groups: [(Int, String, Color)]

    /// Each logged group with its share of the calories, in percent.
    private var shares: [(Int, String, Color, Double)] {
        let distribution = result.groupDistribution.swiftDoubles
        let totalKcal = distribution.values.reduce(0, +)
        var shares: [(Int, String, Color, Double)] = []
        for group in groups {
            guard let kcal = distribution[group.0] else { continue }
            shares.append((group.0, group.1, group.2, totalKcal > 0 ? kcal / totalKcal * 100 : 0))
        }
        return shares
    }

    /// NOVA 1 against everything processed (2–4), as the design splits it.
    private func unprocessedPct(_ rows: [(Int, String, Color, Double)]) -> Double {
        rows.first { $0.0 == 1 }?.3 ?? 0
    }

    var body: some View {
        let rows = shares
        VStack(alignment: .leading, spacing: 10) {
            InsightHeadline(
                value: "\(result.ultraProcessedPct.rounded0)%",
                caption: L10n.insightsNovaUltraProcessedLabel
            )
            NOVASplit(unprocessed: unprocessedPct(rows), processed: 100 - unprocessedPct(rows))
            VStack(alignment: .leading, spacing: 0) {
                ForEach(rows, id: \.0) { id, label, _, pct in
                    InsightRow(label: L10n.insightsNovaRowFormat(id, label), value: "\(pct.rounded0)%")
                }
            }
            .ledgerHidingLastDivider()
            InsightFootnote(
                text: L10n.insightsNovaBasedOn(Int(result.sampleSize), result.coveragePct.rounded0)
            )
        }
    }
}

/// Unprocessed (ink) against processed (tertiary), with the two shares under it.
private struct NOVASplit: View {
    let unprocessed: Double
    let processed: Double

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            LedgerSplitBar(
                segments: [
                    LedgerSplitBar.Segment(id: "unprocessed", share: unprocessed, tint: Ledger.ink),
                    LedgerSplitBar.Segment(id: "processed", share: processed, tint: Ledger.tertiary),
                ],
                accessibilityLabel: "\(L10n.ledgerNovaUnprocessed) \(unprocessed.rounded0)%, "
                    + "\(L10n.ledgerNovaProcessed) \(processed.rounded0)%"
            )
            HStack(alignment: .firstTextBaseline) {
                legend(L10n.ledgerNovaUnprocessed, unprocessed)
                Spacer(minLength: 8)
                legend(L10n.ledgerNovaProcessed, processed)
            }
            .accessibilityHidden(true)
        }
    }

    private func legend(_ label: String, _ pct: Double) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 4) {
            Text(label)
                .ledgerType(.label)
                .foregroundStyle(Ledger.secondary)
            Text(verbatim: "\(pct.rounded0)%")
                .ledgerType(.metaLarge)
                .foregroundStyle(Ledger.ink)
        }
    }
}

/// The ratio as the figure, reported without a verdict, then omega-3 and
/// omega-6 each against its adequate intake, and the note on why the ratio
/// itself is not judged, with its sources.
struct OmegaRatioCard: View {
    let result: OmegaResult
    let references: NutrientReferenceBasis

    /// Below the normal threshold but at or above the rough floor: shown as a rough estimate.
    private var isRough: Bool {
        InsightKind.omegaRatio.isRoughEstimate(confidence: result.confidence, sampleSize: result.sampleSize)
    }

    private var isInsufficient: Bool {
        result.confidence == .insufficient && !isRough
    }

    var body: some View {
        InsightCardView(
            title: L10n.insightsOmegaRatioTitle,
            sectionId: "omega_ratio",
            status: isInsufficient ? nil : L10n.ledgerInsightDays(Int(result.sampleSize))
        ) {
            if isInsufficient {
                InsightEmptyState(
                    message: L10n.insightsNeedsOmegaDays(Int(GeneratedAnalyticsConstantsKt.INSIGHT_ROUGH_MIN_DAYS))
                )
            } else {
                OmegaRatioBody(result: result, references: references)
                if isRough { InsightRoughNote(text: L10n.insightsRoughDays(Int(result.sampleSize))) }
            }
        }
        .insightScrollAnchor("omega_ratio")
    }
}

private struct OmegaRatioBody: View {
    let result: OmegaResult
    let references: NutrientReferenceBasis

    private var sources: String {
        switch references.set {
        case .us: L10n.insightsOmegaSources
        case .ch: L10n.ledgerInsightsOmegaSourcesCh
        case .custom: L10n.ledgerInsightsOmegaSourcesCustom
        }
    }

    /// Only while the biological sex is unset do the two references differ.
    private var sexUnknown: Bool {
        NutrientAdequacyText.dependsOnSex(result.omega3Adequacy, result.omega6Adequacy)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            InsightHeadline(
                value: result.ratio.map { "\($0.doubleValue.rounded1):1" } ?? "\u{2014}",
                caption: L10n.insightsOmegaRatioLabel
            )
            VStack(alignment: .leading, spacing: 0) {
                if let omega3 = result.omega3Adequacy {
                    OmegaAdequacyRow(
                        label: L10n.nutrientOmega3,
                        intake: result.avgOmega3,
                        adequacy: omega3,
                        isCustom: references.source(of: "omega3") == .custom
                    )
                }
                if let omega6 = result.omega6Adequacy {
                    OmegaAdequacyRow(
                        label: L10n.nutrientOmega6,
                        intake: result.avgOmega6,
                        adequacy: omega6,
                        isCustom: references.source(of: "omega6") == .custom
                    )
                }
            }
            .ledgerHidingLastDivider()
            if sexUnknown {
                InsightFootnote(text: L10n.insightsAdequacySetSex)
            }
            InsightFootnote(text: L10n.insightsOmegaNote)
            InsightFootnote(text: L10n.insightsOmegaLimitation)
            Text(sources)
                .ledgerType(.caption)
                .foregroundStyle(Ledger.secondary)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

/// One fatty acid against its adequate intake: the reference beside the name
/// (a range while the biological sex is unset), the daily intake right, a bar
/// to the reference and the verdict under it. Below the AI nothing can be
/// concluded, so that row stays secondary rather than a warning.
private struct OmegaAdequacyRow: View {
    let label: String
    let intake: Double
    let adequacy: AdequacyAssessment
    let isCustom: Bool

    private var amount: String {
        if adequacy.targetLow != adequacy.targetHigh {
            return "\(MacroFormat.grams(adequacy.targetLow))\u{2013}\(MacroFormat.grams(adequacy.targetHigh)) g"
        }
        return "\(MacroFormat.grams(adequacy.target)) g"
    }

    private var reference: String {
        isCustom ? L10n.ledgerInsightsReferenceCustom(amount) : L10n.insightsOmegaReference(amount)
    }

    private var verdictLabel: String {
        if isCustom {
            return adequacy.verdict == "likely_adequate"
                ? L10n.ledgerInsightsAdequacyMeetsCustom
                : L10n.ledgerInsightsAdequacyBelowCustom
        }
        return switch adequacy.verdict {
        case "likely_adequate": L10n.insightsAdequacyLikelyAdequate
        case "depends_on_sex": L10n.insightsAdequacyDependsOnSex
        default: L10n.insightsAdequacyNoConclusion
        }
    }

    private var valueColor: Color {
        switch adequacy.verdict {
        case "likely_adequate": Ledger.ink
        case "depends_on_sex": Ledger.warning
        default: Ledger.secondary
        }
    }

    var body: some View {
        InsightBarRow(
            label: label,
            suffix: reference,
            value: L10n.insightsGramsPerDay(intake.rounded1),
            progress: min(max(adequacy.pct / 100, 0), 1),
            tint: adequacy.verdict == "no_conclusion" ? Ledger.tertiary : Ledger.ink,
            valueColor: valueColor,
            caption: verdictLabel,
            captionType: .label
        )
    }
}

struct DIIScoreCard: View {
    let result: DIIResult

    private var classificationLabel: String {
        switch result.classification {
        case "anti-inflammatory", "anti_inflammatory": L10n.insightsDiiAntiInflammatory
        case "mildly_pro_inflammatory": L10n.insightsDiiMildlyProInflammatory
        case "pro-inflammatory", "pro_inflammatory": L10n.insightsDiiProInflammatory
        default: L10n.insightsDiiNeutral
        }
    }

    private var classificationTint: Color {
        switch result.classification {
        case "anti-inflammatory", "anti_inflammatory": Ledger.positive
        case "mildly_pro_inflammatory": Ledger.warning
        case "pro-inflammatory", "pro_inflammatory": Ledger.destructive
        default: Ledger.secondary
        }
    }

    /// Below the normal threshold but at or above the rough floor: shown as a rough estimate.
    private var isRough: Bool {
        InsightKind.diiScore.isRoughEstimate(confidence: result.confidence, sampleSize: result.sampleSize)
    }

    private var isInsufficient: Bool {
        result.confidence == .insufficient && !isRough
    }

    var body: some View {
        InsightCardView(
            title: L10n.insightsDiiTitle,
            sectionId: "dii_score",
            status: isInsufficient ? nil : classificationLabel,
            statusTint: classificationTint
        ) {
            if isInsufficient {
                InsightEmptyState(message: L10n.insightsNeedsFoodDays(Int(GeneratedAnalyticsConstantsKt.INSIGHT_ROUGH_MIN_DAYS)))
            } else {
                DIIScoreBody(result: result)
                if isRough { InsightRoughNote(text: L10n.insightsRoughDays(Int(result.sampleSize))) }
            }
        }
    }
}

private struct DIIScoreBody: View {
    let result: DIIResult

    /// The index runs from strongly anti- to strongly pro-inflammatory; below
    /// zero is the good side.
    private static let scale = -5.0 ... 5.0
    private static let good = -5.0 ... 0.0

    private var score: String {
        result.score < 0 ? "\u{2212}\((-result.score).rounded1)" : result.score.rounded1
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            InsightHeadline(value: score, caption: L10n.insightsDiiScoreLabel)
            LedgerScaleBar(
                value: result.score,
                range: Self.scale,
                goodBand: Self.good,
                ticks: [
                    LedgerScaleBar.Tick(value: -5, label: "\u{2212}5"),
                    LedgerScaleBar.Tick(value: 0, label: "0"),
                    LedgerScaleBar.Tick(value: 5, label: "+5"),
                ],
                accessibilityLabel: L10n.insightsDiiTitle,
                accessibilityValue: result.score.rounded1
            )
            if !result.contributors.isEmpty {
                Text(L10n.insightsDiiTopContributors)
                    .ledgerType(.captionStrong)
                    .foregroundStyle(Ledger.secondary)
                    .padding(.top, 6)
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(result.contributors.prefix(3), id: \.nutrient) { contributor in
                        InsightRow(
                            label: nutrientDisplayName(contributor.nutrient),
                            value: contributor.impact < 0
                                ? "\u{2212}\((-contributor.impact).rounded2)"
                                : contributor.impact.signedRounded2
                        )
                    }
                }
                .ledgerHidingLastDivider()
            }
        }
    }
}

struct TEFCard: View {
    let result: TEFResult

    /// Below the normal threshold but at or above the rough floor: shown as a rough estimate.
    private var isRough: Bool {
        InsightKind.tef.isRoughEstimate(confidence: result.confidence, sampleSize: result.sampleSize)
    }

    private var isInsufficient: Bool {
        result.confidence == .insufficient && !isRough
    }

    var body: some View {
        InsightCardView(title: L10n.insightsTefTitle, sectionId: "tef") {
            if isInsufficient {
                InsightEmptyState(message: L10n.insightsNeedsFoodDays(Int(GeneratedAnalyticsConstantsKt.INSIGHT_ROUGH_MIN_DAYS)))
            } else {
                TEFBody(result: result)
                if isRough { InsightRoughNote(text: L10n.insightsRoughDays(Int(result.sampleSize))) }
            }
        }
        .insightScrollAnchor("tef")
    }
}

/// The kcal burned in digestion per day as the figure, their share of the
/// calories eaten as a row, then what TEF is.
private struct TEFBody: View {
    let result: TEFResult

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            InsightHeadline(value: "\(result.avgTEF.rounded0)", caption: L10n.ledgerInsightKcalPerDayUnit)
            InsightRow(label: L10n.ledgerInsightTefShare, value: "\(result.avgTEFPct.rounded0)%", showsDivider: false)
            InsightFootnote(text: L10n.insightsTefExplanation)
        }
    }
}

/// 70 and up are regular meal times, 40 and up somewhat regular.
private enum InsightScoreBand {
    static let good = 70.0
    static let fair = 40.0

    static func tint(_ score: Double) -> Color {
        switch score {
        case good...: Ledger.positive
        case fair...: Ledger.warning
        default: Ledger.destructive
        }
    }
}

struct ProteinPerDayCard: View {
    let result: ProteinPerDayResult

    /// Below the normal threshold but at or above the rough floor: shown as a rough estimate.
    private var isRough: Bool {
        InsightKind.proteinDistribution.isRoughEstimate(confidence: result.confidence, sampleSize: result.sampleSize)
    }

    private var isInsufficient: Bool {
        result.confidence == .insufficient && !isRough
    }

    var body: some View {
        InsightCardView(
            title: L10n.ledgerInsightsProteinPerDay,
            sectionId: "protein_dist",
            status: isInsufficient ? nil : L10n.ledgerInsightDays(Int(result.sampleSize))
        ) {
            if isInsufficient {
                InsightEmptyState(message: L10n.insightsNeedsFoodDays(Int(GeneratedAnalyticsConstantsKt.INSIGHT_ROUGH_MIN_DAYS)))
            } else {
                ProteinPerDayBody(result: result)
                if isRough { InsightRoughNote(text: L10n.insightsRoughDays(Int(result.sampleSize))) }
            }
        }
    }
}

/// The daily protein per kg of body weight on its scale, then the grams and
/// the meal with the least protein. Without a weight the grams are the figure.
private struct ProteinPerDayBody: View {
    let result: ProteinPerDayResult

    var body: some View {
        let grams = "\(result.avgPerDay.rounded0)"
        let perKg = result.perKg?.doubleValue
        VStack(alignment: .leading, spacing: 10) {
            if let perKg {
                InsightHeadline(value: perKg.rounded1, caption: L10n.ledgerInsightsProteinPerKg)
                ProteinPerKgScale(perKg: perKg)
            } else {
                InsightHeadline(value: grams, caption: L10n.ledgerInsightsProteinGramsPerDay)
                LedgerNumberText(L10n.ledgerInsightsProteinWeightNeeded)
            }
            if perKg != nil || result.lowestMeal != nil {
                VStack(alignment: .leading, spacing: 0) {
                    if perKg != nil {
                        InsightRow(label: L10n.ledgerInsightsProteinAverage, value: "\(grams) g")
                    }
                    if let meal = result.lowestMeal {
                        InsightRow(
                            label: L10n.ledgerInsightsProteinLowestMeal(L10n.mealName(meal.mealType)),
                            value: "\(MacroFormat.grams(meal.avgProtein)) g"
                        )
                    }
                }
                .ledgerHidingLastDivider()
            }
            LedgerNumberText(L10n.ledgerInsightsProteinGuide, type: .label)
        }
    }
}

private struct ProteinPerKgScale: View {
    let perKg: Double

    private static let bandLow = GeneratedAnalyticsConstantsKt.PROTEIN_PER_DAY_BAND_LOW_G_PER_KG
    private static let bandHigh = GeneratedAnalyticsConstantsKt.PROTEIN_PER_DAY_BAND_HIGH_G_PER_KG
    private static let scaleMax = GeneratedAnalyticsConstantsKt.PROTEIN_PER_DAY_SCALE_MAX_G_PER_KG

    var body: some View {
        LedgerScaleBar(
            value: perKg,
            range: 0 ... Self.scaleMax,
            goodBand: Self.bandLow ... Self.bandHigh,
            ticks: [
                LedgerScaleBar.Tick(value: 0, label: "0"),
                LedgerScaleBar.Tick(value: Self.bandLow, label: Self.bandLow.rounded1),
                LedgerScaleBar.Tick(value: Self.bandHigh, label: Self.bandHigh.rounded1),
            ],
            accessibilityLabel: L10n.ledgerInsightsProteinScale(
                perKg.rounded1,
                max: Self.scaleMax.rounded1,
                low: Self.bandLow.rounded1,
                high: Self.bandHigh.rounded1
            )
        )
    }
}

struct CalorieFrontLoadingCard: View {
    let result: FrontLoadingResult

    /// Below the normal threshold but at or above the rough floor: shown as a rough estimate.
    private var isRough: Bool {
        InsightKind.calorieFrontLoading.isRoughEstimate(confidence: result.confidence, sampleSize: result.sampleSize)
    }

    private var isInsufficient: Bool {
        result.confidence == .insufficient && !isRough
    }

    var body: some View {
        InsightCardView(title: L10n.insightsFrontLoadingTitle, sectionId: "calorie_front") {
            if isInsufficient {
                InsightEmptyState(message: L10n.insightsNeedsTimedFoodDays(Int(GeneratedAnalyticsConstantsKt.INSIGHT_ROUGH_MIN_DAYS)))
            } else {
                CalorieFrontLoadingBody(result: result)
                if isRough { InsightRoughNote(text: L10n.insightsRoughDays(Int(result.sampleSize))) }
            }
        }
    }
}

/// The share of calories before 2pm as the figure and as a split bar, then
/// on how many days that share passed half.
private struct CalorieFrontLoadingBody: View {
    let result: FrontLoadingResult

    private var morningPct: Int {
        min(max(result.avgMorningPct.rounded0, 0), 100)
    }

    var body: some View {
        let morning = morningPct
        let afternoon = 100 - morning
        VStack(alignment: .leading, spacing: 10) {
            InsightHeadline(value: "\(morning)%", caption: L10n.insightsFrontLoadingBefore2pm)
            LedgerSplitBar(
                segments: [
                    LedgerSplitBar.Segment(id: "before", share: Double(morning), tint: Ledger.ink),
                    LedgerSplitBar.Segment(id: "after", share: Double(afternoon), tint: Ledger.tertiary),
                ],
                accessibilityLabel: L10n.ledgerInsightFrontLoadingSplit(morning, afternoon)
            )
            InsightShareLegend(
                leading: (L10n.ledgerInsightBefore2pm, morning),
                trailing: (L10n.ledgerInsightAfter2pm, afternoon)
            )
            InsightRow(
                label: L10n.ledgerInsightFrontLoadedDays,
                value: "\(result.daysAbove50Pct) / \(result.totalDays)",
                showsDivider: false
            )
        }
    }
}

struct CalorieCyclingCard: View {
    let result: CalorieCyclingResult

    private var patternTint: Color {
        switch result.pattern {
        case "consistent": Ledger.positive
        case "moderate", "moderate_cycling": Ledger.secondary
        default: Ledger.warning
        }
    }

    private var patternLabel: String {
        switch result.pattern {
        case "consistent": L10n.insightsCyclingConsistent
        case "moderate", "moderate_cycling": L10n.insightsCyclingModerate
        case "high_cycling": L10n.insightsCyclingHigh
        default: result.pattern.replacingOccurrences(of: "_", with: " ").capitalizedFirst
        }
    }

    /// Below the normal threshold but at or above the rough floor: shown as a rough estimate.
    private var isRough: Bool {
        InsightKind.calorieCycling.isRoughEstimate(confidence: result.confidence, sampleSize: result.sampleSize)
    }

    private var isInsufficient: Bool {
        result.confidence == .insufficient && !isRough
    }

    var body: some View {
        InsightCardView(
            title: L10n.insightsCalorieCyclingTitle,
            sectionId: "calorie_cycle",
            status: isInsufficient ? nil : patternLabel,
            statusTint: patternTint
        ) {
            if isInsufficient {
                InsightEmptyState(message: L10n.insightsNeedsFoodDays(Int(GeneratedAnalyticsConstantsKt.INSIGHT_ROUGH_MIN_DAYS)))
            } else {
                CalorieCyclingBody(result: result)
                if isRough { InsightRoughNote(text: L10n.insightsRoughDays(Int(result.sampleSize))) }
            }
        }
    }
}

/// The average daily kcal as the figure, then the spread and the high and
/// low days.
private struct CalorieCyclingBody: View {
    let result: CalorieCyclingResult

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            InsightHeadline(value: "\(result.mean.rounded0)", caption: L10n.ledgerInsightKcalAvgDaily)
            VStack(alignment: .leading, spacing: 0) {
                InsightRow(
                    label: L10n.ledgerInsightStdDeviation,
                    value: "\u{00B1}" + L10n.formatKcal("\(result.stddev.rounded0)")
                )
                InsightRow(label: L10n.ledgerInsightHighDays, value: "\(result.highDays)")
                InsightRow(label: L10n.ledgerInsightLowDays, value: "\(result.lowDays)")
            }
            .ledgerHidingLastDivider()
        }
    }
}

struct WeekdayWeekendCard: View {
    let result: WeekdayWeekendResult
    let rangeDays: Int

    /// Below the normal threshold but at or above the rough floor: shown as a rough estimate.
    private var isRough: Bool {
        InsightKind.weekdayWeekend.isRoughEstimate(confidence: result.confidence, sampleSize: min(result.weekday.days, result.weekend.days))
    }

    private var isInsufficient: Bool {
        result.confidence == .insufficient && !isRough
    }

    var body: some View {
        InsightCardView(title: L10n.insightsWeekdayWeekendTitle, sectionId: "weekday_weekend") {
            if isInsufficient {
                InsightEmptyState(
                    message: L10n.insightsNeedsWeekdayWeekendDays(
                        Int(GeneratedAnalyticsConstantsKt.INSIGHT_ROUGH_MIN_DAYS_PER_SIDE)
                    )
                )
            } else {
                WeekdayWeekendBody(result: result)
                if isRough {
                    InsightRoughNote(
                        text: L10n.insightsRoughWeekdayWeekend(
                            weekdays: Int(result.weekday.days),
                            weekend: Int(result.weekend.days)
                        )
                    )
                }
            }
            InsightBasisNote(kind: .weekdayWeekend, rangeDays: rangeDays)
        }
        .insightScrollAnchor("weekday_weekend")
    }
}

/// The weekend's kcal difference as the figure with its percentage beside it,
/// then the weekday and weekend averages side by side.
private struct WeekdayWeekendBody: View {
    let result: WeekdayWeekendResult

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            InsightHeadlineAside(
                value: Double(result.calorieDelta.rounded0).ledgerSigned(decimals: 0),
                caption: L10n.ledgerInsightKcalOnWeekends,
                aside: "\(Double(result.calorieDeltaPct.rounded0).ledgerSigned(decimals: 0))%"
            )
            VStack(alignment: .leading, spacing: 0) {
                InsightComparisonHeader(columns: [L10n.insightsWeekday, L10n.insightsWeekend])
                InsightComparisonRow(
                    label: L10n.macroCalories,
                    values: [
                        L10n.formatKcal("\(result.weekday.avgCalories.rounded0)"),
                        L10n.formatKcal("\(result.weekend.avgCalories.rounded0)"),
                    ]
                )
                InsightComparisonRow(
                    label: L10n.macroProtein,
                    values: ["\(result.weekday.avgProtein.rounded0) g", "\(result.weekend.avgProtein.rounded0) g"]
                )
                InsightComparisonRow(
                    label: L10n.macroCarbs,
                    values: ["\(result.weekday.avgCarbs.rounded0) g", "\(result.weekend.avgCarbs.rounded0) g"]
                )
                InsightComparisonRow(
                    label: L10n.macroFat,
                    values: ["\(result.weekday.avgFat.rounded0) g", "\(result.weekend.avgFat.rounded0) g"]
                )
            }
            .ledgerHidingLastDivider()
        }
    }
}

/// Column captions over a comparison table, right-aligned over their values.
struct InsightComparisonHeader: View {
    let columns: [String]
    var columnWidth: CGFloat = 88

    @ScaledMetric(relativeTo: .subheadline) private var scale: CGFloat = 1

    var body: some View {
        HStack(spacing: 12) {
            Spacer(minLength: 0)
            ForEach(Array(columns.enumerated()), id: \.offset) { _, column in
                Text(column)
                    .ledgerType(.caption)
                    .foregroundStyle(Ledger.secondary)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
                    .frame(width: columnWidth * scale, alignment: .trailing)
            }
        }
        .frame(minHeight: 20)
        .accessibilityHidden(true)
    }
}

/// One line of a comparison table: label, then a mono value per column, the
/// columns as wide as the header's.
struct InsightComparisonRow: View {
    let label: String
    let values: [String]
    var valueColors: [Color] = []
    var columnWidth: CGFloat = 88

    @ScaledMetric(relativeTo: .subheadline) private var scale: CGFloat = 1

    var body: some View {
        HStack(spacing: 12) {
            Text(label)
                .ledgerType(.bodyDense)
                .foregroundStyle(Ledger.ink)
                .lineLimit(2)
                .minimumScaleFactor(0.85)
                .frame(maxWidth: .infinity, alignment: .leading)
            ForEach(Array(values.enumerated()), id: \.offset) { index, value in
                Text(value)
                    .ledgerType(.rowValue)
                    .foregroundStyle(index < valueColors.count ? valueColors[index] : Ledger.ink)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
                    .frame(width: columnWidth * scale, alignment: .trailing)
            }
        }
        .padding(.vertical, 6)
        .frame(minHeight: Ledger.Metric.compactRowHeight)
        .ledgerDivider()
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(label)
        .accessibilityValue(values.joined(separator: ", "))
    }
}

struct MealRegularityCard: View {
    let result: MealRegularityResult

    private var statusLabel: String {
        switch result.overallScore {
        case InsightScoreBand.good...: L10n.insightsRegularityHigh
        case InsightScoreBand.fair...: L10n.insightsRegularityMedium
        default: L10n.insightsRegularityLow
        }
    }

    /// Below the normal threshold but at or above the rough floor: shown as a rough estimate.
    private var isRough: Bool {
        InsightKind.mealRegularity.isRoughEstimate(confidence: result.confidence, sampleSize: result.sampleSize)
    }

    private var isInsufficient: Bool {
        result.confidence == .insufficient && !isRough
    }

    var body: some View {
        InsightCardView(
            title: L10n.insightsMealRegularityTitle,
            sectionId: "meal_regularity",
            status: isInsufficient ? nil : statusLabel,
            statusTint: InsightScoreBand.tint(result.overallScore)
        ) {
            if isInsufficient {
                InsightEmptyState(message: L10n.insightsNeedsTimedFoodDays(Int(GeneratedAnalyticsConstantsKt.INSIGHT_ROUGH_MIN_DAYS)))
            } else {
                MealRegularityBody(result: result)
                if isRough { InsightRoughNote(text: L10n.insightsRoughDays(Int(result.sampleSize))) }
            }
        }
    }
}

/// The overall 0–100 score on its scale, then each meal type's regularity as
/// a coloured verdict.
private struct MealRegularityBody: View {
    let result: MealRegularityResult

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            InsightHeadline(value: "\(result.overallScore.rounded0)", caption: L10n.insightsOverallRegularityScore)
            InsightScoreScale(score: result.overallScore, label: L10n.insightsOverallRegularityScore)
            if !result.meals.isEmpty {
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(result.meals, id: \.mealType) { meal in
                        LedgerRow(
                            label: L10n.mealName(meal.mealType),
                            value: Self.regularityLabel(meal.regularity),
                            valueColor: Self.regularityTint(meal.regularity),
                            minHeight: Ledger.Metric.compactRowHeight,
                            valueType: .labelMedium
                        )
                    }
                }
                .ledgerHidingLastDivider()
                .padding(.top, 4)
            }
        }
    }

    private static func regularityLabel(_ regularity: String) -> String {
        switch regularity {
        case "high": L10n.insightsRegularityHigh
        case "medium": L10n.insightsRegularityMedium
        case "low": L10n.insightsRegularityLow
        default: regularity.capitalizedFirst
        }
    }

    private static func regularityTint(_ regularity: String) -> Color {
        switch regularity {
        case "high": Ledger.positive
        case "medium": Ledger.warning
        default: Ledger.destructive
        }
    }
}

struct FoodDiversityCard: View {
    let result: FoodDiversityResult
    let rangeDays: Int

    private var trendLabel: String {
        switch result.trend {
        case "increasing": L10n.insightsDiversityIncreasing
        case "stable": L10n.insightsDiversityStable
        case "decreasing": L10n.insightsDiversityDecreasing
        default: result.trend.capitalizedFirst
        }
    }

    private var trendTint: Color {
        switch result.trend {
        case "increasing": Ledger.positive
        case "stable": Ledger.secondary
        default: Ledger.warning
        }
    }

    /// Below the normal threshold but at or above the rough floor: shown as a rough estimate.
    private var isRough: Bool {
        InsightKind.foodDiversity.isRoughEstimate(confidence: result.confidence, sampleSize: Int32(result.weeklyEntries.count))
    }

    private var isInsufficient: Bool {
        result.confidence == .insufficient && !isRough
    }

    var body: some View {
        InsightCardView(
            title: L10n.insightsFoodDiversityTitle,
            sectionId: "food_diversity",
            status: isInsufficient ? nil : trendLabel,
            statusTint: trendTint
        ) {
            if isInsufficient {
                InsightEmptyState(
                    message: L10n.insightsNeedsFoodWeeks(Int(GeneratedAnalyticsConstantsKt.INSIGHT_ROUGH_MIN_WEEKS))
                )
            } else {
                VStack(alignment: .leading, spacing: 10) {
                    InsightHeadline(
                        value: "\(result.avgUniquePerWeek.rounded0)",
                        caption: L10n.insightsUniqueFoodsPerWeek
                    )
                    InsightFootnote(text: L10n.insightsDiversityBasedOn(Int(result.sampleSize)))
                    if isRough {
                        InsightRoughNote(text: L10n.insightsRoughWeeks(result.weeklyEntries.count))
                    }
                }
            }
            InsightBasisNote(kind: .foodDiversity, rangeDays: rangeDays)
        }
    }
}

/// A 0–100 score on the Ledger scale, the band from 70 up marking a good score
/// (the same threshold the cards colour by).
struct InsightScoreScale: View {
    let score: Double
    let label: String

    var body: some View {
        LedgerScaleBar(
            value: score,
            range: 0 ... 100,
            goodBand: 70 ... 100,
            ticks: [
                LedgerScaleBar.Tick(value: 0, label: "0"),
                LedgerScaleBar.Tick(value: 70, label: "70"),
                LedgerScaleBar.Tick(value: 100, label: "100"),
            ],
            accessibilityLabel: label,
            accessibilityValue: L10n.ledgerScoreOf100(score.rounded0)
        )
    }
}
