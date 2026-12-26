import { describe, test, expect } from 'vitest';
import {
	computeAdaptiveTDEE,
	detectPlateau,
	projectWeight,
	tdeeShortfall,
	weeklyWeightChange
} from '$lib/analytics/tdee';

function makeWeightSeries(days: number, startKg: number, dailyChange: number) {
	const today = new Date();
	today.setUTCHours(0, 0, 0, 0);
	return Array.from({ length: days }, (_, i) => {
		const d = new Date(today);
		d.setUTCDate(d.getUTCDate() - (days - 1 - i));
		return {
			date: d.toISOString().slice(0, 10),
			weightKg: startKg + i * dailyChange
		};
	});
}

function makeCalorieSeries(days: number, kcal: number) {
	const today = new Date();
	today.setUTCHours(0, 0, 0, 0);
	return Array.from({ length: days }, (_, i) => {
		const d = new Date(today);
		d.setUTCDate(d.getUTCDate() - (days - 1 - i));
		return {
			date: d.toISOString().slice(0, 10),
			calories: kcal
		};
	});
}

describe('computeAdaptiveTDEE', () => {
	test('estimates TDEE for a weight loss scenario', () => {
		// 0.5 kg/week loss = ~71g/day, 7700 kcal/kg → deficit ~550 kcal/day
		// intake 2000 → TDEE ≈ 2550
		const weeklyLossKg = 0.5;
		const dailyChange = -weeklyLossKg / 7;
		const weights = makeWeightSeries(14, 80, dailyChange);
		const calories = makeCalorieSeries(14, 2000);

		const result = computeAdaptiveTDEE(weights, calories, 14);

		expect(result.estimatedTDEE).not.toBeNull();
		expect(result.estimatedTDEE!).toBeGreaterThan(2400);
		expect(result.estimatedTDEE!).toBeLessThan(2700);
		expect(result.trend).toBe('loss');
		expect(result.avgIntake).toBeCloseTo(2000);
		expect(result.weeklyRate).toBeCloseTo(-0.5, 1);
	});

	test('returns null TDEE with insufficient weight data', () => {
		const weights = makeWeightSeries(3, 80, -0.07);
		const calories = makeCalorieSeries(14, 2000);

		const result = computeAdaptiveTDEE(weights, calories, 14);

		expect(result.estimatedTDEE).toBeNull();
		expect(result.confidence).toBe('insufficient');
	});

	test('returns null TDEE with insufficient calorie data', () => {
		const weights = makeWeightSeries(14, 80, -0.07);
		const calories = makeCalorieSeries(5, 2000);

		const result = computeAdaptiveTDEE(weights, calories, 14);

		expect(result.estimatedTDEE).toBeNull();
		expect(result.confidence).toBe('insufficient');
	});

	test('clamps TDEE below 1200 and sets confidence to low', () => {
		// Extreme gain scenario that would push TDEE very low
		// huge gain + low intake forces clamping
		const weights = makeWeightSeries(14, 60, 1.0); // +7kg/week
		const calories = makeCalorieSeries(14, 1500);

		const result = computeAdaptiveTDEE(weights, calories, 14);

		expect(result.estimatedTDEE).toBe(1200);
		expect(result.confidence).toBe('low');
	});

	test('clamps TDEE above 5000 and sets confidence to low', () => {
		// extreme loss + high intake forces TDEE above 5000
		const weights = makeWeightSeries(14, 100, -1.0); // -7kg/week
		const calories = makeCalorieSeries(14, 4000);

		const result = computeAdaptiveTDEE(weights, calories, 14);

		expect(result.estimatedTDEE).toBe(5000);
		expect(result.confidence).toBe('low');
	});

	test('trend is maintenance when weekly rate is near zero', () => {
		const weights = makeWeightSeries(14, 80, 0);
		const calories = makeCalorieSeries(14, 2200);

		const result = computeAdaptiveTDEE(weights, calories, 14);

		expect(result.trend).toBe('maintenance');
	});

	test('trend is gain when weight is increasing', () => {
		const weights = makeWeightSeries(14, 75, 0.1);
		const calories = makeCalorieSeries(14, 2800);

		const result = computeAdaptiveTDEE(weights, calories, 14);

		expect(result.trend).toBe('gain');
	});
});

