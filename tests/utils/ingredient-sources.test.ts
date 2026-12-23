import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import * as Sentry from '@sentry/sveltekit';
import type { DexieFood } from '$lib/db/types';
import {
	EXTERNAL_DEBOUNCE_MS,
	adoptPick,
	externalTerm,
	offeredSwiss,
	pickKey,
	startExternalSearch,
	type ExternalHits
} from '$lib/components/recipes/ingredient-sources';
import { OFF_SEARCH_PAUSE_MS, type OffProduct } from '$lib/services/off-search';
import { foodService, type SwissFoodProduct } from '$lib/services/food-service.svelte';

vi.mock('@sentry/sveltekit', () => ({ captureException: vi.fn() }));
vi.mock('$lib/services/food-service.svelte', () => ({
	foodService: {
		searchSwiss: vi.fn(),
		searchOff: vi.fn(),
		saveFromSwiss: vi.fn(),
		saveFromOFF: vi.fn()
	}
}));

const searchSwiss = vi.mocked(foodService.searchSwiss);
const searchOff = vi.mocked(foodService.searchOff);
const saveFromSwiss = vi.mocked(foodService.saveFromSwiss);
const saveFromOFF = vi.mocked(foodService.saveFromOFF);
const captureException = vi.mocked(Sentry.captureException);

const swiss = (id: string, name: string) => ({ id, name }) as SwissFoodProduct;
const off = (barcode: string) => ({ barcode, name: `Product ${barcode}` }) as OffProduct;
const ownFood = (id: string) => ({ id, servingUnit: 'ml' }) as DexieFood;

const swissAnswer = (results: SwissFoodProduct[]) =>
	({ data: { results, unavailable: false } }) as Awaited<
		ReturnType<typeof foodService.searchSwiss>
	>;
const offAnswer = (results: OffProduct[]) =>
	({ data: { results } }) as Awaited<ReturnType<typeof foodService.searchOff>>;
const noAnswer = { data: undefined, error: { error: 'Too many requests' } } as unknown as Awaited<
	ReturnType<typeof foodService.searchSwiss>
>;

const setOnline = (onLine: boolean) => vi.stubGlobal('navigator', { onLine });

beforeEach(() => {
	vi.useFakeTimers();
	setOnline(true);
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	vi.resetAllMocks();
});

describe('externalTerm', () => {
	test('asks for the trimmed query once it has two characters', () => {
		expect(externalTerm('m', 0, true)).toBeNull();
		expect(externalTerm(' m ', 0, true)).toBeNull();
		expect(externalTerm('', 0, true)).toBeNull();
		expect(externalTerm('mi', 0, true)).toBe('mi');
		expect(externalTerm('  milch ', 0, true)).toBe('milch');
		expect(externalTerm('7a', 0, true)).toBe('7a');
	});

	test('asks only while the own foods are few', () => {
		expect(externalTerm('milch', 4, true)).toBe('milch');
		expect(externalTerm('milch', 5, true)).toBeNull();
		expect(externalTerm('milch', 50, true)).toBeNull();
	});

	test('asks nothing offline', () => {
		expect(externalTerm('milch', 0, false)).toBeNull();
	});
});

describe('offeredSwiss', () => {
	test('drops hits named like an own food, ignoring case', () => {
		const hits = [swiss('1', 'Vollmilch'), swiss('2', 'Äpfel, roh'), swiss('3', 'Butter')];
		const own = [{ name: 'VOLLMILCH' }, { name: 'äpfel, roh' }];
		expect(offeredSwiss(hits, own).map((hit) => hit.id)).toEqual(['3']);
	});

	test('lists each food once, in the order of the answer', () => {
		const hits = [swiss('2', 'Butter'), swiss('1', 'Rahm'), swiss('2', 'Butter')];
		expect(offeredSwiss(hits, []).map((hit) => hit.id)).toEqual(['2', '1']);
	});
});

describe('pickKey', () => {
	test('tells the sources and their products apart', () => {
		expect(pickKey({ kind: 'swiss', product: swiss('290', 'Ei') })).toBe('swiss:290');
		expect(pickKey({ kind: 'off', product: off('7610') })).toBe('off:7610');
	});
});

