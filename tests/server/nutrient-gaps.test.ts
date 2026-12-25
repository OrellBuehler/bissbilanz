import { describe, expect, test } from 'vitest';
import { buildNutrientGapReport } from '../../src/lib/server/nutrient-gaps';
import type { RdaNutrientEntry } from '../../src/lib/server/nutrient-insights';

const entry = (
	date: string,
	nutrients: Record<string, number | null>,
	overrides: Partial<RdaNutrientEntry> = {}
): RdaNutrientEntry => ({
	date,
	mealType: 'Dinner',
	eatenAt: `${date}T18:00:00.000Z`,
	foodId: 'food-1',
	recipeId: null,
	foodName: 'Spinach',
	calories: 500,
	protein: 20,
	servings: 1,
	supplement: false,
	nutrients,
	...overrides
});

const build = (entries: RdaNutrientEntry[], overrides: Record<string, unknown> = {}) =>
	buildNutrientGapReport({
		entries,
		sex: 'male',
		goals: null,
		minCoverage: 0.7,
		topContributors: 3,
		window: { startDate: '2026-02-01', endDate: '2026-02-28' },
		...overrides
	} as Parameters<typeof buildNutrientGapReport>[0]);

const rowFor = (report: ReturnType<typeof build>, key: string) =>
	report.nutrients.find((row) => row.key === key);