describe('computeAdaptiveTDEE range', () => {
	const day = (i: number) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
	const noisy = (days: number[], dailyChange = -0.05) =>
		days.map((i) => ({
			date: day(i),
			weightKg: 80 + dailyChange * i + (i % 2 === 0 ? 0.6 : -0.6)
		}));
	const all = Array.from({ length: 28 }, (_, i) => i);
	const calories = all.map((i) => ({ date: day(i), calories: 2100 }));

	test('uses 28 days by default and reaches high confidence', () => {
		const long = Array.from({ length: 60 }, (_, i) => i);
		const result = computeAdaptiveTDEE(
			noisy(long),
			long.map((i) => ({ date: day(i), calories: 2100 }))
		);

		expect(result.sampleSize).toBe(29);
		expect(result.confidence).toBe('high');
	});

	test('spans the 95% interval of the slope, rounded to 50', () => {
		const result = computeAdaptiveTDEE(noisy(all), calories);

		// numpy: slope se 0.014539 kg/day, t(26) = 2.0555, 7700 kcal/kg: 2520 +-230 kcal.
		expect(result.estimatedTDEE!).toBeCloseTo(2520.4, 1);
		expect(result.rangeLow).toBe(2300);
		expect(result.rangeHigh).toBe(2750);
	});

	test('never claims to be closer than 150 kcal', () => {
		const flat = all.map((i) => ({ date: day(i), weightKg: 78 }));
		const result = computeAdaptiveTDEE(flat, calories);

		expect(result.estimatedTDEE).toBe(2100);
		expect(result.rangeLow).toBe(1950);
		expect(result.rangeHigh).toBe(2250);
	});

	test('few weigh-ins widen the range', () => {
		const wide = computeAdaptiveTDEE(noisy([0, 7, 13, 20, 27]), calories);
		const narrow = computeAdaptiveTDEE(noisy(all), calories);

		expect(wide.rangeHigh! - wide.rangeLow!).toBeGreaterThan(narrow.rangeHigh! - narrow.rangeLow!);
	});

	test('stays within the plausible band', () => {
		const gaining = all.map((i) => ({ date: day(i), weightKg: 60 + 0.4 * i }));
		const clamped = computeAdaptiveTDEE(gaining, calories);

		expect(clamped.estimatedTDEE).toBe(1200);
		expect(clamped.rangeLow).toBe(1200);
		expect(clamped.rangeHigh).toBe(1350);
	});

	test('is null without an estimate and for a rough one', () => {
		const rough = computeAdaptiveTDEE(noisy([0, 7, 14]), calories, 28, { allowRough: true });
		expect(rough.roughEstimate).toBe(true);
		expect(rough.rangeLow).toBeNull();
		expect(rough.rangeHigh).toBeNull();

		const none = computeAdaptiveTDEE([], calories);
		expect(none.rangeLow).toBeNull();
		expect(none.rangeHigh).toBeNull();
	});
});

describe('computeAdaptiveTDEE rough estimates', () => {
	// Weigh-ins on days 0, 4 and 8 of a nine-day loss of 0.5 kg/week.
	const sparse = () => {
		const all = makeWeightSeries(9, 80, -0.5 / 7);
		return [all[0], all[4], all[8]];
	};

	test('stays insufficient below the normal thresholds unless asked', () => {
		const result = computeAdaptiveTDEE(sparse(), makeCalorieSeries(6, 2000), 14);

		expect(result.estimatedTDEE).toBeNull();
		expect(result.confidence).toBe('insufficient');
		expect(result.roughEstimate).toBe(false);
		expect(result.calorieDays).toBe(6);
		expect(result.spanDays).toBe(9);
	});

	test('estimates roughly from 3 weigh-ins over a week and 5 logged days', () => {
		const result = computeAdaptiveTDEE(sparse(), makeCalorieSeries(5, 2000), 14, {
			allowRough: true
		});

		expect(result.roughEstimate).toBe(true);
		expect(result.confidence).toBe('low');
		expect(result.estimatedTDEE!).toBeGreaterThan(2400);
		expect(result.estimatedTDEE!).toBeLessThan(2700);
	});

	test('keeps the hard floor: weigh-ins within less than a week', () => {
		const close = makeWeightSeries(5, 80, -0.07).slice(0, 3);
		const result = computeAdaptiveTDEE(close, makeCalorieSeries(6, 2000), 14, {
			allowRough: true
		});

		expect(result.confidence).toBe('insufficient');
		expect(tdeeShortfall(result)).toEqual({ weighIns: 0, calorieDays: 0, span: true });
	});

	test('keeps the hard floor: two weigh-ins, four logged days', () => {
		const result = computeAdaptiveTDEE(sparse().slice(1), makeCalorieSeries(4, 2000), 14, {
			allowRough: true
		});

		expect(result.confidence).toBe('insufficient');
		expect(tdeeShortfall(result)).toEqual({ weighIns: 1, calorieDays: 1, span: false });
	});

	test('a normal estimate is never marked rough', () => {
		const result = computeAdaptiveTDEE(
			makeWeightSeries(14, 80, -0.07),
			makeCalorieSeries(14, 2000),
			14,
			{ allowRough: true }
		);

		expect(result.roughEstimate).toBe(false);
		expect(result.confidence).toBe('medium');
		expect(tdeeShortfall(result)).toEqual({ weighIns: 0, calorieDays: 0, span: false });
	});

	test('the forecast carries the rough flag of its rate', () => {
		const forecast = projectWeight(sparse(), -0.5, 'low', true);

		expect(forecast.roughEstimate).toBe(true);
		expect(forecast.confidence).toBe('low');
		expect(projectWeight(sparse(), -0.5, 'low').roughEstimate).toBe(false);
	});
});

