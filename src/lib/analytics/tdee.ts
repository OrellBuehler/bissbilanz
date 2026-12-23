import { type ConfidenceLevel } from './correlation';
import { weightMovingAverage } from './moving-average';
import { studentT95 } from './stats';
import {
	KCAL_PER_KG_FAT,
	EXPENDITURE_PER_KG_KCAL_PER_DAY,
	PLATEAU_THRESHOLD_KG_PER_WEEK,
	PLATEAU_MIN_SPAN_DAYS,
	PLATEAU_WINDOW_DAYS,
	TDEE_WINDOW_DAYS,
	TDEE_MIN_WEIGH_INS,
	TDEE_MIN_CALORIE_DAYS,
	TDEE_ROUGH_MIN_WEIGH_INS,
	TDEE_ROUGH_MIN_SPAN_DAYS,
	TDEE_ROUGH_MIN_CALORIE_DAYS,
	TDEE_RANGE_MIN_HALF_WIDTH_KCAL,
	TDEE_RANGE_ROUND_KCAL
} from './constants.generated';

export type TDEEResult = {
	estimatedTDEE: number | null;
	trend: 'loss' | 'gain' | 'maintenance';
	avgIntake: number;
	weeklyRate: number;
	confidence: ConfidenceLevel;
	/** Weigh-ins in the window. */
	sampleSize: number;
	/** Days in the window with calories logged. */
	calorieDays: number;
	/** Calendar days spanned by the weigh-ins in the window (first to last, inclusive). */
	spanDays: number;
	/**
	 * Below the normal thresholds but above the rough floor, computed only when
	 * the caller asked for it (`allowRough`); `confidence` is then 'low'.
	 */
	roughEstimate: boolean;
	/** The estimate's 95% range (see `calorieRange`); null without an estimate and for a rough one. */
	rangeLow: number | null;
	rangeHigh: number | null;
};

export type PlateauResult = {
	isPlateaued: boolean;
	/** Calendar days spanned by the weights the plateau test ran on. */
	plateauDays: number;
	estimatedDeficit: number | null;
	/**
	 * The only "cause" the data can actually show is high day-to-day intake
	 * variance; metabolic adaptation and sodium-driven water retention are not
	 * identifiable from a scale plus a food log, so they are no longer asserted.
	 */
	cause: 'intake_variance' | 'none';
	confidence: ConfidenceLevel;
	sampleSize: number;
};

export type WeightForecast = {
	/** Trailing 7-day smoothed weight the projection is anchored on. */
	currentWeight: number | null;
	weeklyRate: number;
	day30: number | null;
	day60: number | null;
	day90: number | null;
	sampleSize: number;
	confidence: ConfidenceLevel;
	/** The weekly rate came from a rough TDEE estimate (see `TDEEResult.roughEstimate`). */
	roughEstimate: boolean;
};

type DatedWeight = { date: string; weightKg: number | null };
type DatedCalories = { date: string; calories: number | null };
type SmoothedPoint = { date: string; day: number; value: number };

const MIN_MAINTENANCE_KCAL = 1200;
const MAX_MAINTENANCE_KCAL = 5000;

function epochDay(date: string): number {
	return Math.floor(Date.parse(date + 'T00:00:00Z') / 86_400_000);
}

/**
 * OLS slope of value on calendar day (kg/day). Regressing on the date rather
 * than the row index keeps sparse logging from compressing time: weigh-ins on
 * days 1, 2, 3 and 14 are 13 days apart, not three rows.
 */
function slopePerDay(points: { day: number; value: number }[]): number {
	const n = points.length;
	const xMean = points.reduce((s, p) => s + p.day, 0) / n;
	const yMean = points.reduce((s, p) => s + p.value, 0) / n;
	let num = 0;
	let den = 0;
	for (const p of points) {
		const dx = p.day - xMean;
		num += dx * (p.value - yMean);
		den += dx * dx;
	}
	return den === 0 ? 0 : num / den;
}

export type CalorieRange = { low: number; high: number };

/**
 * 95% range of a maintenance estimate, from how far the weigh-ins scatter around
 * their own trend: the standard error of the OLS slope (kg/day) times the Student
 * quantile times `kcalPerKg`, at least TDEE_RANGE_MIN_HALF_WIDTH_KCAL either way
 * because a food log is never exact. Kept within the plausible 1200–5000 kcal and
 * rounded to TDEE_RANGE_ROUND_KCAL. Null below three weigh-ins and for an
 * estimate outside the plausible band.
 */
