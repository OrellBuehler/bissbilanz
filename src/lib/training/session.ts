import type { Activity, CatalogExercise, TrainingRules } from './catalog';
import { cardioMinutes, sessionEnergy, STRENGTH, type CardioData } from './cardio';
import {
	TRAINING_SCHEMA_VERSION,
	type ItemMode,
	type SessionDoc,
	type SetActual,
	type SetKind,
	type TrainingExercise,
	type TrainingItem,
	type TrainingSession,
	type TrainingSet
} from './types';
import {
	applyEvent,
	prefill,
	suggestedEnd,
	type WorkoutEvent,
	type WorkoutState
} from './workout-session';

/** What the logging needs to know of an exercise, from the catalogue or an own one. */
export type ExerciseInfo = {
	id: string;
	name: string;
	equipment: string;
	mode: ItemMode;
	perSide: boolean;
	restSec: number;
	weightStepKg: number;
	/** The set cannot be closed without one. */
	needsWeight: boolean;
	/** A weight comes on top and may be negative (bodyweight, bands), not the load itself. */
	extraWeight: boolean;
	own: boolean;
};

const WEIGHTED = ['barbell', 'dumbbell', 'kettlebell', 'machine', 'cable'];

const equipmentInfo = (equipment: string, mode: ItemMode, rules: TrainingRules) => ({
	equipment,
	needsWeight: mode === 'reps' && WEIGHTED.includes(equipment),
	extraWeight: !WEIGHTED.includes(equipment),
	weightStepKg:
		rules.weightStepKg[equipment as keyof TrainingRules['weightStepKg']] ?? rules.weightStepKg.other
});

export function catalogInfo(
	exercise: CatalogExercise,
	name: string,
	rules: TrainingRules
): ExerciseInfo {
	return {
		id: exercise.id,
		name,
		mode: exercise.mode,
		perSide: exercise.perSide,
		restSec: rules.restSec[rules.patterns[exercise.pattern] ?? 'compound'],
		own: false,
		...equipmentInfo(exercise.equipment, exercise.mode, rules)
	};
}

export function ownInfo(exercise: TrainingExercise, rules: TrainingRules): ExerciseInfo {
	const { equipment, mode, perSide, weightStepKg } = exercise.doc;
	const info = equipmentInfo(equipment, mode, rules);
	return {
		id: exercise.id,
		name: exercise.name,
		mode,
		perSide,
		restSec: rules.restSec.compound,
		own: true,
		...info,
		weightStepKg: weightStepKg ?? info.weightStepKg
	};
}

export function activityInfo(activity: Activity, name: string): ExerciseInfo {
	return {
		id: activity.id,
		name,
		equipment: 'other',
		mode: 'cardio',
		perSide: false,
		restSec: 0,
		weightStepKg: 0,
		needsWeight: false,
		extraWeight: true,
		own: false
	};
}

export type LastTime = {
	sessionId: string;
	date: string;
	sets: { kind: SetKind; actual: SetActual }[];
	restSec: number;
	weightStepKg: number | null;
	note: string | null;
};

/** The done sets of an exercise in a finished workout, null when there are none. */
export function lastSetsOf(session: TrainingSession, exerciseId: string): LastTime | null {
	if (!session.endedAt) return null;
	const items = session.doc.items.filter((item) => item.exerciseId === exerciseId);
	const sets = items
		.flatMap((item) => item.sets)
		.flatMap((s) => (s.status === 'done' && s.actual ? [{ kind: s.kind, actual: s.actual }] : []));
	if (sets.length === 0) return null;
	const { restSec, weightStepKg = null, note } = items.at(-1)!;
	return { sessionId: session.id, date: session.date, sets, restSec, weightStepKg, note };
}

const openSet = (kind: SetKind, actual: SetActual | null): TrainingSet => ({
	id: crypto.randomUUID(),
	kind,
	target: null,
	actual,
	effort: null,
	status: 'open',
	startedAt: null,
	doneAt: null,
	heart: null
});

/**
 * An exercise as it is added to a workout: the sets, the rest, the weight step and the note
 * of last time, else the usual ones.
 */
