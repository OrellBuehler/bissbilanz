import { describe, expect, test } from 'vitest';
import {
	buildMaintenanceReport,
	calculateMaintenance,
	maintenanceRange,
	KCAL_PER_KG_FAT,
	KCAL_PER_KG_MUSCLE
} from '../../src/lib/utils/maintenance';

describe('calculateMaintenance', () => {
	test('calculates maintenance from weight loss (issue example)', () => {
		const result = calculateMaintenance({
			weightChangeKg: -2,
			avgDailyCalories: 1800,
			days: 28,
			muscleRatio: 0.3
		});

		expect(result).not.toBeNull();
		expect(result!.fatMassKg).toBe(1.4);
		expect(result!.muscleMassKg).toBe(0.6);
		expect(result!.fatCalories).toBe(10780);
		expect(result!.muscleCalories).toBe(1080);
		expect(result!.totalEnergyBalance).toBe(11860);
		expect(result!.dailyDeficit).toBe(424);
		expect(result!.maintenanceCalories).toBe(2224);
	});

	test('calculates maintenance from weight gain', () => {
		const result = calculateMaintenance({
			weightChangeKg: 1,
			avgDailyCalories: 2500,
			days: 14,
			muscleRatio: 0.3
		});

		expect(result).not.toBeNull();
		expect(result!.totalEnergyBalance).toBeLessThan(0);
		expect(result!.maintenanceCalories).toBeLessThan(2500);
	});

	test('handles zero weight change', () => {
		const result = calculateMaintenance({
			weightChangeKg: 0,
			avgDailyCalories: 2000,
			days: 28
		});

		expect(result).not.toBeNull();
		expect(result!.maintenanceCalories).toBe(2000);
		expect(result!.dailyDeficit).toBe(0);
	});

	test('uses default muscle ratio of 0.3', () => {
		const result = calculateMaintenance({
			weightChangeKg: -1,
			avgDailyCalories: 2000,
			days: 7
		});

		expect(result).not.toBeNull();
		expect(result!.muscleRatio).toBe(0.3);
		expect(result!.fatMassKg).toBe(0.7);
		expect(result!.muscleMassKg).toBe(0.3);
	});

	test('returns null for zero days', () => {
		const result = calculateMaintenance({
			weightChangeKg: -1,
			avgDailyCalories: 2000,
			days: 0
		});

		expect(result).toBeNull();
	});

	test('returns null for negative calories', () => {
		const result = calculateMaintenance({
			weightChangeKg: -1,
			avgDailyCalories: -100,
			days: 7
		});

		expect(result).toBeNull();
	});

	test('custom muscle ratio', () => {
		const result = calculateMaintenance({
			weightChangeKg: -1,
			avgDailyCalories: 2000,
			days: 7,
			muscleRatio: 0.5
		});

		expect(result).not.toBeNull();
		expect(result!.fatMassKg).toBe(0.5);
		expect(result!.muscleMassKg).toBe(0.5);
		expect(result!.fatCalories).toBe(KCAL_PER_KG_FAT * 0.5);
		expect(result!.muscleCalories).toBe(KCAL_PER_KG_MUSCLE * 0.5);
	});

	test('energy constants are correct', () => {
		expect(KCAL_PER_KG_FAT).toBe(7700);
		expect(KCAL_PER_KG_MUSCLE).toBe(1800);
	});
});

