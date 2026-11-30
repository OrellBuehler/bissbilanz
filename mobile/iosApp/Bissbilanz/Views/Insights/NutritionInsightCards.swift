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
            Text("\(pct.rounded0)%")
                .ledgerType(.metaLarge)
                .foregroundStyle(Ledger.ink)
        }
    }
}

struct OmegaRatioCard: View {
    let result: OmegaResult

    private var statusTint: Color {
        switch result.status {
        case "optimal": Ledger.positive
        case "elevated", "high": Ledger.warning
        default: Ledger.destructive
        }
    }

    private var statusLabel: String {
        switch result.status {
        case "optimal": L10n.insightsOmegaOptimal
        case "elevated": L10n.insightsOmegaElevated
        case "high": L10n.insightsOmegaHigh
        default: L10n.insightsOmegaCritical
        }
    }

    private var isInsufficient: Bool {
        result.confidence == .insufficient
    }

    var body: some View {
        InsightCardView(
            title: L10n.insightsOmegaRatioTitle,
            sectionId: "omega_ratio",
            status: isInsufficient ? nil : statusLabel,
            statusTint: statusTint
        ) {
            if isInsufficient {
                InsightEmptyState(message: L10n.insightsNeedsOmegaDays7)
            } else {
                OmegaRatioBody(result: result)
            }
        }
    }
}

private struct OmegaRatioBody: View {
    let result: OmegaResult

    /// 1:1 to 10:1, with the ideal zone up to 4:1.
    private static let scale = 1.0 ... 10.0
    private static let ideal = 1.0 ... 4.0

    var body: some View {
        let ratio = result.ratio?.doubleValue
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .firstTextBaseline, spacing: 12) {
                Text(ratio.map { "\($0.rounded1):1" } ?? "\u{2014}")
                    .ledgerType(.figure)
                    .foregroundStyle(Ledger.ink)
                    .lineLimit(1)
                    .minimumScaleFactor(0.5)
                    .accessibilityLabel(L10n.insightsOmegaRatioLabel)
                Spacer(minLength: 8)
                VStack(alignment: .trailing, spacing: 2) {
                    Text("\u{03C9}-3 \(L10n.insightsGramsPerDay(result.avgOmega3.rounded1))")
                        .accessibilityLabel("\(L10n.nutrientOmega3) \(L10n.insightsGramsPerDay(result.avgOmega3.rounded1))")
                    Text("\u{03C9}-6 \(L10n.insightsGramsPerDay(result.avgOmega6.rounded1))")
                        .accessibilityLabel("\(L10n.nutrientOmega6) \(L10n.insightsGramsPerDay(result.avgOmega6.rounded1))")
                }
                .ledgerType(.metaLarge)
                .foregroundStyle(Ledger.secondary)
                .multilineTextAlignment(.trailing)
            }
            if let ratio {
                LedgerScaleBar(
                    value: ratio,
                    range: Self.scale,
                    goodBand: Self.ideal,
                    ticks: [
                        LedgerScaleBar.Tick(value: 1, label: "1:1"),
                        LedgerScaleBar.Tick(value: 4, label: L10n.ledgerOmegaIdealLimit),
                        LedgerScaleBar.Tick(value: 10, label: "10:1"),
                    ],
                    accessibilityLabel: L10n.insightsOmegaRatioTitle,
                    accessibilityValue: "\(ratio.rounded1):1, \(L10n.insightsOmegaIdealRatio)"
                )
            }
            InsightFootnote(text: L10n.insightsOmegaIdealRatio)
        }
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

    private var isInsufficient: Bool {
        result.confidence == .insufficient
    }

    var body: some View {
        InsightCardView(
            title: L10n.insightsDiiTitle,
            sectionId: "dii_score",
            status: isInsufficient ? nil : classificationLabel,
            statusTint: classificationTint
        ) {
            if isInsufficient {
                InsightEmptyState(message: L10n.insightsNeedsFoodDays7)
            } else {
                DIIScoreBody(result: result)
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
            }
        }
    }
}

struct TEFCard: View {
    let result: TEFResult