describe('startExternalSearch', () => {
	const run = (term = 'milch') => {
		const updates: ExternalHits[] = [];
		const cancel = startExternalSearch(term, 'de', (hits) => updates.push(hits));
		return { updates, cancel, last: () => updates[updates.length - 1] };
	};

	test('shows both sources loading at once and asks nothing before the debounce', () => {
		const { updates } = run();
		expect(updates).toEqual([
			{ swiss: [], off: [], swissLoading: true, offLoading: true, offUnavailable: false }
		]);

		vi.advanceTimersByTime(EXTERNAL_DEBOUNCE_MS - 1);
		expect(searchSwiss).not.toHaveBeenCalled();
		expect(searchOff).not.toHaveBeenCalled();
	});

	test('asks the Swiss source after the debounce and Open Food Facts once typing has rested', async () => {
		searchSwiss.mockResolvedValue(swissAnswer([]));
		searchOff.mockResolvedValue(offAnswer([]));
		const { last } = run('milch');

		await vi.advanceTimersByTimeAsync(EXTERNAL_DEBOUNCE_MS);
		expect(searchSwiss).toHaveBeenCalledExactlyOnceWith('milch', 'de');

		await vi.advanceTimersByTimeAsync(OFF_SEARCH_PAUSE_MS - EXTERNAL_DEBOUNCE_MS - 1);
		expect(searchOff).not.toHaveBeenCalled();
		expect(last().offLoading).toBe(true);

		await vi.advanceTimersByTimeAsync(1);
		expect(searchOff).toHaveBeenCalledExactlyOnceWith('milch');
		expect(last().offLoading).toBe(false);
	});

	test('never asks Open Food Facts for two characters', async () => {
		searchSwiss.mockResolvedValue(swissAnswer([]));
		const { updates } = run('mi');
		expect(updates[0].offLoading).toBe(false);

		await vi.advanceTimersByTimeAsync(OFF_SEARCH_PAUSE_MS);
		expect(searchSwiss).toHaveBeenCalledOnce();
		expect(searchOff).not.toHaveBeenCalled();
	});

	test('lets the Swiss answer arrive before Open Food Facts answers', async () => {
		let answerOff: (value: Awaited<ReturnType<typeof foodService.searchOff>>) => void = () => {};
		searchSwiss.mockResolvedValue(swissAnswer([swiss('1', 'Vollmilch')]));
		searchOff.mockReturnValue(new Promise((resolve) => (answerOff = resolve)));
		const { last } = run();

		await vi.advanceTimersByTimeAsync(OFF_SEARCH_PAUSE_MS);
		expect(last()).toEqual({
			swiss: [swiss('1', 'Vollmilch')],
			off: [],
			swissLoading: false,
			offLoading: true,
			offUnavailable: false
		});

		answerOff(offAnswer([off('7610')]));
		await vi.advanceTimersByTimeAsync(0);
		expect(last()).toEqual({
			swiss: [swiss('1', 'Vollmilch')],
			off: [off('7610')],
			swissLoading: false,
			offLoading: false,
			offUnavailable: false
		});
	});

	test('says that Open Food Facts gave no answer, without a report', async () => {
		searchSwiss.mockResolvedValue(noAnswer);
		searchOff.mockResolvedValue({ data: undefined } as Awaited<ReturnType<typeof searchOff>>);
		const { last } = run();

		await vi.advanceTimersByTimeAsync(OFF_SEARCH_PAUSE_MS);
		expect(last()).toEqual({
			swiss: [],
			off: [],
			swissLoading: false,
			offLoading: false,
			offUnavailable: true
		});
		expect(captureException).not.toHaveBeenCalled();
	});

	test('reports a failing source and still answers the other', async () => {
		const failure = new Error('boom');
		searchSwiss.mockRejectedValue(failure);
		searchOff.mockResolvedValue(offAnswer([off('7610')]));
		const { last } = run();

		await vi.advanceTimersByTimeAsync(OFF_SEARCH_PAUSE_MS);
		expect(last()).toEqual({
			swiss: [],
			off: [off('7610')],
			swissLoading: false,
			offLoading: false,
			offUnavailable: false
		});
		expect(captureException).toHaveBeenCalledExactlyOnceWith(failure, {
			extra: { context: 'ingredient-sources.swissSearch' }
		});
	});

	test('reports a failing Open Food Facts search too, unless the device is offline', async () => {
		const failure = new Error('boom');
		searchSwiss.mockResolvedValue(swissAnswer([]));
		searchOff.mockRejectedValue(failure);
		run();
		await vi.advanceTimersByTimeAsync(OFF_SEARCH_PAUSE_MS);
		expect(captureException).toHaveBeenCalledExactlyOnceWith(failure, {
			extra: { context: 'ingredient-sources.offSearch' }
		});

		captureException.mockClear();
		setOnline(false);
		const { last } = run();
		await vi.advanceTimersByTimeAsync(OFF_SEARCH_PAUSE_MS);
		expect(last().offLoading).toBe(false);
		expect(captureException).not.toHaveBeenCalled();
	});

	test('cancelled before the debounce asks nothing and says nothing more', async () => {
		const { updates, cancel } = run();
		cancel();

		await vi.advanceTimersByTimeAsync(OFF_SEARCH_PAUSE_MS * 2);
		expect(searchSwiss).not.toHaveBeenCalled();
		expect(searchOff).not.toHaveBeenCalled();
		expect(updates).toHaveLength(1);
	});

	test('answers that arrive after a cancel are dropped', async () => {
		let answerSwiss: (
			value: Awaited<ReturnType<typeof foodService.searchSwiss>>
		) => void = () => {};
		searchSwiss.mockReturnValue(new Promise((resolve) => (answerSwiss = resolve)));
		searchOff.mockResolvedValue(offAnswer([off('7610')]));
		const { updates, cancel } = run();

		await vi.advanceTimersByTimeAsync(EXTERNAL_DEBOUNCE_MS);
		const seen = updates.length;
		cancel();
		answerSwiss(swissAnswer([swiss('1', 'Vollmilch')]));
		await vi.advanceTimersByTimeAsync(0);
		expect(updates).toHaveLength(seen);
	});
});

