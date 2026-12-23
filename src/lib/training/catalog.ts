import type { Intensity, ItemMode, MuscleId } from './types';

/** The files of `training-data/dist`, which Android and iOS read in place too. */
export type LocalizedText = { en: string; de: string };

export type Muscle = {
	id: MuscleId;
	name: LocalizedText;
	detail?: LocalizedText;
	region: string;
	/** Set on a part of a muscle, which is never added to the whole. */
	parent?: MuscleId;
};

export type Equipment =
	'barbell' | 'dumbbell' | 'kettlebell' | 'machine' | 'cable' | 'band' | 'bodyweight' | 'other';

export type CatalogExercise = {
	id: string;
	name: LocalizedText;
	aka?: string[];
	equipment: Equipment;
	pattern: string;
	mode: Exclude<ItemMode, 'cardio'>;
	perSide: boolean;
	muscles: Record<MuscleId, number>;
	alsoInvolved: MuscleId[];
	basis: 'study' | 'anatomy' | 'convention';
	measured: MuscleId[];
};

export type Activity = {
	id: string;
	name: LocalizedText;
	aka?: string[];
	appleHealth: string;
	healthConnect: string;
	distance: boolean;
	met: number;
	metByEffort: Record<Intensity, number>;
};

export type TrainingRules = {
	patterns: Record<string, 'compound' | 'isolation' | 'core'>;
	restSec: { compound: number; isolation: number; core: number; warmupMax: number };
	defaults: { sets: number; reps: number[]; seconds: number; cardioMinutes: number };
	weightStepKg: Record<Equipment, number>;
	cardio: {
		hardFactor: number;
		easyUpToRating: number;
		hardFromRating: number;
		hardFromMet: number;
		heartCoverage: number;
		moderateFromHeartRate: number;
		hardFromHeartRate: number;
		strollBelowKmh: number;
		strollActivities: string[];
		ratings: Record<Intensity, number>;
	};
	strengthMet: number;
};

export type TrainingCatalog = {
	muscles: Muscle[];
	exercises: CatalogExercise[];
	activities: Activity[];
	rules: TrainingRules;
	muscleById: Map<string, Muscle>;
	exerciseById: Map<string, CatalogExercise>;
	activityById: Map<string, Activity>;
};

let catalog: Promise<TrainingCatalog> | null = null;

/** About 75 kB, loaded once and only when the training module is used. */
export function loadCatalog(): Promise<TrainingCatalog> {
	catalog ??= Promise.all([
		import('../../../training-data/dist/catalog.json'),
		import('../../../training-data/dist/activities.json'),
		import('../../../training-data/dist/rules.json')
	])
		.then(([exercises, activities, rules]) =>
			buildCatalog({
				...(exercises.default as unknown as Pick<TrainingCatalog, 'muscles' | 'exercises'>),
				activities: activities.default as unknown as Activity[],
				rules: rules.default as unknown as TrainingRules
			})
		)
		.catch((err: unknown) => {
			catalog = null;
			throw err;
		});
	return catalog;
}

export function buildCatalog(
	data: Pick<TrainingCatalog, 'muscles' | 'exercises' | 'activities' | 'rules'>
): TrainingCatalog {
	return {
		...data,
		muscleById: new Map(data.muscles.map((m) => [m.id, m])),
		exerciseById: new Map(data.exercises.map((e) => [e.id, e])),
		activityById: new Map(data.activities.map((a) => [a.id, a]))
	};
}

let texts: Promise<Record<string, LocalizedText>> | null = null;

/** The two or three lines on how to do an exercise. */
export function loadHowTo(): Promise<Record<string, LocalizedText>> {
	texts ??= import('../../../training-data/dist/texts.json')
		.then((file) => file.default as Record<string, LocalizedText>)
		.catch((err: unknown) => {
			texts = null;
			throw err;
		});
	return texts;
}
