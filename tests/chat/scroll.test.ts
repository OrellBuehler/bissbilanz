import { describe, expect, it } from 'vitest';
import { FOLLOW_THRESHOLD_PX, isNearBottom } from '$lib/chat/scroll';

describe('isNearBottom', () => {
	it('is true at the very end', () => {
		expect(isNearBottom(2000, 1200, 800)).toBe(true);
	});

	it('is true within the threshold and false beyond it', () => {
		expect(isNearBottom(2000, 1200 - FOLLOW_THRESHOLD_PX, 800)).toBe(true);
		expect(isNearBottom(2000, 1200 - FOLLOW_THRESHOLD_PX - 1, 800)).toBe(false);
	});

	it('is true when everything fits on one screen', () => {
		expect(isNearBottom(600, 0, 800)).toBe(true);
	});

	it('takes a custom threshold', () => {
		expect(isNearBottom(2000, 1000, 800, 300)).toBe(true);
		expect(isNearBottom(2000, 1000, 800, 100)).toBe(false);
	});
});
