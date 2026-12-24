import { expect, test } from 'vitest';
import { LONGEST_KM, typedNumber } from '$lib/training/typed-number';
import { trainingSessionWriteSchema } from '$lib/server/validation/training';
import { sessionDoc, trainingId, trainingItem, trainingSet } from '../helpers/training';

test('a typed number stays within what a workout can hold', () => {
	expect(typedNumber(82.5)).toBe(82.5);
	expect(typedNumber(null)).toBeNull();
	expect(typedNumber(-5)).toBe(0);
	expect(typedNumber(-5, { signed: true })).toBe(-5);
	expect(typedNumber(20_000)).toBe(2000);
	expect(typedNumber(-20_000, { signed: true })).toBe(-1000);
});

test.each([1e9, -1e9])('the server takes a workout in which %d was typed everywhere', (typed) => {
	const number = Math.round(typedNumber(typed));
	const actual = {
		kg: typedNumber(typed, { signed: true }),
		reps: number,
		seconds: number * 60,
		secondsRight: number,
		meters: Math.round(typedNumber(typed, { largest: LONGEST_KM }) * 1000)
	};
	const doc = sessionDoc({
		items: [trainingItem(trainingId(1), [trainingSet(trainingId(2), { actual, target: null })])]
	});
	const written = trainingSessionWriteSchema.safeParse({
		date: '2026-03-02',
		startedAt: '2026-03-02T17:00:00.000Z',
		endedAt: null,
		doc
	});
	expect(written.error).toBeUndefined();
});
