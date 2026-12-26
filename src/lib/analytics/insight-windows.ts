import type { ConfidenceLevel } from './correlation';
import {
	INSIGHT_CORRELATION_WINDOW_DAYS,
	INSIGHT_FOOD_DIVERSITY_WINDOW_DAYS,
	INSIGHT_ROUGH_MIN_DAYS,
	INSIGHT_ROUGH_MIN_DAYS_PER_SIDE,
	INSIGHT_ROUGH_MIN_WEEKS,
	INSIGHT_WEEKDAY_WEEKEND_WINDOW_DAYS,
	PLATEAU_WINDOW_DAYS,
	TDEE_WINDOW_DAYS
} from './constants.generated';

/**
 * Which days of data each insight is computed on, and how far below its normal
 * threshold it may still show as a rough estimate. Mirrored line for line by
 * `InsightWindows.kt` and held together by the golden vectors, so web, Android
 * and iOS widen the same insights by the same amount.
 *
 * The ids are the web's insight card ids; `meal-timing` is the mobile apps'
 * eating-window summary (the web shows that as `eating-window` and
 * `meal-spacing`).
 */
export const INSIGHT_KINDS = [
	'nova-score',
	'omega-ratio',
	'dii-score',
	'tef',
	'protein-distribution',
	'calorie-front-loading',
	'calorie-cycling',
	'meal-regularity',
	'eating-window',
	'meal-spacing',
	'meal-timing',
	'nutrient-adequacy',
	'weekday-weekend',
	'food-diversity',
	'adaptive-tdee',
	'plateau-detection',
	'weight-forecast',
	'sodium-weight',
	'caloric-lag',
	'macro-impact',
	'meal-timing-weight',
	'micronutrient-gaps',
	'food-sleep',
	'nutrient-sleep',
	'pre-sleep-window',
	'caffeine-sleep'
] as const;

export type InsightKind = (typeof INSIGHT_KINDS)[number];

export type InsightWindowRule = {
	/** Days the insight needs at least; 0 when it simply follows the selected range. */
	minDays: number;
	/** Computed on exactly `minDays`, whatever the range (the TDEE model's own window). */
	fixed: boolean;
	/**
	 * Smallest sample (in the unit the insight counts) shown as a rough estimate
	 * below the normal threshold; null when the insight has no rough tier.
	 */
	roughFloor: number | null;
};

const range = (roughFloor: number | null): InsightWindowRule => ({
	minDays: 0,
	fixed: false,
	roughFloor
});
const atLeast = (minDays: number, roughFloor: number | null): InsightWindowRule => ({
	minDays,
	fixed: false,
	roughFloor
});
const exactly = (days: number): InsightWindowRule => ({
	minDays: days,
	fixed: true,
	roughFloor: null
});

/**
 * - Plain summaries of the range (averages, shares, scores) follow the range and
 *   show as a rough estimate from INSIGHT_ROUGH_MIN_DAYS days.
 * - Weekday vs weekend needs several weekends; food diversity counts weeks.
 * - The TDEE model and the forecast built on it look at the TDEE window only,
 *   whatever the range, and the plateau test at its own shorter one. Its deficit
 *   still comes from the TDEE window's estimate, so its data has to cover that.
 *   Their rough tier lives in `computeAdaptiveTDEE`, so the table carries none
 *   for them.
 * - Correlations need 7 or more pairs (or 5 nights per side) and keep their
 *   significance filters, so they get a wider window but no rough tier.
 * - NOVA counts entries (7 come within two or three days), so it follows the
 *   range without a rough tier. Omega averages days like the other summaries and
 *   reads them with the nutrient-adequacy rule, so it shares that card's tier.
 */
export const INSIGHT_WINDOWS: Record<InsightKind, InsightWindowRule> = {
	'nova-score': range(null),
	'omega-ratio': range(INSIGHT_ROUGH_MIN_DAYS),
	'dii-score': range(INSIGHT_ROUGH_MIN_DAYS),
	tef: range(INSIGHT_ROUGH_MIN_DAYS),
	'protein-distribution': range(INSIGHT_ROUGH_MIN_DAYS),
	'calorie-front-loading': range(INSIGHT_ROUGH_MIN_DAYS),
	'calorie-cycling': range(INSIGHT_ROUGH_MIN_DAYS),
	'meal-regularity': range(INSIGHT_ROUGH_MIN_DAYS),
	'eating-window': range(INSIGHT_ROUGH_MIN_DAYS),
	'meal-spacing': range(INSIGHT_ROUGH_MIN_DAYS),
	'meal-timing': range(null),
	'nutrient-adequacy': range(INSIGHT_ROUGH_MIN_DAYS),
	'weekday-weekend': atLeast(INSIGHT_WEEKDAY_WEEKEND_WINDOW_DAYS, INSIGHT_ROUGH_MIN_DAYS_PER_SIDE),
	'food-diversity': atLeast(INSIGHT_FOOD_DIVERSITY_WINDOW_DAYS, INSIGHT_ROUGH_MIN_WEEKS),
	'adaptive-tdee': exactly(TDEE_WINDOW_DAYS),
	'plateau-detection': exactly(PLATEAU_WINDOW_DAYS),
	'weight-forecast': exactly(TDEE_WINDOW_DAYS),
	'sodium-weight': atLeast(INSIGHT_CORRELATION_WINDOW_DAYS, null),
	'caloric-lag': atLeast(INSIGHT_CORRELATION_WINDOW_DAYS, null),
	'macro-impact': atLeast(INSIGHT_CORRELATION_WINDOW_DAYS, null),
	'meal-timing-weight': atLeast(INSIGHT_CORRELATION_WINDOW_DAYS, null),
	'micronutrient-gaps': atLeast(INSIGHT_CORRELATION_WINDOW_DAYS, null),
	'food-sleep': atLeast(INSIGHT_CORRELATION_WINDOW_DAYS, null),
	'nutrient-sleep': atLeast(INSIGHT_CORRELATION_WINDOW_DAYS, null),
	'pre-sleep-window': atLeast(INSIGHT_CORRELATION_WINDOW_DAYS, null),
	'caffeine-sleep': atLeast(INSIGHT_CORRELATION_WINDOW_DAYS, null)
};

/** Days of data `kind` is computed on when the screen shows the last `rangeDays` days. */
export function insightWindowDays(kind: InsightKind, rangeDays: number): number {
	const rule = INSIGHT_WINDOWS[kind];
	return rule.fixed ? rule.minDays : Math.max(rangeDays, rule.minDays);
}

/** Days the insights screen has to load so every insight finds its window in them. */
export function insightsLoadDays(rangeDays: number): number {
	return INSIGHT_KINDS.reduce((max, kind) => Math.max(max, insightWindowDays(kind, rangeDays)), 0);
}

/**
 * True when a result the analytics rated 'insufficient' still has enough data
 * for a rough estimate: at least the insight's rough floor, counted in its own
 * unit (days; weeks for food diversity; the smaller of weekdays and weekend days
 * for the weekday/weekend split). Shown as 'low' confidence with a warning.
 */
export function isRoughEstimate(
	kind: InsightKind,
	confidence: ConfidenceLevel,
	sampleSize: number
): boolean {
	const floor = INSIGHT_WINDOWS[kind].roughFloor;
	return confidence === 'insufficient' && floor !== null && sampleSize >= floor;
}
