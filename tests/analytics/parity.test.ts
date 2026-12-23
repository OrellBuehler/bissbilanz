import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { pearsonCorrelation } from '../../src/lib/analytics/correlation';
import { movingAverage, weightMovingAverage } from '../../src/lib/analytics/moving-average';
import { computeAdaptiveTDEE, detectPlateau, projectWeight } from '../../src/lib/analytics/tdee';
import {
	insightWindowDays,
	insightsLoadDays,
	isRoughEstimate
} from '../../src/lib/analytics/insight-windows';
import { aggregateDailyNutrientTotals } from '../../src/lib/analytics/aggregation';
import {
	calculateMaintenance,
	maintenanceRange,
	smoothedWeightChange
} from '../../src/lib/utils/maintenance';
import {
	normalCdf,
	studentT95,
	studentTwoSidedP,
	welchTTest,
	benjaminiHochberg,
	fisherCI95
} from '../../src/lib/analytics/stats';
import {
	circularMeanMinutes,
	circularStdMinutes,
	eatingDayOf
} from '../../src/lib/analytics/local-time';
import { computeTEF, computeDIIScore } from '../../src/lib/analytics/food-quality';
import { extractMealTimingPatterns } from '../../src/lib/analytics/meal-timing';
import { computeCalorieFrontLoading } from '../../src/lib/analytics/calorie-patterns';
import { computeCaffeineSleepCutoff } from '../../src/lib/analytics/caffeine-sleep';
import { computeMealRegularity } from '../../src/lib/analytics/meal-regularity';
import { computeNOVAScore, computeOmegaRatio } from '../../src/lib/analytics/food-quality';
import { computeFoodDiversity } from '../../src/lib/analytics/food-diversity';
import { suggestRecipes } from '../../src/lib/analytics/recipe-suggestions';
import { computeCalorieCycling } from '../../src/lib/analytics/calorie-patterns';
import { computeCaloricLag } from '../../src/lib/analytics/caloric-lag';
import { computeProteinDistribution } from '../../src/lib/analytics/protein-distribution';
import { computeProteinPerDay } from '../../src/lib/analytics/protein-per-day';
import { computeSodiumWeightCorrelation } from '../../src/lib/analytics/sodium-weight';
import { computeWeekdayWeekendSplit } from '../../src/lib/analytics/weekday-weekend';
import { computeNutrientOutcomeCorrelations } from '../../src/lib/analytics/nutrient-correlation';
import { detectFoodSleepPatterns } from '../../src/lib/analytics/food-sleep';
import { getConfidenceLevel } from '../../src/lib/analytics/correlation';
import { localMinutesOfDay } from '../../src/lib/analytics/local-time';
import { nullDiv, nullSum } from '../../src/lib/analytics/aggregation';
import { classifyGoalOutcome } from '../../src/lib/analytics/goal-adherence';
import { assessAdequacy } from '../../src/lib/analytics/nutrient-reference';
import { RDA_VALUES } from '../../src/lib/analytics/constants.generated';

/**
 * Cross-language golden-vector parity. The same frozen fixtures are asserted by
 * the Kotlin shared module (mobile/shared/.../AnalyticsParityTest.kt), so this
 * file and that one together fail CI if the server's TS analytics and the mobile
 * apps' Kotlin analytics ever diverge. See analytics-parity/README.md.
 */

type GoldenCase = { fn: string; name: string; input: Record<string, unknown>; expected: unknown };
type GoldenFile = { cases: GoldenCase[] };

const golden: GoldenFile = JSON.parse(
	readFileSync(resolve(__dirname, '../../analytics-parity/fixtures/golden-vectors.json'), 'utf-8')
);

