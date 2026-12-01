import { describe, expect, it } from 'vitest';
import { closeLogFood, logFood, openLogFood } from '../log-food.svelte';

describe('log food store', () => {
	it('opens the sheet with the request and counts each request', () => {
		const before = logFood.seq;
		openLogFood({ mealType: 'Lunch', date: '2026-03-15', foodId: 'f1' });
		expect(logFood.open).toBe(true);
		expect(logFood.request).toEqual({ mealType: 'Lunch', date: '2026-03-15', foodId: 'f1' });
		expect(logFood.seq).toBe(before + 1);

		openLogFood();
		expect(logFood.request).toEqual({});
		expect(logFood.seq).toBe(before + 2);
	});

	it('keeps the sheet closed for a scan, which opens the scanner first', () => {
		closeLogFood();
		openLogFood({ scan: true });
		expect(logFood.open).toBe(false);
		expect(logFood.request.scan).toBe(true);
	});

	it('closes the sheet', () => {
		openLogFood();
		closeLogFood();
		expect(logFood.open).toBe(false);
	});
});