describe('buildMaintenanceReport', () => {
	const entry = (date: string, calories: number) => ({
		date,
		calories,
		protein: 0,
		carbs: 0,
		fat: 0,
		fiber: 0,
		servings: 1
	});
	const base = {
		weights: [{ weightKg: 80 }, { weightKg: 79 }],
		fastingDays: [] as string[],
		startDate: '2026-02-01',
		endDate: '2026-02-28'
	};

	test('needs two weights', () => {
		const report = buildMaintenanceReport({ ...base, weights: [{ weightKg: 80 }], entries: [] });
		expect(report).toMatchObject({ error: 'insufficient_data' });
	});

	test('needs at least one logged day', () => {
		const report = buildMaintenanceReport({ ...base, entries: [] });
		expect(report).toMatchObject({ error: 'insufficient_data' });
	});

	test('rejects a zero-length range', () => {
		const report = buildMaintenanceReport({
			...base,
			endDate: base.startDate,
			entries: [entry('2026-02-01', 2000)]
		});
		expect(report).toMatchObject({ error: 'invalid_range' });
	});

	test('averages intake over the logged days (fasting days as zeros), not the calendar', () => {
		const report = buildMaintenanceReport({
			...base,
			fastingDays: ['2026-02-03'],
			entries: [entry('2026-02-01', 2800), entry('2026-02-01', 1400), entry('2026-02-02', 1400)]
		});
		if ('error' in report) throw new Error(report.message);
		expect(report.meta).toMatchObject({
			weightEntries: 2,
			foodEntryDays: 3,
			totalDays: 28,
			firstWeight: 80,
			lastWeight: 79
		});
		expect(report.meta.coverage).toBeCloseTo(3 / 28);
		// 4200 + 1400 + 0 (fasting) over the three logged days; the 25 unlogged
		// days are unknown, not zero-calorie days.
		expect(report.result.avgDailyCalories).toBe(Math.round(5600 / 3));
		expect(report.result.weightChangeKg).toBe(-1);
		expect(report.result.days).toBe(27);
	});

	test('smooths the weight endpoints and rescales the change to the full interval', () => {
		const weights = [
			{ entryDate: '2026-02-01', weightKg: 80.6 },
			{ entryDate: '2026-02-02', weightKg: 79.8 },
			{ entryDate: '2026-02-03', weightKg: 80.2 },
			{ entryDate: '2026-02-26', weightKg: 79.4 },
			{ entryDate: '2026-02-27', weightKg: 78.6 },
			{ entryDate: '2026-02-28', weightKg: 79.0 }
		];
		const report = buildMaintenanceReport({
			...base,
			weights,
			entries: [entry('2026-02-01', 2000), entry('2026-02-02', 2000)]
		});
		if ('error' in report) throw new Error(report.message);
		// Anchors are the means of the first and last three days (80.2 and 79.0),
		// 25 days apart on average, scaled to the 27-day interval.
		expect(report.meta.firstWeight).toBeCloseTo(80.2, 9);
		expect(report.meta.lastWeight).toBeCloseTo(79.0, 9);
		expect(report.result.weightChangeKg).toBeCloseTo((-1.2 * 27) / 25, 9);
	});

	test('gives the estimate a range from the scatter of the dated weigh-ins', () => {
		const weights = Array.from({ length: 28 }, (_, i) => ({
			entryDate: `2026-02-${String(i + 1).padStart(2, '0')}`,
			weightKg: 80 - 0.05 * i + (i % 2 === 0 ? 0.8 : -0.8)
		}));
		const report = buildMaintenanceReport({
			...base,
			weights,
			entries: [entry('2026-02-01', 2000)]
		});
		if ('error' in report) throw new Error(report.message);
		const { maintenanceCalories, rangeLow, rangeHigh } = report.result;
		// numpy: slope se 0.019386 kg/day, t(26) = 2.0555, 5930 kcal/kg: +-236.3 kcal.
		expect(rangeLow).toBe(Math.round((maintenanceCalories - 236.3) / 50) * 50);
		expect(rangeHigh).toBe(Math.round((maintenanceCalories + 236.3) / 50) * 50);
	});

	test('uses the energy per kg of the chosen muscle share', () => {
		const weights = Array.from({ length: 10 }, (_, i) => ({
			entryDate: `2026-02-${String(1 + i * 3).padStart(2, '0')}`,
			weightKg: 80 + (i % 2 === 0 ? 0.6 : -0.6)
		}));
		const fat = maintenanceRange(weights, 2400, 0)!;
		const muscle = maintenanceRange(weights, 2400, 1)!;
		expect(fat.high - fat.low).toBeGreaterThan(muscle.high - muscle.low);
		expect(muscle.high - muscle.low).toBeGreaterThanOrEqual(300);
	});

	test('has no range without dates, on two weigh-ins, within a week or outside the plausible band', () => {
		const dated = (days: number[]) =>
			days.map((d) => ({ entryDate: `2026-02-${String(d).padStart(2, '0')}`, weightKg: 80 }));
		expect(maintenanceRange([{ weightKg: 80 }, ...dated([10, 20])], 2400)).toBeNull();
		expect(maintenanceRange(dated([1, 20]), 2400)).toBeNull();
		expect(maintenanceRange(dated([1, 3, 6]), 2400)).toBeNull();
		expect(maintenanceRange(dated([1, 3, 7]), 2400)).toEqual({ low: 2250, high: 2550 });
		expect(maintenanceRange(dated([1, 3, 7]), 900)).toBeNull();
	});

	test('falls back to raw endpoints when the weights carry no dates', () => {
		const report = buildMaintenanceReport({
			...base,
			entries: [entry('2026-02-01', 2000)]
		});
		if ('error' in report) throw new Error(report.message);
		expect(report.meta.firstWeight).toBe(80);
		expect(report.meta.lastWeight).toBe(79);
		expect(report.result.weightChangeKg).toBe(-1);
		expect(report.result.rangeLow).toBeNull();
		expect(report.result.rangeHigh).toBeNull();
	});
});