describe('detectPlateau', () => {
	test('detects plateau with flat weight', () => {
		const weights = makeWeightSeries(14, 80, 0);
		const calories = makeCalorieSeries(14, 1800);

		const result = detectPlateau(weights, calories, 2200);

		expect(result.isPlateaued).toBe(true);
		expect(result.plateauDays).toBe(14);
		expect(result.estimatedDeficit).toBeCloseTo(400);
		// A deficit with a flat scale is not evidence of adaptation; no cause is asserted.
		expect(result.cause).toBe('none');
	});

	test('does not call a short window a plateau', () => {
		const weights = makeWeightSeries(6, 80, 0);
		const calories = makeCalorieSeries(14, 1800);

		const result = detectPlateau(weights, calories, 2200);

		expect(result.isPlateaued).toBe(false);
	});

	test('sparse weigh-ins are regressed on the date, not the row index', () => {
		// Four points over 13 days losing 0.05 kg/day: a row-index fit would see
		// the same drop compressed into three steps and report ~4x the rate.
		const dense = makeWeightSeries(14, 80, -0.05);
		const sparse = [dense[0], dense[1], dense[2], dense[13]];
		const calories = makeCalorieSeries(14, 2000);

		const tdee = computeAdaptiveTDEE([...sparse, dense[5]], calories, 14);
		expect(tdee.weeklyRate).toBeCloseTo(-0.35, 5);
	});

	test('does not flag plateau during normal weight loss', () => {
		const weights = makeWeightSeries(14, 80, -0.05); // ~0.35kg/week
		const calories = makeCalorieSeries(14, 1800);

		const result = detectPlateau(weights, calories, 2200);

		expect(result.isPlateaued).toBe(false);
	});

	test('returns insufficient confidence with too little data', () => {
		const weights = makeWeightSeries(2, 80, 0);
		const calories = makeCalorieSeries(2, 1800);

		const result = detectPlateau(weights, calories, 2200);

		expect(result.isPlateaued).toBe(false);
		expect(result.confidence).toBe('insufficient');
	});

	test('classifies cause as intake_variance when calorie stddev is high', () => {
		const weights = makeWeightSeries(14, 80, 0);
		const today = new Date();
		today.setUTCHours(0, 0, 0, 0);
		const calories = Array.from({ length: 14 }, (_, i) => {
			const d = new Date(today);
			d.setUTCDate(d.getUTCDate() - (13 - i));
			return { date: d.toISOString().slice(0, 10), calories: i % 2 === 0 ? 1200 : 2800 };
		});

		const result = detectPlateau(weights, calories, 2200);

		expect(result.isPlateaued).toBe(true);
		expect(result.cause).toBe('intake_variance');
	});
});

