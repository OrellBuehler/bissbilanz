import Foundation

extension L10n {
    static var ledgerSettingsReferenceValues: String {
        localized("ledger_settings_reference_values", en: "Reference values", de: "Referenzwerte")
    }

    static var ledgerSettingsReferenceValuesDesc: String {
        localized(
            "ledger_settings_reference_values_desc",
            en: "The recommended daily intakes the nutrient insights compare with.",
            de: "Die empfohlenen Tagesmengen, mit denen die Nährstoff-Insights vergleichen."
        )
    }

    static var ledgerSettingsReferenceUs: String {
        localized("ledger_settings_reference_us", en: "US (DRI)", de: "USA (DRI)")
    }

    static var ledgerSettingsReferenceCh: String {
        localized("ledger_settings_reference_ch", en: "Switzerland (FSVO)", de: "Schweiz (BLV)")
    }

    static var ledgerSettingsReferenceCustom: String {
        localized("ledger_settings_reference_custom", en: "Custom", de: "Eigene")
    }

    static var ledgerSettingsReferenceChNote: String {
        localized(
            "ledger_settings_reference_ch_note",
            en: "The Swiss values are for adults 18 to 65: iron for women before the menopause, calcium from 25, "
                + "vitamin A in retinol equivalents (food data counts RAE, so vitamin A reads a little low).",
            de: "Die Schweizer Werte gelten für Erwachsene von 18 bis 65: Eisen für Frauen vor der Menopause, "
                + "Kalzium ab 25, Vitamin A in Retinol-Äquivalenten (Lebensmitteldaten zählen RAE, Vitamin A wirkt "
                + "daher etwas tief)."
        )
    }

    static var ledgerSettingsCustomReferences: String {
        localized("ledger_settings_custom_references", en: "Custom values", de: "Eigene Werte")
    }

    static var ledgerSettingsCustomReferencesDesc: String {
        localized(
            "ledger_settings_custom_references_desc",
            en: "Your own daily amount per nutrient, the same for women and men. A field left empty or at the US "
                + "value uses the US reference.",
            de: "Deine eigene Tagesmenge pro Nährstoff, für Frauen und Männer gleich. Ein leeres Feld oder eines mit "
                + "dem US-Wert nimmt den US-Referenzwert."
        )
    }

    static var ledgerSettingsCustomReferencesCopyUs: String {
        localized("ledger_settings_custom_references_copy_us", en: "Copy from US", de: "Von USA übernehmen")
    }

    static var ledgerSettingsCustomReferencesCopyCh: String {
        localized(
            "ledger_settings_custom_references_copy_ch",
            en: "Copy from Switzerland",
            de: "Von Schweiz übernehmen"
        )
    }

    static var ledgerSettingsCustomReferencesClear: String {
        localized("ledger_settings_custom_references_clear", en: "Clear all", de: "Alle leeren")
    }

    static var ledgerSettingsCustomReferencesFixed: String {
        localized(
            "ledger_settings_custom_references_fixed",
            en: "Your value is a fixed daily target: it does not scale with the energy you eat, and below it reads "
                + "as below your value, never as likely inadequate.",
            de: "Dein Wert ist ein festes Tagesziel: Er passt sich nicht an deine Energiezufuhr an, und darunter "
                + "heisst es „Unter deinem Wert“, nie „Wahrscheinlich unzureichend“."
        )
    }

    static func ledgerSettingsCustomReferencesPerEnergy(amount: String, unit: String) -> String {
        localized(
            "ledger_settings_custom_references_per_energy",
            en: "Empty: \(amount) \(unit) per 1000 kcal eaten",
            de: "Leer: \(amount) \(unit) pro 1000 kcal Zufuhr"
        )
    }

    static func ledgerSettingsCustomReferencesInvalid(name: String, max: String, unit: String) -> String {
        localized(
            "ledger_settings_custom_references_invalid",
            en: "\(name): enter an amount above 0, up to \(max) \(unit).",
            de: "\(name): Gib eine Menge über 0 und bis \(max) \(unit) ein."
        )
    }