export function newItem(
	info: ExerciseInfo,
	last: LastTime | null,
	rules: TrainingRules,
	planned: SetKind[] = last?.sets.map((s) => s.kind) ?? []
): TrainingItem {
	const usual = Array.from({ length: rules.defaults.sets }, () => 'work' as const);
	const kinds: SetKind[] = info.mode === 'cardio' ? ['work'] : planned.length > 0 ? planned : usual;
	const seen = { warmup: 0, work: 0 };
	const sets = kinds.map((kind) => {
		if (info.mode === 'cardio') return openSet(kind, null);
		const values = prefill({
			index: seen[kind]++,
			kind,
			range: last || info.mode !== 'reps' ? null : rules.defaults.reps,
			last: last?.sets ?? []
		});
		return openSet(
			kind,
			info.mode === 'reps'
				? { kg: values.kg, reps: values.reps }
				: { kg: values.kg, seconds: values.seconds ?? rules.defaults.seconds }
		);
	});
	return {
		id: crypto.randomUUID(),
		exerciseId: info.id,
		name: info.name,
		group: null,
		mode: info.mode,
		perSide: info.perSide,
		restSec: last?.restSec ?? info.restSec,
		weightStepKg: last?.weightStepKg ?? null,
		note: last?.note ?? null,
		pain: null,
		sets
	};
}

export const emptyDoc = (activity: string): SessionDoc => ({
	schemaVersion: TRAINING_SCHEMA_VERSION,
	rev: 0,
	name: null,
	planId: null,
	planDayId: null,
	bodyWeightKg: null,
	readiness: null,
	origin: 'logged',
	activity,
	cardio: null,
	recordedBy: null,
	distanceM: null,
	workoutEffort: null,
	heart: null,
	notes: null,
	items: [],
	energy: null,
	linkedWorkout: null,
	exported: []
});

export function newWorkout(input: {
	id: string;
	now: number;
	date: string;
	bodyWeightKg: number | null;
	name?: string | null;
	items?: TrainingItem[];
}): WorkoutState {
	return {
		id: input.id,
		date: input.date,
		startedAt: new Date(input.now).toISOString(),
		endedAt: null,
		doc: {
			...emptyDoc(STRENGTH),
			name: input.name ?? null,
			bodyWeightKg: input.bodyWeightKg,
			items: input.items ?? []
		},
		pickedItemId: null,
		lastItemId: null,
		rest: null,
		hold: null,
		leftDone: null,
		effortAskedFor: null,
		touchedSetIds: []
	};
}

/** A strength workout entered afterwards; its exercises are added to it like to any past one. */
export const pastWorkout = (
	id: string,
	date: string,
	startedAt: string,
	endedAt: string,
	bodyWeightKg: number | null
): TrainingSession => ({
	id,
	date,
	startedAt,
	endedAt,
	netKcal: null,
	doc: { ...emptyDoc(STRENGTH), bodyWeightKg }
});

export type CardioEntry = {
	id: string;
	activity: string;
	date: string;
	startedAt: string;
	minutes: number;
	distanceM: number | null;
	/** Effort of the whole workout, 1 to 10. */
	workoutEffort: number | null;
	bodyWeightKg: number | null;
	notes: string | null;
};

/** A run or a ride logged by hand. What the form does not show stays as it was in `edited`. */
export function cardioSession(
	entry: CardioEntry,
	data: CardioData,
	edited: TrainingSession | null = null
): TrainingSession {
	const { id, date, startedAt, minutes, activity, ...doc } = entry;
	const sameTime =
		edited?.endedAt && edited.startedAt === startedAt && durationMinutes(edited) === minutes;
	const known = edited ? { ...edited.doc, rev: edited.doc.rev + 1 } : emptyDoc(activity);
	return withResults(
		{
			...edited,
			id,
			date,
			startedAt,
			endedAt: sameTime
				? edited.endedAt
				: new Date(Date.parse(startedAt) + minutes * 60_000).toISOString(),
			netKcal: edited?.netKcal ?? null,
			doc: { ...known, activity, ...doc }
		},
		data
	);
}

/** Works out the cardio minutes and the calories of a finished workout and stores them with it. */
export function withResults(session: TrainingSession, data: CardioData): TrainingSession {
	const cardio = cardioMinutes(session, data);
	if (session.doc.energy?.source === 'manual')
		return { ...session, doc: { ...session.doc, cardio } };
	const energy = sessionEnergy(session, data);
	return {
		...session,
		netKcal: energy?.netKcal ?? null,
		doc: {
			...session.doc,
			cardio,
			energy: energy && { met: energy.met, source: 'estimate' }
		}
	};
}

/** The row of a workout, with its results once it has ended. */
export function sessionRow(state: WorkoutState, data: CardioData | null): TrainingSession {
	const { id, date, startedAt, endedAt, doc } = state;
	const row: TrainingSession = { id, date, startedAt, endedAt, netKcal: null, doc };
	return endedAt && data ? withResults(row, data) : row;
}

const reopened = (session: TrainingSession): WorkoutState => ({
	...newWorkout({ id: session.id, now: 0, date: session.date, bodyWeightKg: null }),
	startedAt: session.startedAt,
	doc: session.doc
});

