import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import * as Sentry from '@sentry/sveltekit';
import { foodService } from '$lib/services/food-service.svelte';
import { askOff, offSearchTerm, type OffProduct } from '$lib/services/off-search';

vi.mock('@sentry/sveltekit', () => ({ captureException: vi.fn() }));
vi.mock('$lib/services/food-service.svelte', () => ({ foodService: { searchOff: vi.fn() } }));

const searchOff = vi.mocked(foodService.searchOff);
const captureException = vi.mocked(Sentry.captureException);

type Answer = Awaited<ReturnType<typeof foodService.searchOff>>;
const answer = (data: unknown) => ({ data }) as Answer;
const juice = { barcode: '7610', name: 'Orange juice' } as OffProduct;

const setOnline = (onLine: boolean) => vi.stubGlobal('navigator', { onLine });

beforeEach(() => setOnline(true));
afterEach(() => {
	vi.unstubAllGlobals();
	vi.resetAllMocks();
});

describe('offSearchTerm', () => {
	test('asks for the trimmed query from three characters', () => {
		expect(offSearchTerm('', true)).toBeNull();
		expect(offSearchTerm('mi', true)).toBeNull();
		expect(offSearchTerm(' mi ', true)).toBeNull();
		expect(offSearchTerm('mil', true)).toBe('mil');
		expect(offSearchTerm('  orange juice ', true)).toBe('orange juice');
	});

	test('asks nothing offline', () => {
		expect(offSearchTerm('milk', false)).toBeNull();
	});
});

describe('askOff', () => {
	test('hands over the hits', async () => {
		searchOff.mockResolvedValue(answer({ results: [juice], unavailable: false }));
		expect(await askOff('juice', 'test')).toEqual({ results: [juice], unavailable: false });
		expect(searchOff).toHaveBeenCalledExactlyOnceWith('juice');
	});

	test('tells nothing found from nothing answered', async () => {
		searchOff.mockResolvedValue(answer({ results: [] }));
		expect(await askOff('juice', 'test')).toEqual({ results: [], unavailable: false });

		searchOff.mockResolvedValue(answer({ results: [], unavailable: true }));
		expect(await askOff('juice', 'test')).toEqual({ results: [], unavailable: true });
	});

	test('older hits the server still had count as an answer', async () => {
		searchOff.mockResolvedValue(answer({ results: [juice], unavailable: true }));
		expect(await askOff('juice', 'test')).toEqual({ results: [juice], unavailable: false });
	});

	test('a refused request is unavailable, without a report', async () => {
		searchOff.mockResolvedValue(answer(undefined));
		expect(await askOff('juice', 'test')).toEqual({ results: [], unavailable: true });
		expect(captureException).not.toHaveBeenCalled();
	});

	test('a failed request is unavailable and reported, unless the device is offline', async () => {
		const failure = new Error('boom');
		searchOff.mockRejectedValue(failure);
		expect(await askOff('juice', 'foods.offSearch')).toEqual({ results: [], unavailable: true });
		expect(captureException).toHaveBeenCalledExactlyOnceWith(failure, {
			extra: { context: 'foods.offSearch' }
		});

		captureException.mockClear();
		setOnline(false);
		expect(await askOff('juice', 'foods.offSearch')).toEqual({ results: [], unavailable: true });
		expect(captureException).not.toHaveBeenCalled();
	});
});