    var body: some View {
        InsightCardView(title: L10n.insightsTefTitle, sectionId: "tef") {
            if result.confidence == .insufficient {
                InsightEmptyState(message: L10n.insightsNeedsFoodDays7)
            } else {
                InsightHeadline(
                    value: L10n.insightsKcalPerDay(Int(result.avgTEF.rounded())),
                    caption: L10n.insightsTefPct(Int(result.avgTEFPct.rounded())),
                    tint: MacroColors.calories
                )
                InsightFootnote(text: L10n.insightsTefExplanation)
            }
        }
    }
}

struct ProteinDistributionCard: View {
    let result: ProteinDistributionResult

    private var scoreTint: Color {
        switch result.score {
        case 70...: MacroColors.fiber
        case 40...: MacroColors.carbs
        default: MacroColors.protein
        }
    }

    var body: some View {
        InsightCardView(title: L10n.insightsProteinDistributionTitle, sectionId: "protein_dist") {
            if result.confidence == .insufficient {
                InsightEmptyState(message: L10n.insightsNeedsFoodDays7)
            } else {
                InsightHeadline(
                    value: "\(result.score.rounded0)/100",
                    caption: L10n.insightsDistributionScore,
                    tint: scoreTint
                )
                InsightScoreScale(
                    score: result.score,
                    label: L10n.insightsDistributionScore
                )
                HStack(alignment: .top) {
                    InsightStat(
                        value: "\(result.avgPerMeal.rounded1) g",
                        caption: L10n.insightsAvgPerMeal,
                        tint: MacroColors.protein
                    )
                    InsightStat(
                        value: "\(result.mealsBelowThreshold) / \(result.totalMeals)",
                        caption: L10n.insightsMealsBelowThreshold,
                        tint: MacroColors.carbs
                    )
                }
            }
        }
    }
}

struct CalorieFrontLoadingCard: View {
    let result: FrontLoadingResult

    var body: some View {
        InsightCardView(title: L10n.insightsFrontLoadingTitle, sectionId: "calorie_front") {
            if result.confidence == .insufficient {
                InsightEmptyState(message: L10n.insightsNeedsTimedFoodDays7)
            } else {
                InsightHeadline(
                    value: "\(result.avgMorningPct.rounded0)%",
                    caption: L10n.insightsFrontLoadingBefore2pm,
                    tint: MacroColors.calories
                )
                InsightFootnote(
                    text: L10n.insightsFrontLoadingDays(Int(result.daysAbove50Pct), Int(result.totalDays))
                )
            }
        }
    }
}

struct CalorieCyclingCard: View {
    let result: CalorieCyclingResult

