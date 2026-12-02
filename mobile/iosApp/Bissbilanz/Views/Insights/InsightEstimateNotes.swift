import shared
import SwiftUI

/// "Based on the last 14 days" under an insight whose data covers a different
/// number of days than the selected range: the TDEE model's own window, or a
/// wider one for an insight that needs more days than the range holds. Nothing
/// when the two agree. The counterpart of Android's `InsightBasisNote`.
struct InsightBasisNote: View {
    let kind: InsightKind
    let rangeDays: Int

    private var days: Int {
        Int(kind.windowDays(rangeDays: Int32(rangeDays)))
    }

    var body: some View {
        if days != rangeDays {
            InsightFootnote(text: L10n.insightsBasedOnDays(days))
        }
    }
}

/// Why a result is only a rough estimate, in the warning tone.
struct InsightRoughNote: View {
    let text: String

    var body: some View {
        LedgerFormNote(text, tint: Ledger.warning)
    }
}

/// What a TDEE estimate below the rough floor still lacks, worded as on the web.
enum TDEENeedsText {
    static func message(for result: TDEEResult) -> String {
        let need = TdeeKt.tdeeShortfall(result: result)
        let weighIns = Int(need.weighIns)
        let days = Int(need.calorieDays)
        if weighIns > 0, days > 0 { return L10n.insightsTdeeNeedsBoth(weighIns: weighIns, days: days) }
        if weighIns > 0 { return L10n.insightsTdeeNeedsWeighIns(weighIns) }
        if days > 0 { return L10n.insightsTdeeNeedsDays(days) }
        return L10n.insightsTdeeNeedsSpan(Int(GeneratedAnalyticsConstantsKt.TDEE_ROUGH_MIN_SPAN_DAYS))
    }
}
