import { describe, expect, test } from 'vitest';
import { easeInOut, easeInOutTime, easeOut, enter, enterTitle, span } from '$lib/recap/motion';

describe('motion', () => {
	test('a span runs from 0 to 1 and stays there', () => {
		expect([0, 1, 2, 3, 9].map((t) => span(t, 1, 2))).toEqual([0, 0, 0.5, 1, 1]);
	});

	test('the curves start at 0, end at 1 and never turn back', () => {
		for (const ease of [easeOut, easeInOut]) {
			const values = Array.from({ length: 21 }, (_, i) => ease(i / 20));
			expect([values[0], values[20], ease(-1), ease(2)]).toEqual([0, 1, 0, 1]);
			expect([...values].sort((a, b) => a - b)).toEqual(values);
		}
		expect(easeInOut(0.5)).toBe(0.5);
	});

	test('the time of a point is where the curve reaches it', () => {
		for (const p of [0, 0.1, 0.5, 0.73, 1]) expect(easeInOut(easeInOutTime(p))).toBeCloseTo(p);
		expect([easeInOutTime(-1), easeInOutTime(2)]).toEqual([0, 1]);
	});

	test('an entrance starts hidden and leaves no style behind', () => {
		for (const style of [enter, enterTitle]) {
			expect(style(0, 1)).toContain('opacity:0;transform:translateY(28px)');
			expect(style(1.8, 1)).toBe('');
		}
		expect(enterTitle(0, 0)).toContain('clip-path:inset(-10% 0 100% 0)');
	});
});
