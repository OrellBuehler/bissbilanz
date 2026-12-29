import { describe, expect, test } from 'vitest';
import { loadCatalog } from '$lib/training/catalog';
import { setsText, setText, exerciseNames, clockText, durationText } from '$lib/training/format';
import {
	addPastItem,
	canBeDone,
	cardioSession,
	catalogInfo,
	distinctWorkouts,
	doneSets,
	durationMinutes,
	editSession,
	lastSetsOf,
	newItem,
	pastWorkout,
	recentExerciseIds,
	removePastItem,
	repeatItems,
	sessionRow,
	newWorkout,
	suggestedEndOf,
	weightStepOf,
	type ExerciseInfo,
	type LastTime
} from '$lib/training/session';
import type { TrainingSession } from '$lib/training/types';
import { sessionDoc, trainingItem, trainingSet } from '../helpers/training';

const catalog = await loadCatalog();
const rules = catalog.rules;

const bench: ExerciseInfo = {
	id: 'bench-press',
	name: 'Bench press',
	equipment: 'barbell',
	mode: 'reps',
	perSide: false,
	restSec: 120,
	weightStepKg: 2.5,
	needsWeight: true,
	extraWeight: false,
	own: false
};

const session = (patch: Partial<TrainingSession> = {}): TrainingSession => ({
	id: 's1',
	date: '2026-03-02',
	startedAt: '2026-03-02T17:00:00.000Z',
	endedAt: '2026-03-02T18:00:00.000Z',
	netKcal: null,
	doc: sessionDoc(),
	...patch
});

const benchSets = [
	trainingSet('w1', { kind: 'warmup', actual: { kg: 40, reps: 10 } }),
	trainingSet('a1', { actual: { kg: 80, reps: 8 } }),
	trainingSet('a2', { actual: { kg: 80, reps: 7 } })
];
const benchDay = session({
	doc: sessionDoc({ items: [trainingItem('i1', benchSets, { exerciseId: 'bench-press' })] })
});

test('a weight is required, optional or on top of the body', () => {
	const weight = (id: string) => {
		const info = catalogInfo(
			catalog.exercises.find((it) => it.id === id)!,
			id,
			rules
		);
		return [info.needsWeight, info.extraWeight];
	};
	expect(weight('barbell-back-squat')).toEqual([true, false]);
	expect(weight('farmers-carry')).toEqual([false, false]);
	expect(weight('plank')).toEqual([false, true]);
});

describe('a new exercise in a workout', () => {
	test('starts with the usual sets when it was never done', () => {
		const item = newItem(bench, null, rules);
		expect(item.sets).toHaveLength(rules.defaults.sets);
		expect(item.sets[0].actual).toEqual({ kg: null, reps: rules.defaults.reps[0] });
		expect(new Set(item.sets.map((s) => s.id)).size).toBe(item.sets.length);
	});

	test('takes over kinds, weights and reps of last time', () => {
		const item = newItem(bench, lastSetsOf(benchDay, 'bench-press'), rules);
		expect(item.sets.map((s) => [s.kind, s.actual])).toEqual([
			['warmup', { kg: 40, reps: 10 }],
			['work', { kg: 80, reps: 8 }],
			['work', { kg: 80, reps: 7 }]
		]);
		expect(item.sets.every((s) => s.status === 'open' && s.doneAt === null)).toBe(true);
	});

	test('takes over rest, weight step and note of last time', () => {
		const day = session({
			doc: sessionDoc({
				items: [
					trainingItem('i1', benchSets, {
						exerciseId: 'bench-press',
						restSec: 0,
						weightStepKg: 1.25,
						note: 'Rack 7'
					})
				]
			})
		});
		const item = newItem(bench, lastSetsOf(day, 'bench-press'), rules);
		expect(item).toMatchObject({ restSec: 0, weightStepKg: 1.25, note: 'Rack 7' });
		expect(weightStepOf(item, bench)).toBe(1.25);

		const first = newItem(bench, null, rules);
		expect(first).toMatchObject({ restSec: 120, weightStepKg: null, note: null });
		expect(weightStepOf(first, bench)).toBe(2.5);
	});

	test('a cardio machine is one set without values', () => {
		const item = newItem({ ...bench, id: 'rowing-machine', mode: 'cardio' }, null, rules);
		expect(item.sets).toHaveLength(1);
		expect(item.sets[0].actual).toBeNull();
	});

	test('last time only counts finished workouts and done sets', () => {
		expect(lastSetsOf(session({ endedAt: null, doc: benchDay.doc }), 'bench-press')).toBeNull();
		expect(lastSetsOf(benchDay, 'squat')).toBeNull();
		const skipped = sessionDoc({
			items: [
				trainingItem('i1', [trainingSet('a', { status: 'skipped' })], { exerciseId: 'bench-press' })
			]
		});
		expect(lastSetsOf(session({ doc: skipped }), 'bench-press')).toBeNull();
	});
});