describe('detectPlateau window', () => {
	// The verdicts of the build that ran both the estimate and the plateau test on
	// 14 days; the longer TDEE window must not move them.
	const day = (i: number) => new Date(Date.UTC(2025, 0, 1 + i)).toISOString().slice(0, 10);
	const series = (kg: (i: number) => number, kcal: (i: number) => number) => ({
		weights: Array.from({ length: 40 }, (_, i) => ({ date: day(i), weightKg: kg(i) })),
		calories: Array.from({ length: 40 }, (_, i) => ({ date: day(i), calories: kcal(i) }))
	});
	const wobble = (i: number) => 0.3 * Math.sin(i * 1.7);

	test('a flat fortnight after a loss is a plateau', () => {
		const { weights, calories } = series(
			(i) => 82 - 0.09 * Math.min(i, 25) + wobble(i),
			(i) => (i < 25 && i % 2 === 0 ? 3200 : 2050)
		);

		expect(detectPlateau(weights, calories, 2450)).toEqual({
			isPlateaued: true,
			plateauDays: 15,
			estimatedDeficit: 400,
			cause: 'none',
			confidence: 'medium',
			sampleSize: 15
		});
	});

	test('a loss that started two weeks ago is none', () => {
		const { weights, calories } = series(
			(i) => 80 - 0.07 * Math.max(0, i - 25) + wobble(i),
			(i) => (i < 25 ? 2400 : 1900 + (i % 2) * 100)
		);

		expect(detectPlateau(weights, calories, 2450)).toEqual({
			isPlateaued: false,
			plateauDays: 0,
			estimatedDeficit: null,
			cause: 'none',
			confidence: 'medium',
			sampleSize: 15
		});
	});
});

describe('projectWeight', () => {
	test('projects from the smoothed anchor along a decelerating curve', () => {
		const weights = makeWeightSeries(22, 80, -0.07);
		const weeklyRate = -0.5;

		const result = projectWeight(weights, weeklyRate);

		// Anchor is the trailing 7-day mean, not the last (noisy) raw point.
		const lastSeven = weights.slice(-7).map((w) => w.weightKg);
		expect(result.currentWeight).toBeCloseTo(lastSeven.reduce((s, v) => s + v, 0) / 7, 9);

		// Linear extrapolation is the upper bound on the change; the curve bends
		// as expenditure falls with mass (τ = 7700 / 22 = 350 days).
		const tau = 7700 / 22;
		const expected = (days: number) =>
			result.currentWeight! + (weeklyRate / 7) * tau * (1 - Math.exp(-days / tau));
		expect(result.day30).toBeCloseTo(expected(30), 9);
		expect(result.day60).toBeCloseTo(expected(60), 9);
		expect(result.day90).toBeCloseTo(expected(90), 9);
		const linear90 = result.currentWeight! + (weeklyRate * 90) / 7;
		expect(result.day90!).toBeGreaterThan(linear90);
		expect(result.day90!).toBeLessThan(result.currentWeight!);
		expect(result.confidence).toBe('high');
	});

	test("carries the rate estimate's confidence when given", () => {
		const weights = makeWeightSeries(22, 80, -0.07);
		const result = projectWeight(weights, -0.5, 'low');
		expect(result.confidence).toBe('low');
	});

	test('returns null projections when no weight data', () => {
		const result = projectWeight([], -0.5);

		expect(result.currentWeight).toBeNull();
		expect(result.day30).toBeNull();
		expect(result.day60).toBeNull();
		expect(result.day90).toBeNull();
		expect(result.confidence).toBe('insufficient');
	});

	test('returns low confidence with sparse weight data', () => {
		const weights = makeWeightSeries(10, 80, -0.07);

		const result = projectWeight(weights, -0.5);

		expect(result.confidence).toBe('low');
	});
});

describe('weeklyWeightChange', () => {
	test('returns the regression slope per week', () => {
		expect(weeklyWeightChange(makeWeightSeries(15, 80, -0.1))).toBeCloseTo(-0.7, 9);
	});

	test('ignores missing weigh-ins', () => {
		const series = makeWeightSeries(15, 80, 0.05).map((p, i) =>
			i % 3 === 1 ? { ...p, weightKg: null } : p
		);
		expect(weeklyWeightChange(series)).toBeCloseTo(0.35, 9);
	});

	test('needs at least a week between weigh-ins', () => {
		expect(weeklyWeightChange(makeWeightSeries(7, 80, 0.1))).toBeNull();
		expect(weeklyWeightChange([{ date: '2026-01-01', weightKg: 80 }])).toBeNull();
	});
});