describe('buildNutrientGapReport', () => {
	test('reports a nutrient nothing carried as no_data rather than a zero intake', () => {
		const report = build([entry('2026-02-01', { vitaminC: 100, calcium: null })]);
		const calcium = report.unmeasured.find((row) => row.key === 'calcium');
		expect(calcium?.reason).toBe('no_data');
		expect(rowFor(report, 'calcium')).toBeUndefined();
	});

	test('drops a day whose coverage is below the floor instead of averaging it in', () => {
		// One measured entry among three, so calorie-weighted coverage is a third.
		const day = [
			entry('2026-02-01', { iron: 9 }),
			entry('2026-02-01', { iron: null }, { foodId: 'food-2', foodName: 'Rice' }),
			entry('2026-02-01', { iron: null }, { foodId: 'food-3', foodName: 'Oil' })
		];
		const report = build(day);
		const iron = report.unmeasured.find((row) => row.key === 'iron');
		expect(iron?.reason).toBe('low_coverage');
		expect(iron?.coverageAvg).toBeCloseTo(1 / 3, 5);
	});

	test('keeps a low-coverage day when the caller lowers the floor', () => {
		const day = [
			entry('2026-02-01', { iron: 9 }),
			entry('2026-02-01', { iron: null }, { foodId: 'food-2', foodName: 'Rice' })
		];
		const report = build(day, { minCoverage: 0.4 });
		expect(rowFor(report, 'iron')?.avgIntake).toBe(9);
	});

	describe('supplements', () => {
		const pill = (date: string, nutrients: Record<string, number | null>) =>
			entry(date, nutrients, {
				foodId: 'pill',
				foodName: 'Pill',
				calories: 0,
				protein: 0,
				supplement: true
			});
		const meal = (date: string, nutrients: Record<string, number | null> = {}) =>
			entry(date, { vitaminD: null, vitaminB6: null, sodium: null, ...nutrients });

		test('count as a lower bound over every logged day when the food carries no value', () => {
			const report = build([
				meal('2026-02-01'),
				pill('2026-02-01', { vitaminD: 7.5 }),
				meal('2026-02-02', { vitaminD: 1.5 }),
				entry('2026-02-02', { vitaminD: null }, { foodId: 'food-2' }),
				meal('2026-02-03')
			]);
			expect(report.unmeasured.map((row) => row.key)).not.toContain('vitaminD');
			expect(rowFor(report, 'vitaminD')).toMatchObject({
				lowerBound: true,
				avgIntake: 3,
				daysMeasured: 3,
				verdict: 'no_conclusion'
			});
			expect(rowFor(report, 'vitaminD')?.topContributors[0].name).toBe('Pill');
			expect(report.summary.noConclusion).toBeGreaterThan(0);
		});

		test('prove an adequate intake on their own', () => {
			const report = build([meal('2026-02-01'), pill('2026-02-01', { vitaminB6: 11 })]);
			expect(rowFor(report, 'vitaminB6')).toMatchObject({
				lowerBound: true,
				avgIntake: 11,
				verdict: 'likely_adequate',
				deficitPerDay: 0
			});
		});

		test('replace an average of a few measured days that missed them', () => {
			const report = build([
				meal('2026-02-01', { vitaminB6: 0.4 }),
				meal('2026-02-02'),
				pill('2026-02-02', { vitaminB6: 11 })
			]);
			expect(rowFor(report, 'vitaminB6')).toMatchObject({
				lowerBound: true,
				avgIntake: 5.7,
				daysMeasured: 2
			});
		});

		test('leave a fully measured average as it is', () => {
			const report = build([
				meal('2026-02-01', { vitaminB6: 1 }),
				pill('2026-02-01', { vitaminB6: 11 })
			]);
			expect(rowFor(report, 'vitaminB6')).toMatchObject({ avgIntake: 12, daysMeasured: 1 });
			expect(rowFor(report, 'vitaminB6')).not.toHaveProperty('lowerBound');
		});

		test('below the sodium ceiling prove nothing, above it they do', () => {
			const under = build([meal('2026-02-01'), pill('2026-02-01', { sodium: 300 })]);
			const over = build([meal('2026-02-01'), pill('2026-02-01', { sodium: 3000 })]);
			expect(rowFor(under, 'sodium')?.verdict).toBe('no_conclusion');
			expect(rowFor(over, 'sodium')?.verdict).toBe('above_limit');
		});

		test('compare niacin as niacin equivalents', () => {
			const report = build([
				meal('2026-02-01'),
				pill('2026-02-01', { vitaminB3: 10 }),
				meal('2026-02-02')
			]);
			const niacin = rowFor(report, 'vitaminB3');
			expect(niacin).toMatchObject({ lowerBound: true, avgIntake: 5, daysMeasured: 2 });
			expect(niacin?.assessedIntake).toBeCloseTo((10 + 20 / 6) / 2, 6);
		});

		test('that carry nothing leave the nutrient unmeasured', () => {
			const report = build([meal('2026-02-01'), pill('2026-02-01', { vitaminD: null })]);
			expect(report.unmeasured.map((row) => row.key)).toContain('vitaminD');
		});
	});

	test('fiber is never coverage-gated, being a non-null core macro', () => {
		const report = build([
			entry('2026-02-01', { fiber: 10, iron: null }),
			entry('2026-02-01', { fiber: 5, iron: null }, { foodId: 'food-2', foodName: 'Rice' })
		]);
		expect(rowFor(report, 'fiber')?.avgIntake).toBe(15);
	});

	test('treats sodium as a ceiling, so exceeding it is above_limit', () => {
		const over = build([entry('2026-02-01', { sodium: 4000 })]);
		const under = build([entry('2026-02-01', { sodium: 1500 })]);
		expect(rowFor(over, 'sodium')?.verdict).toBe('above_limit');
		expect(rowFor(over, 'sodium')?.deficitPerDay).toBeGreaterThan(0);
		expect(rowFor(under, 'sodium')?.verdict).toBe('likely_adequate');
		expect(rowFor(under, 'sodium')?.deficitPerDay).toBe(0);
	});

	test('a sodium goal replaces the reference ceiling', () => {
		const report = build([entry('2026-02-01', { sodium: 2000 })], {
			goals: { sodiumGoal: 1500, fiberGoal: 30 }
		});
		const sodium = rowFor(report, 'sodium');
		expect(sodium?.target).toBe(1500);
		expect(sodium?.referenceSource).toBe('user_goal');
		expect(sodium?.verdict).toBe('above_limit');
	});

	test('a fiber goal replaces the energy-scaled reference', () => {
		const report = build([entry('2026-02-01', { fiber: 20 })], {
			goals: { fiberGoal: 40, sodiumGoal: null }
		});
		const fiber = rowFor(report, 'fiber');
		expect(fiber?.target).toBe(40);
		expect(fiber?.referenceSource).toBe('user_goal');
		expect(fiber?.deficitPerDay).toBe(20);
	});

	test('reports depends_on_sex when the references disagree and sex is unknown', () => {
		const report = build([entry('2026-02-01', { iron: 12 })], { sex: null });
		expect(rowFor(report, 'iron')?.verdict).toBe('depends_on_sex');
		expect(rowFor(report, 'iron')?.targetHigh).toBeGreaterThan(
			rowFor(report, 'iron')?.targetLow ?? 0
		);
	});

	test('sorts the worst shortfall first and adequate nutrients last', () => {
		const report = build([entry('2026-02-01', { vitaminC: 1, vitaminD: 100 })]);
		const keys = report.nutrients.map((row) => row.key);
		expect(keys.indexOf('vitaminC')).toBeLessThan(keys.indexOf('vitaminD'));
	});

	test('names the foods that supplied a nutrient, with their share', () => {
		const report = build([
			entry('2026-02-01', { iron: 8 }),
			entry('2026-02-01', { iron: 2 }, { foodId: 'food-2', foodName: 'Rice' })
		]);
		const contributors = rowFor(report, 'iron')?.topContributors ?? [];
		expect(contributors[0].name).toBe('Spinach');
		expect(contributors[0].sharePct).toBeCloseTo(80, 5);
		expect(contributors[1].name).toBe('Rice');
	});

	test('omits contributors when the caller asks for none', () => {
		const report = build([entry('2026-02-01', { iron: 8 })], { topContributors: 0 });
		expect(rowFor(report, 'iron')?.topContributors).toEqual([]);
	});

	test('summary counts every nutrient exactly once', () => {
		const report = build([entry('2026-02-01', { vitaminC: 100 })]);
		const counted = Object.entries(report.summary)
			.filter(([key]) => key !== 'unmeasured')
			.reduce((sum, [, value]) => sum + value, 0);
		expect(counted).toBe(report.nutrients.length);
		expect(report.summary.unmeasured).toBe(report.unmeasured.length);
	});

	test('handles an empty range without dividing by zero', () => {
		const report = build([]);
		expect(report.avgCalories).toBe(0);
		expect(report.nutrients).toEqual([]);
		expect(report.unmeasured.length).toBeGreaterThan(0);
		expect(report.daysLogged).toBe(0);
	});

	describe('niacin equivalents', () => {
		const niacin = (value: number | null, protein: number, overrides = {}) =>
			entry('2026-02-01', { vitaminB3: value }, { protein, ...overrides });

		test('judges niacin as niacin plus a sixth of the protein, keeping the logged niacin', () => {
			const report = build([niacin(14, 90)]);
			expect(rowFor(report, 'vitaminB3')).toMatchObject({
				avgIntake: 14,
				assessedIntake: 29,
				intakeBasis: 'niacin_equivalents',
				target: 16,
				verdict: 'likely_adequate',
				deficitPerDay: 0
			});
			expect(rowFor(report, 'vitaminB3')?.pct).toBeCloseTo((29 / 16) * 100, 9);
		});

		test('the same niacin alone would have been uncertain', () => {
			const report = build([niacin(14, 0)]);
			expect(rowFor(report, 'vitaminB3')).toMatchObject({
				avgIntake: 14,
				assessedIntake: 14,
				verdict: 'uncertain',
				deficitPerDay: 2
			});
		});

		test('a low niacin and protein intake is still likely inadequate, by the estimate', () => {
			const report = build([niacin(5, 12)]);
			expect(rowFor(report, 'vitaminB3')).toMatchObject({
				assessedIntake: 7,
				verdict: 'likely_inadequate',
				deficitPerDay: 9
			});
		});

		test('adds the protein of every entry of the day', () => {
			const report = build([
				niacin(5, 20),
				niacin(5, 40, { foodId: 'food-2', foodName: 'Chicken' })
			]);
			expect(rowFor(report, 'vitaminB3')).toMatchObject({ avgIntake: 10, assessedIntake: 20 });
		});

		test('averages the estimate over the measured days only', () => {
			const report = build([
				entry('2026-02-01', { vitaminB3: 10 }, { protein: 60 }),
				entry('2026-02-02', { vitaminB3: null }, { protein: 120 }),
				entry('2026-02-03', { vitaminB3: 4 }, { protein: 0 })
			]);
			const row = rowFor(report, 'vitaminB3');
			expect(row?.daysMeasured).toBe(2);
			expect(row?.avgIntake).toBe(7);
			expect(row?.assessedIntake).toBe(12);
		});

		test('no niacin data at all stays no_data, however much protein was eaten', () => {
			const report = build([niacin(null, 150)]);
			expect(rowFor(report, 'vitaminB3')).toBeUndefined();
			expect(report.unmeasured.find((row) => row.key === 'vitaminB3')?.reason).toBe('no_data');
		});

		test('a day with too little niacin coverage stays low_coverage, however much protein', () => {
			const report = build([
				niacin(6, 10),
				niacin(null, 140, { foodId: 'food-2', foodName: 'Steak', calories: 1500 })
			]);
			expect(rowFor(report, 'vitaminB3')).toBeUndefined();
			expect(report.unmeasured.find((row) => row.key === 'vitaminB3')?.reason).toBe('low_coverage');
		});

		test('compares niacin with the Swiss value scaled by the energy eaten', () => {
			const report = build([niacin(5, 60, { calories: 2000 })], { referenceSet: 'ch' });
			const row = rowFor(report, 'vitaminB3');
			expect(row?.target).toBeCloseTo(13.3888, 9);
			expect(row).toMatchObject({
				assessedIntake: 15,
				referenceSet: 'ch',
				verdict: 'likely_adequate'
			});
		});

		test('compares a custom niacin value with the same estimate', () => {
			const report = build([niacin(10, 60)], {
				referenceSet: 'custom',
				customReferences: { vitaminB3: 20 }
			});
			expect(rowFor(report, 'vitaminB3')).toMatchObject({
				avgIntake: 10,
				assessedIntake: 20,
				intakeBasis: 'niacin_equivalents',
				target: 20,
				referenceSet: 'custom',
				verdict: 'likely_adequate',
				deficitPerDay: 0
			});
			expect(rowFor(report, 'vitaminB3')?.pct).toBeCloseTo(100, 9);
		});

		test('ranks the contributors by the preformed niacin they supplied', () => {
			const report = build([
				niacin(2, 80, { foodName: 'Chicken' }),
				niacin(6, 5, { foodId: 'food-2', foodName: 'Peanuts' })
			]);
			const contributors = rowFor(report, 'vitaminB3')?.topContributors ?? [];
			expect(contributors.map((c) => c.name)).toEqual(['Peanuts', 'Chicken']);
			expect(contributors[0].totalAmount).toBe(6);
		});

		test('leaves every other row without an estimate', () => {
			const report = build([niacin(14, 90)]);
			const iron = entry('2026-02-01', { iron: 9 }, { protein: 90 });
			const other = rowFor(build([iron]), 'iron');
			expect(other).toBeDefined();
			expect(other).not.toHaveProperty('assessedIntake');
			expect(other).not.toHaveProperty('intakeBasis');
			expect(other?.avgIntake).toBe(9);
			expect(report.nutrients.filter((row) => 'intakeBasis' in row)).toHaveLength(1);
		});
	});

	describe('reference sets', () => {
		test('defaults to the US table and names it on the report and every row', () => {
			const report = build([entry('2026-02-01', { vitaminC: 80 })]);
			expect(report.referenceSet).toBe('us');
			expect(rowFor(report, 'vitaminC')).toMatchObject({
				target: 90,
				referenceSet: 'us',
				verdict: 'uncertain'
			});
		});

		test('reads an unknown set as US', () => {
			const report = build([entry('2026-02-01', { vitaminC: 80 })], { referenceSet: 'eu' });
			expect(report.referenceSet).toBe('us');
			expect(rowFor(report, 'vitaminC')?.target).toBe(90);
		});

		test('compares with the Swiss values and falls back to US for chromium', () => {
			const report = build(
				[entry('2026-02-01', { vitaminC: 100, chromium: 40, calcium: 700, vitaminD: 1 })],
				{ referenceSet: 'ch' }
			);
			expect(report.referenceSet).toBe('ch');
			expect(rowFor(report, 'vitaminC')).toMatchObject({
				target: 110,
				referenceType: 'rda',
				referenceSource: 'iom',
				referenceSet: 'ch',
				verdict: 'uncertain'
			});
			expect(rowFor(report, 'calcium')).toMatchObject({
				target: 950,
				verdict: 'likely_inadequate'
			});
			expect(rowFor(report, 'vitaminD')).toMatchObject({ target: 15, verdict: 'uncertain' });
			expect(rowFor(report, 'chromium')).toMatchObject({
				target: 35,
				referenceSet: 'us',
				verdict: 'likely_adequate'
			});
		});

		test('scales the Swiss energy-dependent values with the mean intake', () => {
			const report = build([entry('2026-02-01', { vitaminB1: 0.1 }, { calories: 2000 })], {
				referenceSet: 'ch',
				sex: null
			});
			const thiamin = rowFor(report, 'vitaminB1');
			expect(thiamin?.target).toBeCloseTo(0.8368, 9);
			expect(thiamin?.verdict).toBe('uncertain');
		});

		test('uses custom values where set, the same for both sexes', () => {
			const report = build([entry('2026-02-01', { iron: 9, zinc: 7.5, sodium: 1600 })], {
				referenceSet: 'custom',
				sex: null,
				customReferences: { iron: 18, sodium: 1500, nonsense: 4 }
			});
			expect(report.referenceSet).toBe('custom');
			expect(rowFor(report, 'iron')).toMatchObject({
				target: 18,
				targetLow: 18,
				targetHigh: 18,
				referenceType: 'ai',
				referenceSet: 'custom',
				verdict: 'no_conclusion'
			});
			expect(rowFor(report, 'sodium')).toMatchObject({
				referenceType: 'cdrr',
				referenceSet: 'custom',
				verdict: 'above_limit',
				deficitPerDay: 100
			});
			expect(rowFor(report, 'zinc')).toMatchObject({
				referenceSet: 'us',
				verdict: 'depends_on_sex'
			});
		});

		test('a goal override keeps precedence and names no set', () => {
			const report = build([entry('2026-02-01', { sodium: 1800 })], {
				referenceSet: 'custom',
				customReferences: { sodium: 1500 },
				goals: { sodiumGoal: 2000 }
			});
			expect(rowFor(report, 'sodium')).toMatchObject({
				target: 2000,
				referenceSource: 'user_goal',
				referenceSet: null,
				verdict: 'likely_adequate'
			});
		});
	});
});