/** The end of a workout that never got one, its device went quiet: its last set. */
export const suggestedEndOf = (session: TrainingSession): string => suggestedEnd(reopened(session));

/**
 * Applies changes to a workout of the past. Its end stays where it is, and so do the values
 * of sets that are not done: they can still be counted.
 */
export function editSession(
	session: TrainingSession,
	events: WorkoutEvent[],
	data: CardioData
): TrainingSession {
	const endedAt = session.endedAt ?? suggestedEndOf(session);
	const at = Date.parse(endedAt);
	const state = events.reduce(
		(current, event) => applyEvent(current, event, at),
		reopened(session)
	);
	return withResults({ ...session, endedAt, doc: state.doc }, data);
}

/** Adds an exercise to a workout of the past: every set that has its values counts at once. */
export const addPastItem = (item: TrainingItem, needsWeight: boolean): WorkoutEvent[] => [
	{ type: 'addItem', item },
	...item.sets.map((set) => ({ type: 'done' as const, setId: set.id, needsWeight }))
];

/** Takes an exercise out of a workout of the past, its done sets included. */
export const removePastItem = (item: TrainingItem): WorkoutEvent[] => [
	...item.sets
		.filter((set) => set.status !== 'open')
		.map((set) => ({ type: 'undo' as const, setId: set.id })),
	{ type: 'removeItem', itemId: item.id }
];

/**
 * A set needs its repetitions or its seconds before it can count as done, and its weight where
 * the exercise is done with one.
 */
export const canBeDone = (item: TrainingItem, set: TrainingSet, needsWeight = false): boolean =>
	(!needsWeight || set.actual?.kg != null) &&
	(item.mode === 'reps' ? set.actual?.reps != null : !!set.actual?.seconds);

export const weightStepOf = (item: TrainingItem, info: ExerciseInfo | null): number =>
	item.weightStepKg ?? info?.weightStepKg ?? 2.5;

export const doneSets = (session: TrainingSession): TrainingSet[] =>
	session.doc.items.flatMap((item) => item.sets).filter((s) => s.status === 'done');

/** Minutes of a finished workout. */
export const durationMinutes = (session: TrainingSession): number =>
	session.endedAt
		? Math.max(
				0,
				Math.round((Date.parse(session.endedAt) - Date.parse(session.startedAt)) / 60_000)
			)
		: 0;

type Lookup = {
	catalog: { rules: TrainingRules } | null;
	get: (id: string) => { info: ExerciseInfo } | null;
};

/**
 * The exercises of an earlier workout with today's starting values. Rests, weight steps, notes
 * and supersets come along; an exercise that is no longer known keeps its own details.
 */
export async function repeatItems(
	session: TrainingSession,
	library: Lookup,
	lastTime: (exerciseId: string) => Promise<LastTime | null>
): Promise<TrainingItem[]> {
	const rules = library.catalog?.rules;
	if (!rules) return [];
	const groups = new Map<string, string>();
	return Promise.all(
		session.doc.items.map(async (item) => {
			const info = library.get(item.exerciseId)?.info ?? {
				id: item.exerciseId,
				name: item.name,
				equipment: 'other',
				mode: item.mode,
				perSide: item.perSide,
				restSec: item.restSec,
				weightStepKg: rules.weightStepKg.other,
				needsWeight: false,
				extraWeight: true,
				own: false
			};
			if (item.group && !groups.has(item.group)) groups.set(item.group, crypto.randomUUID());
			return {
				...newItem(
					info,
					await lastTime(item.exerciseId),
					rules,
					item.sets.filter((s) => s.status !== 'skipped').map((s) => s.kind)
				),
				restSec: item.restSec,
				weightStepKg: item.weightStepKg ?? null,
				note: item.note,
				group: item.group && groups.get(item.group)!
			};
		})
	);
}

/** The exercises and activities used last, newest first and each once. */
export const recentExerciseIds = (sessions: TrainingSession[]): string[] => [
	...new Set(
		sessions.flatMap(({ doc }) =>
			doc.activity === STRENGTH ? doc.items.map((item) => item.exerciseId) : [doc.activity]
		)
	)
];

/** The newest workout of every different set of exercises, to start one of them again. */
export function distinctWorkouts(sessions: TrainingSession[]): TrainingSession[] {
	const byExercises = new Map<string, TrainingSession>();
	for (const session of sessions) {
		if (session.doc.activity !== STRENGTH || session.doc.items.length === 0) continue;
		const key = session.doc.items
			.map((item) => item.exerciseId)
			.sort()
			.join();
		if (!byExercises.has(key)) byExercises.set(key, session);
	}
	return [...byExercises.values()];
}
