import * as m from '$lib/paraglide/messages';
import type { ConfidenceLevel } from '$lib/analytics/correlation';
import { INSIGHT_WINDOWS, isRoughEstimate, type InsightKind } from '$lib/analytics/insight-windows';

/** The InsightCard props that turn an insufficient result above the rough floor into a rough estimate. */
export type CardEstimate = {
	confidence: ConfidenceLevel;
	roughNote: string | undefined;
	minSampleSize: number;
};

/**
 * `confidence` as the card shows it: 'low' with the reason when the result is a
 * rough estimate (`isRoughEstimate`), unchanged otherwise. `sample` is counted
 * in the insight's own unit; `note` words the reason (days by default).
 */
export function cardEstimate(
	kind: InsightKind,
	confidence: ConfidenceLevel,
	sample: number,
	note: (sample: number) => string = (count) => m.ledger_insights_rough_days({ count })
): CardEstimate {
	const rough = isRoughEstimate(kind, confidence, sample);
	return {
		confidence: rough ? 'low' : confidence,
		roughNote: rough ? note(sample) : undefined,
		minSampleSize: INSIGHT_WINDOWS[kind].roughFloor ?? 7
	};
}