function runFn(fn: string, input: any): unknown {
	switch (fn) {
		case 'pearsonCorrelation':
			return pearsonCorrelation(input.x, input.y);
		case 'movingAverage':
			return movingAverage(input.series, input.windowSize);
		case 'weightMovingAverage':
			return weightMovingAverage(input.entries, input.windowDays);
		case 'computeAdaptiveTDEE':
			return computeAdaptiveTDEE(input.weightSeries, input.calorieSeries, input.windowDays, {
				allowRough: input.allowRough === true
			});
		case 'detectPlateau':
			return detectPlateau(input.weightSeries, input.calorieSeries, input.estimatedTDEE);
		case 'projectWeight':
			return projectWeight(
				input.weightSeries,
				input.weeklyRate,
				input.rateConfidence,
				input.rateRough === true
			);
		case 'calculateMaintenance':
			return calculateMaintenance(input);
		case 'maintenanceRange':
			return maintenanceRange(input.weights, input.maintenanceCalories, input.muscleRatio);
		case 'smoothedWeightChange':
			return smoothedWeightChange(input.weights, input.days);
		case 'normalCdf':
			return normalCdf(input.z);
		case 'studentTwoSidedP':
			return studentTwoSidedP(input.t, input.df);
		case 'studentT95':
			return studentT95(input.df);
		case 'welchTTest':
			return welchTTest(input.a, input.b);
		case 'benjaminiHochberg':
			return benjaminiHochberg(input.pValues);
		case 'fisherCI95':
			return fisherCI95(input.r, input.n);
		case 'circularMeanMinutes':
			return circularMeanMinutes(input.values);
		case 'circularStdMinutes':
			return circularStdMinutes(input.values);
		case 'eatingDayOf':
			return eatingDayOf(input.isoString, input.timeZone);
		case 'aggregateDailyNutrientTotals':
			return aggregateDailyNutrientTotals(input.entries, input.foods, input.recipes);
		case 'computeTEF':
			return computeTEF(input.dailyNutrients);
		case 'computeDIIScore':
			return computeDIIScore(input.dailyNutrients);
		case 'extractMealTimingPatterns':
			return extractMealTimingPatterns(input.entries, input.timeZone);
		case 'computeCalorieFrontLoading':
			return computeCalorieFrontLoading(input.entries, input.timeZone, input.cutoffHour);
		case 'computeCaffeineSleepCutoff':
			return computeCaffeineSleepCutoff(input.caffeineEntries, input.sleepData, input.timeZone);
		case 'computeMealRegularity':
			return computeMealRegularity(input.entries, input.timeZone);
		case 'computeNOVAScore':
			return computeNOVAScore(input.entries);
		case 'computeOmegaRatio':
			return computeOmegaRatio(input.dailyNutrients, input.biologicalSex ?? null);
		case 'assessAdequacy': {
			const entry = RDA_VALUES.find((r) => r.nutrientKey === input.nutrientKey);
			if (!entry) throw new Error('No RDA row for ' + input.nutrientKey);
			return assessAdequacy(entry, input.intake, input.biologicalSex, input.avgCalories);
		}
		case 'suggestRecipes':
			return suggestRecipes(input.remaining, input.candidates, input.limit);
		case 'computeFoodDiversity':
			return computeFoodDiversity(input.entries);
		case 'computeCalorieCycling':
			return computeCalorieCycling(input.dailyNutrients);
		case 'computeCaloricLag':
			return computeCaloricLag(input.dailyCalories, input.dailyWeight, input.maxLag);
		case 'computeProteinDistribution':
			return computeProteinDistribution(input.entries, input.threshold);
		case 'computeProteinPerDay':
			return computeProteinPerDay(input.entries, input.bodyWeightKg, input.mealOrder);
		case 'computeSodiumWeightCorrelation':
			return computeSodiumWeightCorrelation(
				input.dailyNutrients,
				input.weightSeries,
				undefined,
				input.ceilingMg
			);
		case 'computeWeekdayWeekendSplit':
			return computeWeekdayWeekendSplit(input.dailyNutrients);
		case 'computeNutrientOutcomeCorrelations':
			return computeNutrientOutcomeCorrelations(
				input.dailyNutrients,
				input.outcomes,
				input.lagDays
			);
		case 'detectFoodSleepPatterns':
			return detectFoodSleepPatterns(input.eveningFoods, input.sleepData, input.minOccurrences);
		case 'getConfidenceLevel':
			return getConfidenceLevel(input.sampleSize);
		case 'localMinutesOfDay':
			return localMinutesOfDay(input.isoString, input.timeZone);
		case 'nullDiv':
			return nullDiv(input.a, input.b);
		case 'classifyGoalOutcome':
			return classifyGoalOutcome(input.rule, input.value, input.goal);
		case 'nullSum':
			return nullSum(input.values);
		case 'insightWindowDays':
			return insightWindowDays(input.kind, input.rangeDays);
		case 'insightsLoadDays':
			return insightsLoadDays(input.rangeDays);
		case 'isRoughEstimate':
			return isRoughEstimate(input.kind, input.confidence, input.sampleSize);
		default:
			throw new Error(`Unknown fn in fixtures: ${fn}`);
	}
}

// Tolerance rule shared verbatim with the Kotlin harness: pValue is an absolute
// 1e-7 (it flows through an iterative beta approximation); every other number is
// a relative 1e-9 scaled by magnitude. Non-numbers must match exactly.
function numbersClose(actual: number, expected: number, key: string): boolean {
	if (Number.isNaN(actual) && Number.isNaN(expected)) return true;
	const tol = key === 'pValue' ? 1e-7 : 1e-9 * Math.max(1, Math.abs(expected));
	return Math.abs(actual - expected) <= tol;
}

function assertMatches(actual: any, expected: any, path: string, key = ''): void {
	if (expected === null || expected === undefined) {
		expect(actual ?? null, `${path} should be null`).toBe(null);
		return;
	}
	if (typeof expected === 'number') {
		expect(typeof actual, `${path} type`).toBe('number');
		expect(
			numbersClose(actual, expected, key),
			`${path}: expected ${expected}, got ${actual}`
		).toBe(true);
		return;
	}
	if (Array.isArray(expected)) {
		expect(Array.isArray(actual), `${path} should be array`).toBe(true);
		expect(actual.length, `${path} length`).toBe(expected.length);
		expected.forEach((v, i) => assertMatches(actual[i], v, `${path}[${i}]`, key));
		return;
	}
	if (typeof expected === 'object') {
		for (const k of Object.keys(expected)) {
			assertMatches(actual?.[k], expected[k], `${path}.${k}`, k);
		}
		return;
	}
	expect(actual, `${path}`).toBe(expected); // string / boolean
}

describe('analytics golden-vector parity (TypeScript)', () => {
	it('has cases to check', () => {
		expect(golden.cases.length).toBeGreaterThan(0);
	});

	for (const c of golden.cases) {
		it(`${c.fn}/${c.name}`, () => {
			const actual = runFn(c.fn, c.input);
			assertMatches(actual, c.expected, `${c.fn}/${c.name}`);
		});
	}
});
