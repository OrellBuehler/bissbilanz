import * as Sentry from '@sentry/sveltekit';
import { getLocale } from '$lib/paraglide/runtime';
import * as m from '$lib/paraglide/messages';
import { useLiveQuery } from '$lib/db/live.svelte';
import { trainingService } from '$lib/services/training-service.svelte';
import { loadCatalog, type Equipment, type LocalizedText, type TrainingCatalog } from './catalog';
import { activityInfo, catalogInfo, ownInfo, type ExerciseInfo } from './session';
import type { TrainingExercise } from './types';

export const equipmentLabel = (equipment: string): string =>
	({
		barbell: m.training_equipment_barbell,
		dumbbell: m.training_equipment_dumbbell,
		kettlebell: m.training_equipment_kettlebell,
		machine: m.training_equipment_machine,
		cable: m.training_equipment_cable,
		band: m.training_equipment_band,
		bodyweight: m.training_equipment_bodyweight,
		other: m.training_equipment_other
	})[equipment as Equipment]?.() ?? m.training_equipment_other();

export const localized = (text: LocalizedText): string =>
	getLocale() === 'de' ? text.de : text.en;

/** Muscle names in a row; a part is left out next to its whole. */
export const muscleNames = (ids: string[], catalog: TrainingCatalog | null): string =>
	ids
		.flatMap((id) => {
			const muscle = catalog?.muscleById.get(id);
			return muscle && !(muscle.parent && ids.includes(muscle.parent))
				? [localized(muscle.name)]
				: [];
		})
		.join(', ');

const fold = (text: string) => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');

export type LibraryEntry = {
	info: ExerciseInfo;
	/** Muscle ids with their share (1 or 0.5). */
	muscles: Record<string, number>;
	archived: boolean;
	/** Names to search in, folded: the shown one first, then the other language and aliases. */
	terms: string[];
};

/** 0 for the best match, null for none. */
function rank(entry: LibraryEntry, query: string): number | null {
	const [name, ...others] = entry.terms;
	if (name.startsWith(query)) return 0;
	if (name.split(/[\s-]+/).some((word) => word.startsWith(query))) return 1;
	if (name.includes(query)) return 2;
	if (others.some((term) => term.startsWith(query))) return 3;
	if (others.some((term) => term.includes(query))) return 4;
	const words = query.split(/\s+/);
	return words.length > 1 && words.every((w) => entry.terms.some((term) => term.includes(w)))
		? 5
		: null;
}

export function searchLibrary(entries: LibraryEntry[], query: string): LibraryEntry[] {
	const wanted = fold(query.trim());
	const byName = (a: LibraryEntry, b: LibraryEntry) =>
		a.info.name.localeCompare(b.info.name, getLocale());
	if (!wanted) return entries.toSorted(byName);
	return entries
		.flatMap((entry) => {
			const score = rank(entry, wanted);
			return score === null ? [] : [{ entry, score }];
		})
		.sort((a, b) => a.score - b.score || byName(a.entry, b.entry))
		.map(({ entry }) => entry);
}

const ownEntry = (exercise: TrainingExercise, catalog: TrainingCatalog): LibraryEntry => ({
	info: ownInfo(exercise, catalog.rules),
	muscles: exercise.doc.contributions,
	archived: exercise.archived,
	terms: [fold(exercise.name)]
});

function buildEntries(catalog: TrainingCatalog) {
	const terms = (name: LocalizedText, aka: string[] = []) => [
		fold(localized(name)),
		...[name.en, name.de, ...aka].map(fold)
	];
	return {
		exercises: catalog.exercises.map((exercise) => ({
			info: catalogInfo(exercise, localized(exercise.name), catalog.rules),
			muscles: exercise.muscles,
			archived: false,
			terms: terms(exercise.name, exercise.aka)
		})),
		activities: catalog.activities.map((activity) => ({
			info: activityInfo(activity, localized(activity.name)),
			muscles: {},
			archived: false,
			terms: terms(activity.name, activity.aka)
		}))
	};
}

const indexById = (entries: LibraryEntry[]) =>
	new Map(entries.map((entry) => [entry.info.id, entry]));

/** The exercises and activities a screen can name, search and add. */
export function useLibrary() {
	let catalog = $state.raw<TrainingCatalog | null>(null);
	let failed = $state(false);
	const own = useLiveQuery(() => trainingService.exercises(), []);

	const load = async () => {
		failed = false;
		try {
			catalog = await loadCatalog();
		} catch (err) {
			failed = true;
			if (navigator.onLine) Sentry.captureException(err, { level: 'warning' });
		}
	};
	void load();

	const built = $derived(catalog && buildEntries(catalog));
	const ownEntries = $derived(catalog ? own.value.map((e) => ownEntry(e, catalog!)) : []);
	const exercises = $derived([...ownEntries, ...(built?.exercises ?? [])]);
	const activities = $derived(built?.activities ?? []);
	const byId = $derived(indexById([...activities, ...exercises]));

	return {
		load,
		get catalog() {
			return catalog;
		},
		get failed() {
			return failed;
		},
		/** Own exercises first, archived ones included. */
		get exercises() {
			return exercises;
		},
		get activities() {
			return activities;
		},
		get: (id: string): LibraryEntry | null => byId.get(id) ?? null,
		/** The name in the app language, the one stored with the workout when it is unknown. */
		nameOf: (id: string, fallback: string): string => byId.get(id)?.info.name ?? fallback
	};
}

export type Library = ReturnType<typeof useLibrary>;
