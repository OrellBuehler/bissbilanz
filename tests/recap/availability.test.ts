import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { announcedRecapYear, isRecapSettled, isRecapUnlocked } from '$lib/recap/availability';
import { activeShareItems, availableShareItems, DEFAULT_SHARE_ITEMS } from '$lib/recap/share';
import { buildRecap } from '$lib/recap/build';
import { fullDiary } from '../helpers/recap-diary';

describe('unlocking', () => {
	test('opens on 31 December and stays open', () => {
		expect(isRecapUnlocked(2026, '2026-12-30')).toBe(false);
		expect(isRecapUnlocked(2026, '2026-12-31')).toBe(true);
		expect(isRecapUnlocked(2026, '2029-05-01')).toBe(true);
	});

	test('there is none before the first year', () => {
		expect(isRecapUnlocked(2025, '2026-12-31')).toBe(false);
	});

	test('settles a week into the new year', () => {
		expect(isRecapSettled(2026, '2027-01-07')).toBe(false);
		expect(isRecapSettled(2026, '2027-01-08')).toBe(true);
	});
});

describe('share items', () => {
	const recap = buildRecap(fullDiary())!;

	test('health figures are off by default', () => {
		const items = activeShareItems(recap, null);
		expect(items).toEqual(DEFAULT_SHARE_ITEMS);
		for (const key of ['sleep', 'weight', 'supplements', 'fasting'])
			expect(items).not.toContain(key);
	});

	test('a stored choice wins, in card order, without unknown keys', () => {
		expect(activeShareItems(recap, ['sleep', 'days', 'mood'])).toEqual(['days', 'sleep']);
		expect(activeShareItems(recap, [])).toEqual([]);
	});

	test('a section without data cannot be shared', () => {
		expect(availableShareItems({ ...recap, sleep: null })).not.toContain('sleep');
		expect(activeShareItems({ ...recap, sleep: null }, ['sleep'])).toEqual([]);
	});
});

describe('the shared dates', () => {
	const fixture = JSON.parse(readFileSync('tests/fixtures/shared/recap-dates.json', 'utf8')) as {
		cases: { name: string; input: { year: number; today: string }; expected: unknown }[];
	};
	test.each(fixture.cases.map((c) => [c.name, c] as const))('%s', (_, { input, expected }) => {
		expect({
			unlocked: isRecapUnlocked(input.year, input.today),
			settled: isRecapSettled(input.year, input.today),
			announced: announcedRecapYear(input.today)
		}).toEqual(expected);
	});
});