export function calorieRange(
	estimate: number,
	points: { day: number; value: number }[],
	kcalPerKg: number
): CalorieRange | null {
	const n = points.length;
	if (n < 3 || estimate < MIN_MAINTENANCE_KCAL || estimate > MAX_MAINTENANCE_KCAL) return null;
	const slope = slopePerDay(points);
	const xMean = points.reduce((s, p) => s + p.day, 0) / n;
	const yMean = points.reduce((s, p) => s + p.value, 0) / n;
	let ssr = 0;
	let sxx = 0;
	for (const p of points) {
		const dx = p.day - xMean;
		const residual = p.value - yMean - slope * dx;
		ssr += residual * residual;
		sxx += dx * dx;
	}
	const se = Math.sqrt(ssr / (n - 2) / sxx);
	const halfWidth = Math.max(TDEE_RANGE_MIN_HALF_WIDTH_KCAL, studentT95(n - 2) * se * kcalPerKg);
	const roundTo = (kcal: number) =>
		Math.round(kcal / TDEE_RANGE_ROUND_KCAL) * TDEE_RANGE_ROUND_KCAL;
	return {
		low: roundTo(Math.max(MIN_MAINTENANCE_KCAL, estimate - halfWidth)),
		high: roundTo(Math.min(MAX_MAINTENANCE_KCAL, estimate + halfWidth))
	};
}

/**
 * One weight per measured date (same-date entries collapse to the latest).
 * The slope is fitted to these raw points: over a window an OLS line is
 * already the least-squares smoother, and pre-smoothing with a trailing
 * average would only add lag bias at the window's start plus autocorrelated
 * residuals.
 */
export function measuredWeights(series: DatedWeight[]): SmoothedPoint[] {
	const measured = series
		.filter((e) => e.weightKg !== null)
		.map((e) => ({ date: e.date, weightKg: e.weightKg as number }));
	return weightMovingAverage(measured, 1).map((p) => ({
		date: p.date,
		day: epochDay(p.date),
		value: p.weightKg
	}));
}

/**
 * Trailing 7-calendar-day smoothed weights, one per measured date, for the
 * projection anchor. A single raw measurement carries ~0.5–2 kg of fluid and
 * glycogen noise, which the old forecast propagated into all three horizons.
 */
function smoothedWeights(series: DatedWeight[]): SmoothedPoint[] {
	const measured = series
		.filter((e) => e.weightKg !== null)
		.map((e) => ({ date: e.date, weightKg: e.weightKg as number }));
	return weightMovingAverage(measured, 7).map((p) => ({
		date: p.date,
		day: epochDay(p.date),
		value: p.movingAvg
	}));
}

function mean(values: number[]): number {
	return values.reduce((s, v) => s + v, 0) / values.length;
}

function stddev(values: number[]): number {
	const m = mean(values);
	const variance = values.reduce((s, v) => s + (v - m) ** 2, 0) / values.length;
	return Math.sqrt(variance);
}

function cutoffFromData(dates: string[], windowDays: number): string {
	if (dates.length === 0) return '';
	const maxDate = dates.sort().at(-1)!;
	const d = new Date(maxDate + 'T00:00:00Z');
	d.setUTCDate(d.getUTCDate() - windowDays);
	return d.toISOString().slice(0, 10);
}

/**
 * Exported so presentation code (AdaptiveTDEECard) can tell *which* of the two
 * requirements — weigh-ins or logged-calorie days — is actually blocking
 * `computeAdaptiveTDEE`'s `insufficient` verdict; `TDEEResult` itself only
 * carries `sampleSize` (weigh-ins), which can't distinguish the two.
 */
export function windowInputs(
	weightSeries: DatedWeight[],
	calorieSeries: DatedCalories[],
	windowDays: number
): { weights: SmoothedPoint[]; calories: number[] } {
	const allDates = [...weightSeries.map((e) => e.date), ...calorieSeries.map((e) => e.date)];
	const cutoff = cutoffFromData(allDates, windowDays);
	const weights = measuredWeights(weightSeries).filter((p) => p.date >= cutoff);
	const calories = calorieSeries
		.filter((e) => e.date >= cutoff && e.calories !== null)
		.map((e) => e.calories as number);
	return { weights, calories };
}