    static func ledgerSettingsCountOf(_ count: Int, _ total: Int) -> String {
        localized("ledger_settings_count_of", en: "\(count) of \(total)", de: "\(count) von \(total)")
    }

    static func analyticsRdaBasis(sex: String) -> String {
        localized(
            "analytics_rda_basis",
            en: "Averages over days with data; EAR/RDA/AI references for \(sex)",
            de: "Durchschnitt über Tage mit Daten; EAR/RDA/AI-Referenzen für \(sex)"
        )
    }

    static func ledgerInsightsReferenceBasisCh(sex: String) -> String {
        localized(
            "ledger_insights_reference_basis_ch",
            en: "Averages over days with data; Swiss reference values (FSVO 2022, US values where there is none) "
                + "for \(sex)",
            de: "Durchschnitt über Tage mit Daten; Schweizer Referenzwerte (BLV 2022, US-Werte, wo es keinen gibt) "
                + "für \(sex)"
        )
    }

    static func ledgerInsightsReferenceBasisCustom(sex: String) -> String {
        localized(
            "ledger_insights_reference_basis_custom",
            en: "Averages over days with data; your own reference values (US values where you set none) for \(sex)",
            de: "Durchschnitt über Tage mit Daten; deine eigenen Referenzwerte (US-Werte, wo du keinen gesetzt hast) "
                + "für \(sex)"
        )
    }

    static var analyticsSexUnset: String {
        localized("analytics_sex_unset", en: "both sexes", de: "beide Geschlechter")
    }

    static var analyticsSexMale: String {
        localized("analytics_sex_male", en: "men", de: "Männer")
    }

    static var analyticsSexFemale: String {
        localized("analytics_sex_female", en: "women", de: "Frauen")
    }

    static var ledgerInsightsAdequacyLabel: String {
        localized(
            "ledger_insights_adequacy_label",
            en: "nutrients likely adequate",
            de: "Nährstoffe wahrscheinlich ausreichend"
        )
    }

    static var analyticsAdequacyUncertain: String {
        localized(
            "analytics_adequacy_uncertain",
            en: "Uncertain (between EAR and RDA)",
            de: "Unsicher (zwischen EAR und RDA)"
        )
    }

    static var analyticsAdequacyLikelyInadequate: String {
        localized(
            "analytics_adequacy_likely_inadequate",
            en: "Likely inadequate (below EAR)",
            de: "Wahrscheinlich unzureichend (unter EAR)"
        )
    }

    static func ledgerInsightsAdequacyAboveLimitValue(_ amount: String) -> String {
        localized(
            "ledger_insights_adequacy_above_limit_value",
            en: "Above the \(amount) limit",
            de: "Über der Grenze von \(amount)"
        )
    }

    static var ledgerInsightsAdequacyBelowRecommended: String {
        localized(
            "ledger_insights_adequacy_below_recommended",
            en: "Below the recommended intake",
            de: "Unter der empfohlenen Zufuhr"
        )
    }

    static var ledgerInsightsAdequacyWithinCustom: String {
        localized("ledger_insights_adequacy_within_custom", en: "Within your limit", de: "Innerhalb deiner Grenze")
    }

    static var ledgerInsightsAdequacyAboveCustom: String {
        localized("ledger_insights_adequacy_above_custom", en: "Above your limit", de: "Über deiner Grenze")
    }

    static func analyticsAdequacyDays(_ days: Int) -> String {
        localized("analytics_adequacy_days", en: "\(days) d", de: "\(days) T")
    }

    static func analyticsAdequacyUnmeasured(_ count: Int) -> String {
        localized("analytics_adequacy_unmeasured", en: "Not tracked (\(count))", de: "Nicht erfasst (\(count))")
    }

    static var analyticsAdequacyUnmeasuredHint: String {
        localized(
            "analytics_adequacy_unmeasured_hint",
            en: "Too little of what you logged carries a value for these, so nothing can be said about them "
                + "\u{2014} they are unknown, not adequate.",
            de: "Zu wenig von dem, was du protokolliert hast, enthält Werte dafür \u{2014} sie sind unbekannt, "
                + "nicht ausreichend."
        )
    }