describe('starting a workout again', () => {
	const library = {
		catalog,
		get: (id: string) => (id === 'bench-press' ? { info: bench } : null)
	};
	const lastTime = async (id: string): Promise<LastTime | null> => lastSetsOf(benchDay, id);

	test('keeps the sets that were left open, not the skipped ones', async () => {
		const cutShort = session({
			doc: sessionDoc({
				items: [
					trainingItem(
						'i1',
						[
							trainingSet('a'),
							trainingSet('b', { status: 'open', actual: null, doneAt: null }),
							trainingSet('c', { status: 'open', actual: null, doneAt: null }),
							trainingSet('d', { status: 'skipped', actual: null, doneAt: null })
						],
						{
							exerciseId: 'bench-press',
							restSec: 200,
							weightStepKg: 5,
							note: 'Bank flach',
							group: 'g'
						}
					),
					trainingItem('i2', [trainingSet('e')], { exerciseId: 'gone', group: 'g' })
				]
			})
		});
		const [first, second] = await repeatItems(cutShort, library, lastTime);
		expect(first.sets.map((s) => s.actual)).toEqual([
			{ kg: 80, reps: 8 },
			{ kg: 80, reps: 7 },
			{ kg: 80, reps: 7 }
		]);
		expect(first).toMatchObject({ restSec: 200, weightStepKg: 5, note: 'Bank flach' });
		expect(first.group).toBe(second.group);
		expect(first.group).not.toBe('g');
		expect(second.name).toBe('Barbell back squat');
	});

	test('offers every set of exercises once, the newest first', () => {
		const other = session({
			id: 's2',
			doc: sessionDoc({ items: [trainingItem('x', [trainingSet('y')])] })
		});
		const run = session({ id: 's3', doc: sessionDoc({ activity: 'running' }) });
		expect(
			distinctWorkouts([benchDay, run, other, { ...benchDay, id: 'old' }]).map((s) => s.id)
		).toEqual(['s1', 's2']);
		expect(recentExerciseIds([benchDay, run, other, benchDay])).toEqual([
			'bench-press',
			'running',
			'barbell-back-squat'
		]);
	});
});