/**
 * Weekly weight change (kg/week) as the OLS slope over measured weigh-ins —
 * the same method computeAdaptiveTDEE uses — so headline rates and the TDEE
 * card agree. Null with fewer than two weigh-ins or a span under a week.
 */
export function weeklyWeightChange(series: DatedWeight[]): number | null {
	const points = measuredWeights(series);
	if (points.length < 2 || points[points.length - 1].day - points[0].day < 7) return null;
	return slopePerDay(points) * 7;
}

export type TDEEOptions = {
	/**
	 * Return a rough estimate (confidence 'low', `roughEstimate` set) when the
	 * window has fewer weigh-ins or logged days than the normal thresholds but at
	 * least TDEE_ROUGH_MIN_WEIGH_INS weigh-ins spanning TDEE_ROUGH_MIN_SPAN_DAYS
	 * days and TDEE_ROUGH_MIN_CALORIE_DAYS logged days. Off by default, so every
	 * existing caller keeps the old verdict; the insight cards opt in.
	 */
	allowRough?: boolean;
};

export function computeAdaptiveTDEE(
	weightSeries: DatedWeight[],
	calorieSeries: DatedCalories[],
	windowDays = TDEE_WINDOW_DAYS,
	options: TDEEOptions = {}
): TDEEResult {
	const { weights, calories } = windowInputs(weightSeries, calorieSeries, windowDays);
	const sampleSize = weights.length;
	const calorieDays = calories.length;
	const spanDays = weights.length > 0 ? weights[weights.length - 1].day - weights[0].day + 1 : 0;

	const normal = sampleSize >= TDEE_MIN_WEIGH_INS && calorieDays >= TDEE_MIN_CALORIE_DAYS;
	const rough =
		!normal &&
		options.allowRough === true &&
		sampleSize >= TDEE_ROUGH_MIN_WEIGH_INS &&
		spanDays >= TDEE_ROUGH_MIN_SPAN_DAYS &&
		calorieDays >= TDEE_ROUGH_MIN_CALORIE_DAYS;

	if (!normal && !rough) {
		return {
			estimatedTDEE: null,
			trend: 'maintenance',
			avgIntake: calories.length > 0 ? mean(calories) : 0,
			weeklyRate: 0,
			confidence: 'insufficient',
			sampleSize,
			calorieDays,
			spanDays,
			roughEstimate: false,
			rangeLow: null,
			rangeHigh: null
		};
	}

	const weeklyRate = slopePerDay(weights) * 7;
	const weeklyEnergyBalance = weeklyRate * KCAL_PER_KG_FAT;
	const avgDailyIntake = mean(calories);
	let estimatedTDEE = avgDailyIntake - weeklyEnergyBalance / 7;

	let confidence: ConfidenceLevel =
		rough || sampleSize < 14 ? 'low' : sampleSize >= 21 ? 'high' : 'medium';

	if (estimatedTDEE < MIN_MAINTENANCE_KCAL || estimatedTDEE > MAX_MAINTENANCE_KCAL) {
		estimatedTDEE = Math.max(MIN_MAINTENANCE_KCAL, Math.min(MAX_MAINTENANCE_KCAL, estimatedTDEE));
		confidence = 'low';
	}
	const range = rough ? null : calorieRange(estimatedTDEE, weights, KCAL_PER_KG_FAT);

	const trend: TDEEResult['trend'] =
		weeklyRate < -0.05 ? 'loss' : weeklyRate > 0.05 ? 'gain' : 'maintenance';

	return {
		estimatedTDEE,
		trend,
		avgIntake: avgDailyIntake,
		weeklyRate,
		confidence,
		sampleSize,
		calorieDays,
		spanDays,
		roughEstimate: rough,
		rangeLow: range?.low ?? null,
		rangeHigh: range?.high ?? null
	};
}

/** What a TDEE estimate below the rough floor still lacks; all zero/false once it can be shown. */
export type TDEEShortfall = { weighIns: number; calorieDays: number; span: boolean };

