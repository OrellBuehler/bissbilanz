import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { TrainingExercise } from '$lib/training/types';
import { exerciseDoc } from '../helpers/training';

const captureException = vi.fn();
vi.mock('@sentry/sveltekit', () => ({
	captureException: (...args: unknown[]) => captureException(...args)
}));

const own: TrainingExercise[] = [
	{ id: 'own-1', name: 'Schlitten ziehen', archived: false, doc: exerciseDoc() },
	{ id: 'own-2', name: 'Alte Übung', archived: true, doc: exerciseDoc({ equipment: 'sled' }) }
];
vi.mock('$lib/db/live.svelte', () => ({
	useLiveQuery: () => ({ value: own, loading: false })
}));

let locale = 'en';
vi.mock('$lib/paraglide/runtime', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/paraglide/runtime')>()),
	getLocale: () => locale
}));

const catalogModule = await import('$lib/training/catalog');
const { equipmentLabel, muscleNames, searchLibrary, useLibrary } =
	await import('$lib/training/library.svelte');
const catalog = await catalogModule.loadCatalog();

const ready = async () => {
	const library = useLibrary();
	await vi.waitFor(() => expect(library.catalog).not.toBeNull());
	return library;
};
const search = async (query: string) =>
	searchLibrary((await ready()).exercises, query).map((entry) => entry.info.name);

beforeEach(() => {
	locale = 'en';
	captureException.mockClear();
	vi.stubGlobal('navigator', { onLine: true });
});

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

describe('the exercises to choose from', () => {
	test('are the own ones, removed ones included, and those of the catalogue', async () => {
		const library = await ready();
		expect(library.failed).toBe(false);
		expect(library.exercises.slice(0, 2).map((e) => [e.info.own, e.archived])).toEqual([
			[true, false],
			[true, true]
		]);
		expect(library.exercises).toHaveLength(own.length + catalog.exercises.length);
		expect(library.activities).toHaveLength(catalog.activities.length);
		expect(library.get('own-1')?.info.name).toBe('Schlitten ziehen');
		expect(library.get('running')?.info.mode).toBe('cardio');
		expect(library.get('unknown')).toBeNull();
	});

	test('are named in the app language, else as the workout stored them', async () => {
		expect((await ready()).nameOf('running', 'stored')).toBe('Running');
		locale = 'de';
		const library = await ready();
		expect(library.nameOf('running', 'stored')).toBe(catalog.activityById.get('running')?.name.de);
		expect(library.nameOf('gone', 'As it was called')).toBe('As it was called');
	});

	test('a catalogue that cannot be loaded can be asked for again', async () => {
		const load = vi.spyOn(catalogModule, 'loadCatalog').mockRejectedValue(new Error('offline'));
		const library = useLibrary();
		await vi.waitFor(() => expect(library.failed).toBe(true));
		expect(library.exercises).toEqual([]);
		expect(captureException).toHaveBeenCalledTimes(1);

		vi.stubGlobal('navigator', { onLine: false });
		await library.load();
		expect(captureException).toHaveBeenCalledTimes(1);

		load.mockResolvedValue(catalog);
		await library.load();
		expect(library.failed).toBe(false);
		expect(library.exercises.length).toBeGreaterThan(own.length);
	});
});

describe('searching an exercise', () => {
	test('shows all by name without a query', async () => {
		const names = await search('  ');
		expect(names).toEqual(names.toSorted((a, b) => a.localeCompare(b, 'en')));
		expect(names).toHaveLength(own.length + catalog.exercises.length);
	});

	test('puts names that start with the query first, then words, then parts', async () => {
		const names = await search('press');
		const rank = (name: string) => {
			const text = name.toLowerCase();
			if (text.startsWith('press')) return 0;
			if (text.split(/[\s-]+/).some((word) => word.startsWith('press'))) return 1;
			return text.includes('press') ? 2 : 3;
		};
		const ranks = names.map(rank);
		expect(names.length).toBeGreaterThan(5);
		expect(ranks).toEqual(ranks.toSorted((a, b) => a - b));
	});

	test('finds an exercise by its name in the other language and without accents', async () => {
		expect(await search('Bankdrücken')).toContain('Bench press');
		expect(await search('bankdrucken')).toContain('Bench press');
		expect(await search('alte ubung')).toEqual(['Alte Übung']);
	});

	test('finds words in any order, and nothing for nonsense', async () => {
		expect(await search('press bench')).toContain('Bench press');
		expect(await search('xyzzy')).toEqual([]);
	});
});

describe('labels', () => {
	test('name every kind of equipment', () => {
		const kinds = Object.keys(catalog.rules.weightStepKg);
		expect(new Set(kinds.map(equipmentLabel)).size).toBe(kinds.length);
		expect(equipmentLabel('sled')).toBe(equipmentLabel('other'));
	});

	test('leave out a part of a muscle beside the whole, and unknown ones', () => {
		const part = catalog.muscles.find((muscle) => muscle.parent)!;
		const whole = catalog.muscleById.get(part.parent!)!;
		expect(muscleNames([whole.id, part.id, 'unknown'], catalog)).toBe(whole.name.en);
		expect(muscleNames([part.id], catalog)).toBe(part.name.en);
		expect(muscleNames([part.id], null)).toBe('');
	});
});