describe('results of a workout', () => {
	const entry = {
		id: 'c1',
		activity: 'running',
		date: '2026-03-02',
		startedAt: '2026-03-02T17:00:00.000Z',
		minutes: 30,
		distanceM: 5000,
		workoutEffort: null,
		bodyWeightKg: 70,
		notes: null
	};

	test('a run gets its end, its minutes and an estimate of the calories', () => {
		const run = cardioSession(entry, catalog);
		expect(run.endedAt).toBe('2026-03-02T17:30:00.000Z');
		expect(run.doc.cardio).toMatchObject({ hardMin: 30 });
		expect(run.netKcal).toBeGreaterThan(200);
		expect(run.doc.energy).toMatchObject({ source: 'estimate' });
		expect(durationMinutes(run)).toBe(30);
	});

	test('without a body weight there are no calories', () => {
		const run = cardioSession({ ...entry, bodyWeightKg: null }, catalog);
		expect(run.netKcal).toBeNull();
		expect(run.doc.energy).toBeNull();
	});

	test('changing a run keeps what the form does not show', () => {
		const run = cardioSession(entry, catalog);
		const known = {
			...run,
			startedAt: '2026-03-02T17:00:12.000Z',
			endedAt: '2026-03-02T17:30:31.000Z',
			netKcal: 321,
			doc: {
				...run.doc,
				name: 'Evening run',
				energy: { met: 9, source: 'manual' as const }
			}
		};
		const same = { ...entry, startedAt: known.startedAt, notes: 'Windy' };

		const edited = cardioSession(same, catalog, known);
		expect(edited.endedAt).toBe(known.endedAt);
		expect(edited.netKcal).toBe(321);
		expect(edited.doc).toMatchObject({ name: 'Evening run', notes: 'Windy', rev: run.doc.rev + 1 });
		expect(cardioSession({ ...same, minutes: 45 }, catalog, known).endedAt).toBe(
			'2026-03-02T17:45:12.000Z'
		);
	});

	test('a running workout has no results yet', () => {
		const state = newWorkout({ id: 'n', now: 0, date: '2026-03-02', bodyWeightKg: 70 });
		expect(sessionRow(state, catalog)).toMatchObject({ endedAt: null, netKcal: null });
	});

	test('an edit of a past workout keeps its end and works the results out again', () => {
		const edited = editSession(
			benchDay,
			[{ type: 'edit', setId: 'a2', patch: { reps: 9 } }],
			catalog
		);
		expect(edited.endedAt).toBe(benchDay.endedAt);
		expect(doneSets(edited).map((s) => s.actual?.reps)).toEqual([10, 8, 9]);
		expect(edited.doc.rev).toBeGreaterThan(benchDay.doc.rev);
	});

	test('a set taken back in a past workout keeps its values and can be counted again', () => {
		const skipped = editSession(
			benchDay,
			[
				{ type: 'undo', setId: 'a2' },
				{ type: 'skipSet', setId: 'a2' }
			],
			catalog
		);
		expect(doneSets(skipped).map((s) => s.actual?.reps)).toEqual([10, 8]);
		const again = [
			{ type: 'undo', setId: 'a2' },
			{ type: 'edit', setId: 'a2', patch: { reps: 6 } },
			{ type: 'done', setId: 'a2', needsWeight: true }
		] as const;
		const counted = again.reduce(
			(session, event) => editSession(session, [event], catalog),
			skipped
		);
		expect(doneSets(counted).map((s) => s.actual)).toEqual([
			...doneSets(skipped).map((s) => s.actual),
			{ ...doneSets(benchDay)[2].actual, reps: 6 }
		]);
	});

	test('an exercise added to a past workout counts with the sets of last time', () => {
		const empty = pastWorkout(
			's9',
			'2026-03-04',
			'2026-03-04T17:00:00.000Z',
			'2026-03-04T18:00:00.000Z',
			70
		);
		const item = newItem(bench, lastSetsOf(benchDay, 'bench-press'), rules);
		const added = editSession(empty, addPastItem(item, true), catalog);
		expect(added).toMatchObject({ id: 's9', endedAt: empty.endedAt });
		expect(doneSets(added).map((s) => s.actual)).toEqual([
			{ kg: 40, reps: 10 },
			{ kg: 80, reps: 8 },
			{ kg: 80, reps: 7 }
		]);
		expect(added.netKcal).toBeGreaterThan(0);

		const removed = editSession(added, removePastItem(added.doc.items[0]), catalog);
		expect(removed.doc.items).toEqual([]);
		expect(removed.doc.rev).toBeGreaterThan(added.doc.rev);
	});

	test('a set without the weight it needs stays open until it has one', () => {
		const item = newItem(bench, null, rules);
		const added = editSession(benchDay, addPastItem(item, true), catalog);
		const open = added.doc.items[1].sets;
		expect(open.map((s) => s.status)).toEqual(['open', 'open', 'open']);
		expect(canBeDone(item, open[0], true)).toBe(false);

		const typed = editSession(
			added,
			[{ type: 'edit', setId: open[0].id, patch: { kg: 60 } }],
			catalog
		).doc.items[1];
		expect(typed.sets.map((s) => s.actual?.kg)).toEqual([60, 60, 60]);
		expect(canBeDone(typed, typed.sets[2], true)).toBe(true);
	});

	test('calories typed by hand survive an edit', () => {
		const manual: TrainingSession = {
			...benchDay,
			netKcal: 321,
			doc: { ...benchDay.doc, bodyWeightKg: 70, energy: { met: 3.5, source: 'manual' } }
		};
		const edited = editSession(manual, [{ type: 'undo', setId: 'a2' }], catalog);
		expect(edited.netKcal).toBe(321);
		expect(edited.doc.energy?.source).toBe('manual');
	});

	test('a workout without an end is closed at its last set', () => {
		const open = { ...benchDay, endedAt: null };
		expect(suggestedEndOf(open)).toBe('2026-03-02T17:05:00.000Z');
		expect(editSession(open, [], catalog).endedAt).toBe('2026-03-02T17:05:00.000Z');
	});
});

describe('how sets are written', () => {
	test('one set', () => {
		expect(setText('reps', { kg: 80, reps: 8 })).toBe('80 kg × 8');
		expect(setText('reps', { kg: 10, reps: 6 }, true)).toBe('+10 kg × 6');
		expect(setText('reps', { kg: -15, reps: 6 }, true)).toBe('−15 kg × 6');
		expect(setText('reps', { kg: 0, reps: 6 }, true)).toBe('6 reps');
		expect(setText('seconds', { seconds: 45 })).toBe('0:45');
		expect(setText('seconds', { seconds: 45, secondsRight: 40 })).toBe('0:45 / 0:40');
		expect(setText('cardio', { seconds: 1200, meters: 4200 })).toBe('20 min · 4.2 km');
	});

	test('neighbours with the same weight share it', () => {
		expect(
			setsText('reps', [
				{ kg: 80, reps: 8 },
				{ kg: 80, reps: 7 },
				{ kg: 75, reps: 8 }
			])
		).toBe('80 kg × 8, 7 · 75 kg × 8');
		expect(setsText('reps', [{ reps: 12 }, { reps: 10 }])).toBe('12, 10 reps');
	});

	test('names and times', () => {
		const items = ['a', 'b', 'c', 'd', 'a'].map((id) =>
			trainingItem(id, [], { exerciseId: id, name: id })
		);
		expect(exerciseNames(items, (_, name) => name)).toBe('a, b, c +1');
		expect(clockText(3725)).toBe('1:02:05');
		expect(clockText(-3)).toBe('0:00');
		expect(durationText(95)).toBe('1 h 35 min');
	});
});
