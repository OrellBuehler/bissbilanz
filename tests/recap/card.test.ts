import { beforeAll, describe, expect, test } from 'vitest';
import { baseLocale, overwriteGetLocale } from '$lib/paraglide/runtime';
import { buildRecap } from '$lib/recap/build';
import { cardItemSummary, cardRows, rowText } from '$lib/recap/card';
import { bigNumber, clockTime, hoursMinutes, recapDate } from '$lib/recap/format';
import { SHARE_ITEMS } from '$lib/recap/share';
import { fullDiary } from '../helpers/recap-diary';

const recap = buildRecap(fullDiary())!;

beforeAll(() => {
	overwriteGetLocale(() => baseLocale);
	return () => overwriteGetLocale(() => baseLocale);
});

describe('card rows', () => {
	test('every line has text when its section has data', () => {
		for (const { key } of SHARE_ITEMS) {
			const rows = cardRows(recap, key);
			expect(rows.length, key).toBeGreaterThan(0);
			for (const row of rows) expect(rowText(row), key).not.toBe('');
			expect(cardItemSummary(recap, key).label, key).not.toBe('');
		}
	});

	test('a section without data has no line', () => {
		const bare = { ...recap, sleep: null, weight: null, water: null, foods: null };
		for (const key of ['sleep', 'weight', 'water', 'topFood'] as const)
			expect(cardRows(bare, key)).toEqual([]);
	});

	test('weight carries its sign', () => {
		const at = (changeKg: number) =>
			rowText(cardRows({ ...recap, weight: { ...recap.weight!, changeKg } }, 'weight')[0]);
		expect(at(-2.7)).toBe('−2.7 kg');
		expect(at(1)).toBe('+1.0 kg');
		expect(at(0)).toBe('0.0 kg');
	});
});

describe('formats', () => {
	test('English', () => {
		expect(bigNumber(1234567)).toBe('1,234,567');
		expect(bigNumber(7.46, 1)).toBe('7.5');
		expect(recapDate(2026, 212)).toBe('1 August');
	});

	test('German', () => {
		overwriteGetLocale(() => 'de');
		expect(bigNumber(1234567)).toBe('1’234’567');
		expect(bigNumber(7.46, 1)).toBe('7,5');
		expect(recapDate(2026, 212)).toBe('1. August');
		overwriteGetLocale(() => baseLocale);
	});

	test('times', () => {
		expect(clockTime(738)).toBe('12:18');
		expect(clockTime(5)).toBe('00:05');
		expect(hoursMinutes(456)).toBe('7\u00a0h\u00a036\u00a0min');
	});
});
