import { beforeEach, describe, expect, test, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const services = vi.hoisted(() => ({
	entryRefresh: vi.fn(async () => undefined),
	dayPropertiesRefresh: vi.fn(async () => null)
}));

vi.mock('$lib/services/entry-service.svelte', () => ({
	entryService: { refresh: services.entryRefresh }
}));
vi.mock('$lib/services/day-properties-service.svelte', () => ({
	dayPropertiesService: { refresh: services.dayPropertiesRefresh }
}));

const { refreshLogFoodDay, remainingKcalForDay } =
	await import('$lib/components/entries/log-food/day');

const SHEET_FILE = join(process.cwd(), 'src/lib/components/entries/LogFoodSheet.svelte');

const entry = (calories: number, servings = 1) => ({
	calories,
	protein: 0,
	carbs: 0,
	fat: 0,
	fiber: 0,
	servings
});

describe('Log food sheet day', () => {
	beforeEach(() => {
		services.entryRefresh.mockClear();
		services.dayPropertiesRefresh.mockClear();
	});

	test('refreshing a day pulls its entries and its properties, whose activity moves the goal', () => {
		refreshLogFoodDay('2026-12-01');

		expect(services.entryRefresh).toHaveBeenCalledWith('2026-12-01');
		expect(services.dayPropertiesRefresh).toHaveBeenCalledWith('2026-12-01');
	});

	test('every way the sheet picks a day refreshes it through refreshLogFoodDay', () => {
		const source = readFileSync(SHEET_FILE, 'utf8');

		// The opening request and the day picker both switch the day.
		expect(source.match(/refreshLogFoodDay\(date\)/g)).toHaveLength(2);
		expect(source).not.toMatch(/entryService\.refresh\(/);
		expect(source).not.toMatch(/dayPropertiesService\.refresh\(/);
	});

	test('remaining kcal are measured against the activity-adjusted goal', () => {
		const prefs = { activityGoalAdjustment: true, activityCreditPercent: 50 };

		// 2000 + 400 × 50 % = 2200, minus 1800 eaten (1500 + 2 × 150).
		expect(remainingKcalForDay(2000, 400, prefs, [entry(1500), entry(150, 2)])).toBe(400);
	});

	test('without the adjustment, or before preferences load, the base goal applies', () => {
		expect(
			remainingKcalForDay(2000, 400, { activityGoalAdjustment: false, activityCreditPercent: 50 }, [
				entry(1500)
			])
		).toBe(500);
		expect(remainingKcalForDay(2000, 400, undefined, [entry(1500)])).toBe(500);
	});

	test('a day without a goal has nothing left to show', () => {
		expect(remainingKcalForDay(undefined, 400, undefined, [entry(1500)])).toBeNull();
		expect(remainingKcalForDay(0, 400, undefined, [])).toBeNull();
	});
});
