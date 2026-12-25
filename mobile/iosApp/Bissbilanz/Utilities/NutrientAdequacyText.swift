import Foundation
import shared

enum NutrientAdequacyText {
    static func dependsOnSex(_ assessments: AdequacyAssessment?...) -> Bool {
        assessments.contains { assessment in
            guard let assessment else { return false }
            return assessment.targetLow != assessment.targetHigh
        }
    }

    static func label(
        verdict: String,
        type: String,
        source: NutrientReferenceSet,
        set: NutrientReferenceSet,
        limit: String,
        lowerBound: Bool = false
    ) -> String {
        let open = lowerBound && verdict == "no_conclusion"
        if source == .custom, !open, let custom = customLabel(verdict: verdict, type: type) {
            return custom
        }
        let label = if open {
            L10n.ledgerInsightsAdequacyLowerBound
        } else if source == .ch, verdict == "uncertain", type == "rda" {
            L10n.ledgerInsightsAdequacyBelowRecommended
        } else {
            verdictLabel(verdict, limit: limit)
        }
        return set != .us && source == .us ? "\(label) · \(L10n.ledgerInsightsReferenceFromUs)" : label
    }

    static func percent(pct: Double, low: Double, high: Double, lowerBound: Bool = false) -> String {
        let low = Int(low.rounded())
        if lowerBound { return "\u{2265} \(low)%" }
        let high = Int(high.rounded())
        return low == high ? "\(Int(pct.rounded()))%" : "\(low)\u{2013}\(high)%"
    }

    static func caption(
        label: String,
        avgIntake: Double,
        unit: String,
        days: Int,
        lowerBound: Bool = false
    ) -> String {
        let intake = "\(MacroFormat.editable((avgIntake * 10).rounded() / 10)) \(unit)"
        let amount = lowerBound ? L10n.ledgerInsightsAdequacyAtLeast(intake) : intake
        return "\(label) · \(amount) · \(L10n.analyticsAdequacyDays(days))"
    }

    static func limit(target: Double, unit: String) -> String {
        "\(NutrientReferenceValues.display(target)) \(unit)"
    }

    static func sexLabel(_ sex: String?) -> String {
        switch sex {
        case "male": L10n.analyticsSexMale
        case "female": L10n.analyticsSexFemale
        default: L10n.analyticsSexUnset
        }
    }

    static func basis(set: NutrientReferenceSet, sex: String?) -> String {
        switch set {
        case .us: L10n.analyticsRdaBasis(sex: sexLabel(sex))
        case .ch: L10n.ledgerInsightsReferenceBasisCh(sex: sexLabel(sex))
        case .custom: L10n.ledgerInsightsReferenceBasisCustom(sex: sexLabel(sex))
        }
    }

    private static func customLabel(verdict: String, type: String) -> String? {
        switch verdict {
        case "likely_adequate":
            type == "cdrr" ? L10n.ledgerInsightsAdequacyWithinCustom : L10n.ledgerInsightsAdequacyMeetsCustom
        case "no_conclusion": L10n.ledgerInsightsAdequacyBelowCustom
        case "above_limit": L10n.ledgerInsightsAdequacyAboveCustom
        default: nil
        }
    }

    private static func verdictLabel(_ verdict: String, limit: String) -> String {
        switch verdict {
        case "likely_adequate": L10n.insightsAdequacyLikelyAdequate
        case "uncertain": L10n.analyticsAdequacyUncertain
        case "likely_inadequate": L10n.analyticsAdequacyLikelyInadequate
        case "above_limit": L10n.ledgerInsightsAdequacyAboveLimitValue(limit)
        case "depends_on_sex": L10n.insightsAdequacyDependsOnSex
        default: L10n.insightsAdequacyNoConclusion
        }
    }
}