describe('adoptPick', () => {
	test('copies a Swiss hit by its id in the given language', async () => {
		saveFromSwiss.mockResolvedValue(ownFood('mine'));
		const food = await adoptPick({ kind: 'swiss', product: swiss('290', 'Ei') }, 'de');
		expect(food).toEqual(ownFood('mine'));
		expect(saveFromSwiss).toHaveBeenCalledExactlyOnceWith('290', 'de');
		expect(saveFromOFF).not.toHaveBeenCalled();
	});

	test('copies an Open Food Facts hit by its barcode', async () => {
		saveFromOFF.mockResolvedValue(ownFood('mine'));
		const food = await adoptPick({ kind: 'off', product: off('7610') }, 'en');
		expect(food).toEqual(ownFood('mine'));
		expect(saveFromOFF).toHaveBeenCalledExactlyOnceWith('7610');
		expect(saveFromSwiss).not.toHaveBeenCalled();
	});

	test('answers null when the source cannot hand the food over', async () => {
		saveFromSwiss.mockResolvedValue(null);
		expect(await adoptPick({ kind: 'swiss', product: swiss('290', 'Ei') }, 'de')).toBeNull();
		expect(captureException).not.toHaveBeenCalled();
	});

	test('reports a failure and answers null', async () => {
		const failure = new Error('network');
		saveFromOFF.mockRejectedValue(failure);
		expect(await adoptPick({ kind: 'off', product: off('7610') }, 'de')).toBeNull();
		expect(captureException).toHaveBeenCalledExactlyOnceWith(failure, {
			extra: { context: 'ingredient-sources.adopt' }
		});
	});

	test('does not report a failure while offline', async () => {
		setOnline(false);
		saveFromSwiss.mockRejectedValue(new Error('network'));
		expect(await adoptPick({ kind: 'swiss', product: swiss('290', 'Ei') }, 'de')).toBeNull();
		expect(captureException).not.toHaveBeenCalled();
	});
});