    private var patternTint: Color {
        switch result.pattern {
        case "consistent": MacroColors.fiber
        case "moderate", "moderate_cycling": MacroColors.calories
        default: MacroColors.carbs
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

    var body: some View {
        InsightCardView(title: L10n.insightsCalorieCyclingTitle, sectionId: "calorie_cycle") {
            if result.confidence == .insufficient {
                InsightEmptyState(message: L10n.insightsNeedsFoodDays7)
            } else {
                Text(patternLabel)
                    .font(.ledger(.title, weight: .bold))
                    .foregroundStyle(patternTint)
                    .frame(maxWidth: .infinity, alignment: .leading)
                HStack(alignment: .top) {
                    InsightStat(
                        value: L10n.formatKcal("\(result.mean.rounded0)"),
                        caption: L10n.insightsAvgDaily,
                        tint: MacroColors.calories
                    )
                    InsightStat(
                        value: "±" + L10n.formatKcal("\(result.stddev.rounded0)"),
                        caption: L10n.insightsStdDeviation,
                        tint: .primary
                    )
                }
                HStack {
                    Text(L10n.insightsHighDays(Int(result.highDays)))
                    Spacer()
                    Text(L10n.insightsLowDays(Int(result.lowDays)))
                }
                .font(.ledger(.subheadline))
                .foregroundStyle(.secondary)
            }
        }
    }
}

struct WeekdayWeekendCard: View {
    let result: WeekdayWeekendResult

    var body: some View {
        InsightCardView(title: L10n.insightsWeekdayWeekendTitle, sectionId: "weekday_weekend") {
            if result.confidence == .insufficient {
                InsightEmptyState(message: L10n.insightsNeedsWeekdayWeekend)
            } else {
                HStack(alignment: .top, spacing: 16) {
                    dayColumn(L10n.insightsWeekday, result.weekday)
                    dayColumn(L10n.insightsWeekend, result.weekend)
                }
                let sign = result.calorieDelta > 0 ? "+" : ""
                InsightFootnote(
                    text: L10n.insightsWeekendDelta(
                        sign,
                        "\(result.calorieDelta.rounded0)",
                        sign,
                        "\(result.calorieDeltaPct.rounded0)"
                    )
                )
            }
        }
    }

    private func dayColumn(_ label: String, _ stats: DayStats) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label)
                .font(.ledger(.subheadline, weight: .semibold))
            macroStat(stats.avgCalories, unit: L10n.insightsKcalUnit, tint: MacroColors.calories)
            macroStat(stats.avgProtein, unit: L10n.insightsGProtein, tint: MacroColors.protein)
            macroStat(stats.avgCarbs, unit: L10n.insightsGCarbs, tint: MacroColors.carbs)
            macroStat(stats.avgFat, unit: L10n.insightsGFat, tint: MacroColors.fat)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func macroStat(_ value: Double, unit: String, tint: Color) -> some View {
        HStack(spacing: 4) {
            Text("\(value.rounded0)")
                .font(.ledger(.subheadline, weight: .bold))
                .monospacedDigit()
                .foregroundStyle(tint)
            Text(unit)
                .font(.ledger(.caption))
                .foregroundStyle(.secondary)
        }
    }
}

struct MealRegularityCard: View {
    let result: MealRegularityResult

    private var scoreTint: Color {
        switch result.overallScore {
        case 70...: MacroColors.fiber
        case 40...: MacroColors.carbs
        default: MacroColors.protein
        }
    }

    var body: some View {
        InsightCardView(title: L10n.insightsMealRegularityTitle, sectionId: "meal_regularity") {
            if result.confidence == .insufficient {
                InsightEmptyState(message: L10n.insightsNeedsTimedFoodDays7)
            } else {
                InsightHeadline(
                    value: "\(result.overallScore.rounded0)/100",
                    caption: L10n.insightsOverallRegularityScore,
                    tint: scoreTint
                )
                InsightScoreScale(
                    score: result.overallScore,
                    label: L10n.insightsOverallRegularityScore
                )
                ForEach(result.meals, id: \.mealType) { meal in
                    InsightRow(
                        label: meal.mealType.capitalizedFirst,
                        value: regularityLabel(meal.regularity),
                        tint: regularityTint(meal.regularity)
                    )
                }
            }
        }
    }

    private func regularityLabel(_ regularity: String) -> String {
        switch regularity {
        case "high": L10n.insightsRegularityHigh
        case "medium": L10n.insightsRegularityMedium
        case "low": L10n.insightsRegularityLow
        default: regularity.capitalizedFirst
        }
    }

    private func regularityTint(_ regularity: String) -> Color {
        switch regularity {
        case "high": MacroColors.fiber
        case "medium": MacroColors.carbs
        default: MacroColors.protein
        }
    }
}

struct FoodDiversityCard: View {
    let result: FoodDiversityResult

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
        case "increasing": MacroColors.fiber
        case "stable": MacroColors.calories
        default: MacroColors.carbs
        }
    }

    var body: some View {
        InsightCardView(title: L10n.insightsFoodDiversityTitle, sectionId: "food_diversity") {
            if result.confidence == .insufficient {
                InsightEmptyState(message: L10n.insightsNeedsFoodWeeks7)
            } else {
                HStack(alignment: .top) {
                    InsightHeadline(
                        value: "\(result.avgUniquePerWeek.rounded0)",
                        caption: L10n.insightsUniqueFoodsPerWeek,
                        tint: MacroColors.calories
                    )
                    Text(trendLabel)
                        .font(.ledger(.subheadline, weight: .semibold))
                        .foregroundStyle(trendTint)
                }
                InsightFootnote(text: L10n.insightsDiversityBasedOn(Int(result.sampleSize)))
            }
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
