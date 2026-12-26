import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const sentry = vi.hoisted(() => ({ captureException: vi.fn() }));
vi.mock('@sentry/sveltekit', () => sentry);
vi.mock('$app/env', () => ({ browser: true, building: false, dev: true, version: 'test' }));

const STORAGE = 'bissbilanz_rating_prompt_v1';
let stored: Map<string, string>;

const openStore = async () => {
	vi.resetModules();
	return import('$lib/stores/rating-prompt.svelte');
};

beforeEach(() => {
	sentry.captureException.mockClear();
	stored = new Map();
	vi.stubGlobal('localStorage', {
		getItem: (key: string) => stored.get(key) ?? null,
		setItem: (key: string, value: string) => void stored.set(key, value)
	});
});
afterEach(() => vi.unstubAllGlobals());

describe('what this device asked already', () => {
	test('starts empty and remembers each answered item once, across visits', async () => {
		const first = await openStore();
		expect(first.ratingPromptState).toEqual({ answeredOn: null, asked: [] });
		first.settleRatingPrompt('curry', '2026-12-25');
		first.settleRatingPrompt('chili', '2026-12-26');
		first.settleRatingPrompt('curry', '2026-12-27');

		const next = await openStore();
		expect(next.ratingPromptState).toEqual({
			answeredOn: '2026-12-27',
			asked: ['chili', 'curry']
		});
	});

	test('keeps the newest 500 items', async () => {
		const store = await openStore();
		for (let i = 0; i < 502; i++) store.settleRatingPrompt(`food-${i}`, '2026-12-26');
		expect(store.ratingPromptState.asked).toHaveLength(500);
		expect(store.ratingPromptState.asked[0]).toBe('food-2');
	});

	test.each([
		['null', { answeredOn: null, asked: [] }],
		['{"answeredOn":5,"asked":"curry"}', { answeredOn: null, asked: [] }],
		['{"answeredOn":"2026-12-26","asked":["a",1]}', { answeredOn: '2026-12-26', asked: ['a'] }]
	])('reads %s leniently', async (value, expected) => {
		stored.set(STORAGE, value);
		expect((await openStore()).ratingPromptState).toEqual(expected);
		expect(sentry.captureException).not.toHaveBeenCalled();
	});

	test('unreadable storage starts empty and a full one still settles this visit', async () => {
		stored.set(STORAGE, '{');
		const store = await openStore();
		expect(store.ratingPromptState).toEqual({ answeredOn: null, asked: [] });
		vi.stubGlobal('localStorage', {
			setItem: () => {
				throw new Error('quota');
			}
		});
		store.settleRatingPrompt('curry', '2026-12-26');
		expect(store.ratingPromptState.asked).toEqual(['curry']);
		expect(sentry.captureException).toHaveBeenCalledTimes(2);
	});
});
