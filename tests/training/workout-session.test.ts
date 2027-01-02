import { describe, expect, it } from 'vitest';
import {
	applyEvent,
	nextSetId,
	phaseOf,
	prefill,
	settle,
	suggestedEnd,
	unansweredEffort,
	type PrefillInput,
	type WorkoutEvent,
	type WorkoutState
} from '$lib/training/workout-session';
import type { SessionDoc, TrainingItem } from '$lib/training/types';
import { casesFor, diff, loadFixture, type FixtureFile } from '../shared-fixtures/helpers';

const START = Date.parse('2026-03-02T17:00:00.000Z');

const fixture = loadFixture('workout-session.json') as FixtureFile & {
	workouts: Record<string, TrainingItem[]>;
};

const seconds = (iso: string | null) => (iso === null ? null : (Date.parse(iso) - START) / 1000);
const instant = (at: number) => new Date(START + at * 1000).toISOString();

function start(items: TrainingItem[]): WorkoutState {
	return {
		id: 'w',
		date: '2026-03-02',
		startedAt: instant(0),
		endedAt: null,
		doc: { rev: 0, items: structuredClone(items) } as SessionDoc,
		pickedItemId: null,
		lastItemId: null,
		rest: null,
		hold: null,
		leftDone: null,
		effortAskedFor: null,
		touchedSetIds: []
	};
}

function view(state: WorkoutState, now: number) {
	const { rest, hold } = state;
	return {
		phase: phaseOf(state, now),
		next: nextSetId(state),
		rev: state.doc.rev,
		endedAt: seconds(state.endedAt),
		picked: state.pickedItemId,
		rest: rest && { ...rest, startedAt: seconds(rest.startedAt), endsAt: seconds(rest.endsAt) },
		hold: hold && { ...hold, startedAt: seconds(hold.startedAt), endsAt: seconds(hold.endsAt) },
		leftDone: state.leftDone,
		effortAskedFor: state.effortAskedFor,
		suggestedEnd: seconds(suggestedEnd(state)),
		unanswered: unansweredEffort(state, 'last'),
		items: state.doc.items.map((item) => ({ ...item, sets: item.sets.map((s) => s.id) })),
		sets: Object.fromEntries(
			state.doc.items
				.flatMap((item) => item.sets)
				.map((s) => [
					s.id,
					{ ...s, ...s.actual, startedAt: seconds(s.startedAt), doneAt: seconds(s.doneAt) }
				])
		)
	};
}

function run(input: {
	workout: string;
	steps: { at: number; event: WorkoutEvent }[];
	now?: number;
}) {
	let state = start(fixture.workouts[input.workout]);
	let now = START;
	for (const step of input.steps) {
		now = START + step.at * 1000;
		const at = (step.event as { at?: number }).at;
		const event = at === undefined ? step.event : { ...step.event, at: instant(at) };
		state = applyEvent(state, event as WorkoutEvent, now);
	}
	if (input.now !== undefined) now = START + input.now * 1000;
	return view(settle(state, now), now);
}

describe('shared fixtures: workout-session.json', () => {
	it.each(casesFor(fixture, 'web').map((c) => [`${c.fn}/${c.name}`, c] as const))(
		'%s',
		(_label, c) => {
			const actual =
				c.fn === 'prefill'
					? prefill(c.input as PrefillInput)
					: run(c.input as Parameters<typeof run>[0]);
			expect(diff(actual, c.expected, 1e-9)).toEqual([]);
		}
	);

	it('leaves the state it was given untouched', () => {
		const state = start(fixture.workouts.plain);
		const before = structuredClone(state);
		applyEvent(state, { type: 'done', setId: 'b1' }, START + 1000);
		expect(state).toEqual(before);
	});
});