    static var ledgerInsightsAdequacyLowerBound: String {
        localized("ledger_insights_adequacy_lower_bound", en: "Rest unknown", de: "Rest unbekannt")
    }

    static func ledgerInsightsAdequacyAtLeast(_ amount: String) -> String {
        localized("ledger_insights_adequacy_at_least", en: "at least \(amount)", de: "mindestens \(amount)")
    }

    static var ledgerInsightsAdequacyLowerBoundNote: String {
        localized(
            "ledger_insights_adequacy_lower_bound_note",
            en: "\u{2265}: your supplements count in full, but too little of your food carries a value for these. "
                + "Your real intake is at least this much.",
            de: "\u{2265}: Deine Supplements zählen voll, aber zu wenige deiner Lebensmittel enthalten dafür einen "
                + "Wert. Deine tatsächliche Zufuhr ist mindestens so hoch."
        )
    }

    static var ledgerInsightsReferenceFromUs: String {
        localized("ledger_insights_reference_from_us", en: "US value", de: "US-Wert")
    }

    static func ledgerInsightsReferenceCustom(_ amount: String) -> String {
        localized("ledger_insights_reference_custom", en: "Your value \(amount)", de: "Dein Wert \(amount)")
    }

    static var ledgerInsightsAdequacyMeetsCustom: String {
        localized("ledger_insights_adequacy_meets_custom", en: "Meets your value", de: "Erreicht deinen Wert")
    }

    static var ledgerInsightsAdequacyBelowCustom: String {
        localized("ledger_insights_adequacy_below_custom", en: "Below your value", de: "Unter deinem Wert")
    }

    static var ledgerInsightsSodiumHighDaysAbove: String {
        localized("ledger_insights_sodium_high_days", en: "Days above", de: "Tage über")
    }

    static var ledgerInsightsOmegaSourcesCh: String {
        localized(
            "ledger_insights_omega_sources_ch",
            en: "Sources: FAO/WHO 2010 (FAO Food and Nutrition Paper 91), EFSA 2010 (EFSA Journal 8(3):1461), "
                + "Nordic Nutrition Recommendations 2023, AHA Science Advisory 2009 (Circulation 119:902). "
                + "Adequate intakes (AI): Swiss reference values, FSVO 2022 (alpha-linolenic acid 0.5 % and "
                + "linoleic acid 4 % of energy).",
            de: "Quellen: FAO/WHO 2010 (FAO Food and Nutrition Paper 91), EFSA 2010 (EFSA Journal 8(3):1461), "
                + "Nordic Nutrition Recommendations 2023, AHA Science Advisory 2009 (Circulation 119:902). "
                + "Angemessene Zufuhr (AI): Schweizer Referenzwerte, BLV 2022 (Alpha-Linolensäure 0,5 % und "
                + "Linolsäure 4 % der Energie)."
        )
    }

    static var ledgerInsightsOmegaSourcesCustom: String {
        localized(
            "ledger_insights_omega_sources_custom",
            en: "Sources: FAO/WHO 2010 (FAO Food and Nutrition Paper 91), EFSA 2010 (EFSA Journal 8(3):1461), "
                + "Nordic Nutrition Recommendations 2023, AHA Science Advisory 2009 (Circulation 119:902). "
                + "References: your own values; US Dietary Reference Intakes 2005 where you set none.",
            de: "Quellen: FAO/WHO 2010 (FAO Food and Nutrition Paper 91), EFSA 2010 (EFSA Journal 8(3):1461), "
                + "Nordic Nutrition Recommendations 2023, AHA Science Advisory 2009 (Circulation 119:902). "
                + "Referenzwerte: deine eigenen Werte; US Dietary Reference Intakes 2005, wo du keinen gesetzt hast."
        )
    }

    private static func localized(_ key: String, en: String, de: String) -> String {
        switch currentLocale {
        case .en: en
        case .de: de
        }
    }
}