export function tdeeShortfall(result: TDEEResult): TDEEShortfall {
	if (result.confidence !== 'insufficient') return { weighIns: 0, calorieDays: 0, span: false };
	const weighIns = Math.max(0, TDEE_ROUGH_MIN_WEIGH_INS - result.sampleSize);
	return {
		weighIns,
		calorieDays: Math.max(0, TDEE_ROUGH_MIN_CALORIE_DAYS - result.calorieDays),
		span: weighIns === 0 && result.spanDays < TDEE_ROUGH_MIN_SPAN_DAYS
	};
}

/**
 * Looks at its own PLATEAU_WINDOW_DAYS, not at the longer TDEE window: a plateau
 * is about the latest two weeks, `estimatedTDEE` is the best estimate available.
 */
export function detectPlateau(
	weightSeries: DatedWeight[],
	calorieSeries: DatedCalories[],
	estimatedTDEE: number | null
): PlateauResult {
	const { weights, calories } = windowInputs(weightSeries, calorieSeries, PLATEAU_WINDOW_DAYS);
	const sampleSize = weights.length;
	const confidence: ConfidenceLevel =
		sampleSize >= 14 ? 'medium' : sampleSize >= 7 ? 'low' : 'insufficient';

	const notPlateaued = (conf: ConfidenceLevel): PlateauResult => ({
		isPlateaued: false,
		plateauDays: 0,
		estimatedDeficit: null,
		cause: 'none',
		confidence: conf,
		sampleSize
	});

	if (sampleSize < 3) return notPlateaued('insufficient');

	const spanDays = weights[weights.length - 1].day - weights[0].day + 1;
	// Fewer than seven weigh-ins over fewer than ten days cannot separate
	// "flat" from "not enough data": with ~0.5 kg of daily noise the slope's
	// own standard error is of the order of the plateau threshold there.
	if (sampleSize < 7 || spanDays < PLATEAU_MIN_SPAN_DAYS) return notPlateaued(confidence);

	const weeklyRate = slopePerDay(weights) * 7;
	if (Math.abs(weeklyRate) >= PLATEAU_THRESHOLD_KG_PER_WEEK) return notPlateaued(confidence);

	const estimatedDeficit =
		estimatedTDEE !== null && calories.length > 0 ? estimatedTDEE - mean(calories) : null;
	const cause: PlateauResult['cause'] =
		calories.length > 0 && stddev(calories) > 300 ? 'intake_variance' : 'none';

	return {
		isPlateaued: true,
		plateauDays: spanDays,
		estimatedDeficit,
		cause,
		confidence,
		sampleSize
	};
}

/**
 * Projects the smoothed current weight forward at `weeklyRate`, decelerating as
 * expenditure falls with mass: dW/dt = (I − TDEE(W)) / ρ with TDEE linear in W
 * (≈ 22 kcal/kg/day, Hall 2011) gives an exponential approach with time
 * constant τ = ρ / 22 ≈ 350 days, so a straight line overstates loss by ~12% at
 * 90 days. `rateConfidence` is the confidence of the rate estimate itself (from
 * the 28-day TDEE window), which is what the projection actually rests on.
 */
export function projectWeight(
	weightSeries: DatedWeight[],
	weeklyRate: number,
	rateConfidence?: ConfidenceLevel,
	rateRough = false
): WeightForecast {
	const smoothed = smoothedWeights(weightSeries);
	const currentWeight = smoothed.length > 0 ? smoothed[smoothed.length - 1].value : null;

	const sampleSize = smoothed.length;
	const confidence: ConfidenceLevel =
		rateConfidence ??
		(sampleSize > 21
			? 'high'
			: sampleSize > 14
				? 'medium'
				: sampleSize > 7
					? 'low'
					: 'insufficient');

	const tau = KCAL_PER_KG_FAT / EXPENDITURE_PER_KG_KCAL_PER_DAY;
	const dailyRate = weeklyRate / 7;
	const project = (days: number) =>
		currentWeight !== null ? currentWeight + dailyRate * tau * (1 - Math.exp(-days / tau)) : null;

	return {
		currentWeight,
		weeklyRate,
		day30: project(30),
		day60: project(60),
		day90: project(90),
		sampleSize,
		confidence,
		roughEstimate: rateRough
	};
}
