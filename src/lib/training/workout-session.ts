import type { EffortPrompt } from './preferences';
import type { SessionDoc, SetActual, SetKind, TrainingItem, TrainingSet } from './types';

/**
 * The running workout as a pure function: `applyEvent(state, event, now)`. Every
 * tap goes through it on every platform and is pinned by
 * `tests/fixtures/shared/workout-session.json` (Kotlin `training/WorkoutSession.kt`,
 * Swift `Shared/WorkoutSession.swift`). Times are instants, never counters, so a
 * killed app loses nothing. While a set is open, `actual` holds the values shown
 * for it; finishing drops the ones never done.
 */
export type WorkoutRest = { setId: string; startedAt: string; endsAt: string };

export type WorkoutHold = {
	setId: string;
	side: 'left' | 'right' | null;
	startedAt: string;
	/** null counts up. */
	endsAt: string | null;
};

export type WorkoutState = {
	id: string;
	/** The local day the workout started on. */
	date: string;
	startedAt: string;
	endedAt: string | null;
	doc: SessionDoc;
	/** Chosen to come next; forgotten once one of its sets is closed. */
	pickedItemId: string | null;
	/** Where the last set was closed. */
	lastItemId: string | null;
	rest: WorkoutRest | null;
	hold: WorkoutHold | null;
	/** The left side of a one-sided hold that waits for its right side. */
	leftDone: { setId: string; seconds: number } | null;
	/** The set whose "reps left" question is open. */
	effortAskedFor: string | null;
	/** Sets whose weight the user chose, which a change further up leaves alone. */
	touchedSetIds: string[];
};

export type WorkoutPhase = 'holding' | 'resting' | 'ready' | 'complete' | 'ended';

export type SetField = 'kg' | 'reps' | 'seconds' | 'meters';

export type WorkoutEvent =
	| {
			type: 'done';
			setId: string;
			/** The exercise needs a weight, so a set without one is refused. */
			needsWeight?: boolean;
			effortPrompt?: EffortPrompt;
			/** From a button outside the app, guarded against double taps. */
			remote?: boolean;
	  }
	| { type: 'adjust'; setId: string; field: SetField; delta: number; signed?: boolean }
	| { type: 'edit'; setId: string; patch: SetActual }
	| { type: 'skipSet'; setId: string }
	| { type: 'skipItem'; itemId: string }
	| { type: 'undo'; setId: string }
	| { type: 'addSet'; itemId: string; setId: string; kind?: SetKind }
	| { type: 'removeSet'; setId: string }
	| { type: 'addItem'; item: TrainingItem }
	| { type: 'removeItem'; itemId: string }
	| { type: 'moveItem'; itemId: string; toIndex: number }
	| { type: 'swapItem'; itemId: string; item: TrainingItem }
	| { type: 'setGroup'; itemId: string; group: string | null }
	| {
			type: 'configureItem';
			itemId: string;
			restSec?: number;
			note?: string | null;
			weightStepKg?: number | null;
	  }
	| { type: 'pick'; itemId: string }
	| { type: 'extendRest'; seconds: number }
	| { type: 'skipRest' }
	| { type: 'startHold'; setId: string }
	| { type: 'stopHold' }
	| { type: 'effort'; setId: string; value: number | null }
	| { type: 'finish'; at?: string };

export const WARMUP_REST_MAX_SEC = 60;
const REMOTE_GUARD_MS = 2000;

const ms = (iso: string) => Date.parse(iso);
const iso = (at: number) => new Date(at).toISOString();
const round3 = (value: number) => Math.round(value * 1000) / 1000;

const isOpen = (set: TrainingSet) => set.status === 'open';
const hasOpen = (item: TrainingItem) => item.sets.some(isOpen);

export function findSet(
	state: WorkoutState,
	setId: string
): { item: TrainingItem; set: TrainingSet } | null {
	for (const item of state.doc.items) {
		const set = item.sets.find((s) => s.id === setId);
		if (set) return { item, set };
	}
	return null;
}

const findItem = (state: WorkoutState, itemId: string) =>
	state.doc.items.find((item) => item.id === itemId) ?? null;

const groupOf = (state: WorkoutState, item: TrainingItem) =>
	item.group === null ? [item] : state.doc.items.filter((i) => i.group === item.group);

/** Warm-ups first, then the exercise with the fewest closed work sets, first in order. */
function openSetIn(items: TrainingItem[]): string | null {
	for (const item of items) {
		const warmup = item.sets.find((s) => isOpen(s) && s.kind === 'warmup');
		if (warmup) return warmup.id;
	}
	let best: { closed: number; setId: string } | null = null;
	for (const item of items) {
		const open = item.sets.find(isOpen);
		if (!open) continue;
		const closed = closedWorkSets(item);
		if (!best || closed < best.closed) best = { closed, setId: open.id };
	}
	return best?.setId ?? null;
}

const closedWorkSets = (item: TrainingItem) =>
	item.sets.filter((s) => s.kind === 'work' && !isOpen(s)).length;

export function nextSetId(state: WorkoutState): string | null {
	const { items } = state.doc;
	const picked = state.pickedItemId ? findItem(state, state.pickedItemId) : null;
	if (picked && hasOpen(picked)) return openSetIn([picked]);
	const lastIndex = items.findIndex((item) => item.id === state.lastItemId);
	if (lastIndex >= 0) {
		const here = openSetIn(groupOf(state, items[lastIndex]));
		if (here) return here;
	}
	const following = items.find((item, i) => i > lastIndex && hasOpen(item)) ?? items.find(hasOpen);
	return following ? openSetIn(groupOf(state, following)) : null;
}

export function phaseOf(state: WorkoutState, now: number): WorkoutPhase {
	if (state.endedAt) return 'ended';
	if (state.hold && (!state.hold.endsAt || ms(state.hold.endsAt) > now)) return 'holding';
	const open = state.doc.items.some(hasOpen);
	if (open && state.rest && ms(state.rest.endsAt) > now) return 'resting';
	return open ? 'ready' : 'complete';
}

/** Rest after `set` of `item` was closed, 0 for none. */
export function restAfter(state: WorkoutState, item: TrainingItem, set: TrainingSet): number {
	if (!state.doc.items.some(hasOpen)) return 0;
	if (set.kind === 'warmup') return Math.min(WARMUP_REST_MAX_SEC, item.restSec);
	const group = groupOf(state, item);
	const closed = closedWorkSets(item);
	const roundIsOpen = group.some(
		(other) =>
			closedWorkSets(other) < closed && other.sets.some((s) => isOpen(s) && s.kind === 'work')
	);
	return roundIsOpen ? 0 : Math.max(...group.map((other) => other.restSec));
}

const withDoc = (state: WorkoutState, items: TrainingItem[]): WorkoutState => ({
	...state,
	doc: { ...state.doc, items, rev: state.doc.rev + 1 }
});

const bump = (state: WorkoutState) => withDoc(state, state.doc.items);

const mapSet = (state: WorkoutState, setId: string, change: (set: TrainingSet) => TrainingSet) =>
	withDoc(
		state,
		state.doc.items.map((item) =>
			item.sets.some((s) => s.id === setId)
				? { ...item, sets: item.sets.map((s) => (s.id === setId ? change(s) : s)) }
				: item
		)
	);

const mapItem = (
	state: WorkoutState,
	itemId: string,
	change: (item: TrainingItem) => TrainingItem
) =>
	withDoc(
		state,
		state.doc.items.map((item) => (item.id === itemId ? change(item) : item))
	);

function asksEffort(item: TrainingItem, set: TrainingSet, prompt: EffortPrompt): boolean {
	if (set.kind !== 'work' || item.mode !== 'reps' || prompt === 'never') return false;
	return prompt === 'every' || !item.sets.some((s) => isOpen(s) && s.kind === 'work');
}

function closeSet(
	state: WorkoutState,
	setId: string,
	actual: SetActual,
	at: number,
	prompt: EffortPrompt
): WorkoutState {
	const closed = mapSet(state, setId, (set) => ({
		...set,
		actual,
		status: 'done',
		doneAt: iso(at)
	}));
	const { item, set } = findSet(closed, setId)!;
	const rest = restAfter(closed, item, set);
	return {
		...closed,
		hold: null,
		leftDone: null,
		lastItemId: item.id,
		pickedItemId: closed.pickedItemId === item.id ? null : closed.pickedItemId,
		rest: rest > 0 ? { setId, startedAt: iso(at), endsAt: iso(at + rest * 1000) } : null,
		effortAskedFor: asksEffort(item, set, prompt) ? setId : null
	};
}

/** A side or a whole set of a timed exercise ends after `seconds`. */
function endHold(state: WorkoutState, seconds: number, at: number): WorkoutState {
	const hold = state.hold!;
	const found = findSet(state, hold.setId);
	if (!found) return bump({ ...state, hold: null });
	if (hold.side === 'left')
		return bump({ ...state, hold: null, leftDone: { setId: hold.setId, seconds } });
	const actual: SetActual =
		hold.side === 'right'
			? { ...found.set.actual, seconds: state.leftDone?.seconds ?? seconds, secondsRight: seconds }
			: { ...found.set.actual, seconds };
	return closeSet(state, hold.setId, actual, at, 'never');
}

/**
 * Brings the state up to `now`: a hold past its end closes its set at that instant,
 * a rest past its end is over. A clock set back restarts the running count, so
 * neither lasts longer than it should.
 */
export function settle(state: WorkoutState, now: number): WorkoutState {
	if (state.endedAt) return state;
	let next = state;
	if (next.hold && ms(next.hold.startedAt) > now) {
		const { startedAt, endsAt } = next.hold;
		next = {
			...next,
			hold: {
				...next.hold,
				startedAt: iso(now),
				endsAt: endsAt && iso(now + ms(endsAt) - ms(startedAt))
			}
		};
	}
	if (next.hold?.endsAt && ms(next.hold.endsAt) <= now) {
		const end = ms(next.hold.endsAt);
		const seconds = Math.round((end - ms(next.hold.startedAt)) / 1000);
		next = endHold(next, seconds, end);
	}
	if (next.rest) {
		const { startedAt, endsAt, setId } = next.rest;
		if (ms(endsAt) <= now) next = { ...next, rest: null };
		else if (ms(startedAt) > now)
			next = {
				...next,
				rest: { setId, startedAt: iso(now), endsAt: iso(now + ms(endsAt) - ms(startedAt)) }
			};
	}
	return next;
}

function changeWeight(state: WorkoutState, setId: string, kg: number | null): WorkoutState {
	const { item, set } = findSet(state, setId)!;
	const before = set.actual?.kg ?? null;
	const position = item.sets.indexOf(set);
	const follows = (other: TrainingSet, i: number) =>
		i > position &&
		isOpen(other) &&
		other.kind === set.kind &&
		(other.actual?.kg ?? null) === before &&
		!state.touchedSetIds.includes(other.id);
	return {
		...mapItem(state, item.id, (it) => ({
			...it,
			sets: it.sets.map((s, i) =>
				s.id === setId || follows(s, i) ? { ...s, actual: { ...s.actual, kg } } : s
			)
		})),
		touchedSetIds: state.touchedSetIds.includes(setId)
			? state.touchedSetIds
			: [...state.touchedSetIds, setId]
	};
}

function edit(state: WorkoutState, setId: string, patch: SetActual): WorkoutState {
	const found = findSet(state, setId);
	if (!found) return state;
	const { kg, ...others } = patch;
	const rev = state.doc.rev;
	let next = state;
	if (kg !== undefined && (kg ?? null) !== (found.set.actual?.kg ?? null))
		next = changeWeight(next, setId, kg ?? null);
	if (Object.keys(others).length > 0)
		next = mapSet(next, setId, (set) => ({ ...set, actual: { ...set.actual, ...others } }));
	return next === state ? state : { ...next, doc: { ...next.doc, rev: rev + 1 } };
}

const dropSets = (state: WorkoutState, ids: string[]): WorkoutState => ({
	...state,
	hold: state.hold && ids.includes(state.hold.setId) ? null : state.hold,
	leftDone: state.leftDone && ids.includes(state.leftDone.setId) ? null : state.leftDone,
	effortAskedFor:
		state.effortAskedFor && ids.includes(state.effortAskedFor) ? null : state.effortAskedFor
});

function skip(state: WorkoutState, item: TrainingItem, ids: string[]): WorkoutState {
	const skipped = mapItem(dropSets(state, ids), item.id, (it) => ({
		...it,
		sets: it.sets.map((s) => (ids.includes(s.id) ? { ...s, status: 'skipped' as const } : s))
	}));
	return {
		...skipped,
		lastItemId: item.id,
		pickedItemId: skipped.pickedItemId === item.id ? null : skipped.pickedItemId,
		rest: skipped.doc.items.some(hasOpen) ? skipped.rest : null
	};
}

/** Takes the sets that were never done out of an exercise, and the exercise if none is left. */
function withoutOpenSets(items: TrainingItem[], itemId: string): TrainingItem[] {
	return items.flatMap((item) => {
		if (item.id !== itemId) return [item];
		const sets = item.sets.filter((s) => s.status === 'done');
		return sets.length > 0 ? [{ ...item, sets }] : [];
	});
}

/** An exercise whose partners are gone is no superset any more. */
const withoutLoneGroups = (items: TrainingItem[]): TrainingItem[] =>
	items.map((item) =>
		item.group !== null && !items.some((it) => it !== item && it.group === item.group)
			? { ...item, group: null }
			: item
	);

function addSet(state: WorkoutState, itemId: string, setId: string, kind?: SetKind): WorkoutState {
	const item = findItem(state, itemId);
	if (!item || findSet(state, setId)) return state;
	const last = item.sets.at(-1);
	const wanted = kind ?? last?.kind ?? 'work';
	const source = item.sets.findLast((s) => s.kind === wanted) ?? last;
	const added: TrainingSet = {
		id: setId,
		kind: wanted,
		target: source?.target ?? null,
		actual: source?.actual
			? {
					...source.actual,
					...(source.actual.secondsRight !== undefined && { secondsRight: null })
				}
			: null,
		effort: null,
		status: 'open',
		startedAt: null,
		doneAt: null,
		heart: null
	};
	const at =
		wanted === 'warmup'
			? item.sets.findLastIndex((s) => s.kind === 'warmup') + 1
			: item.sets.length;
	return mapItem(state, itemId, (it) => ({
		...it,
		sets: [...it.sets.slice(0, at), added, ...it.sets.slice(at)]
	}));
}

export const effortValue = (value: number): number =>
	Math.min(5, Math.max(0, Math.round(value * 2) / 2));

export function applyEvent(state: WorkoutState, event: WorkoutEvent, now: number): WorkoutState {
	const current = settle(state, now);

	// Rating and correcting a set still work after the end.
	if (event.type === 'effort') {
		const found = findSet(current, event.setId);
		if (!found) return current;
		const effort = event.value === null ? null : effortValue(event.value);
		return {
			...mapSet(current, event.setId, (set) => ({ ...set, effort })),
			effortAskedFor: current.effortAskedFor === event.setId ? null : current.effortAskedFor
		};
	}
	if (event.type === 'edit') return edit(current, event.setId, event.patch);
	if (current.endedAt) return current;

	switch (event.type) {
		case 'done': {
			const found = findSet(current, event.setId);
			if (!found || !isOpen(found.set) || current.hold) return current;
			const { item, set } = found;
			if (event.remote) {
				const last = lastDoneAt(current);
				if (last !== null && now - last < REMOTE_GUARD_MS && now >= last) return current;
			}
			const actual = set.actual ?? {};
			if (item.mode === 'reps' && (actual.reps ?? null) === null) return current;
			if (item.mode !== 'reps' && !actual.seconds) return current;
			if (event.needsWeight && (actual.kg ?? null) === null) return current;
			const left = current.leftDone?.setId === set.id ? current.leftDone.seconds : null;
			const closed =
				item.mode === 'seconds' && item.perSide
					? {
							...actual,
							seconds: left ?? actual.seconds,
							// Only a set taken back has a time of its own for the right side.
							secondsRight: left === null ? (actual.secondsRight ?? actual.seconds) : actual.seconds
						}
					: actual;
			return closeSet(current, set.id, closed, now, event.effortPrompt ?? 'last');
		}
		case 'adjust': {
			const found = findSet(current, event.setId);
			if (!found || !isOpen(found.set)) return current;
			const before = found.set.actual?.[event.field] ?? 0;
			const value = round3(before + event.delta);
			const next = event.signed ? value : Math.max(0, value);
			if (next === (found.set.actual?.[event.field] ?? null)) return current;
			return edit(current, event.setId, { [event.field]: next });
		}
		case 'skipSet': {
			const found = findSet(current, event.setId);
			if (!found || !isOpen(found.set)) return current;
			return skip(current, found.item, [event.setId]);
		}
		case 'skipItem': {
			const item = findItem(current, event.itemId);
			if (!item || !hasOpen(item)) return current;
			return skip(
				current,
				item,
				item.sets.filter(isOpen).map((s) => s.id)
			);
		}
		case 'undo': {
			const found = findSet(current, event.setId);
			if (!found || isOpen(found.set)) return current;
			const reopened = mapSet(current, event.setId, (set) => ({
				...set,
				status: 'open',
				doneAt: null,
				startedAt: null,
				effort: null
			}));
			return {
				...reopened,
				rest: reopened.rest?.setId === event.setId ? null : reopened.rest,
				effortAskedFor: reopened.effortAskedFor === event.setId ? null : reopened.effortAskedFor
			};
		}
		case 'addSet':
			return addSet(current, event.itemId, event.setId, event.kind);
		case 'removeSet': {
			const found = findSet(current, event.setId);
			if (!found || found.set.status === 'done') return current;
			const items = current.doc.items.flatMap((item) => {
				if (item.id !== found.item.id) return [item];
				const sets = item.sets.filter((s) => s.id !== event.setId);
				return sets.length > 0 ? [{ ...item, sets }] : [];
			});
			return withDoc(dropSets(current, [event.setId]), withoutLoneGroups(items));
		}
		case 'addItem':
			return findItem(current, event.item.id)
				? current
				: withDoc(current, [...current.doc.items, event.item]);
		case 'removeItem': {
			const item = findItem(current, event.itemId);
			if (!item) return current;
			return withDoc(
				dropSets(
					current,
					item.sets.map((s) => s.id)
				),
				withoutLoneGroups(withoutOpenSets(current.doc.items, event.itemId))
			);
		}
		case 'moveItem': {
			const items = [...current.doc.items];
			const from = items.findIndex((item) => item.id === event.itemId);
			const to = Math.min(items.length - 1, Math.max(0, event.toIndex));
			if (from < 0 || from === to) return current;
			items.splice(to, 0, ...items.splice(from, 1));
			return withDoc(current, items);
		}
		case 'swapItem': {
			const index = current.doc.items.findIndex((item) => item.id === event.itemId);
			if (index < 0 || findItem(current, event.item.id)) return current;
			const old = current.doc.items[index];
			const rest = withoutOpenSets([old], old.id);
			const items = [...current.doc.items];
			items.splice(index, 1, ...rest, { ...event.item, group: old.group });
			return {
				...withDoc(
					dropSets(
						current,
						old.sets.filter((s) => s.status !== 'done').map((s) => s.id)
					),
					items
				),
				pickedItemId: event.item.id
			};
		}
		case 'setGroup': {
			const item = findItem(current, event.itemId);
			if (!item || item.group === event.group) return current;
			return mapItem(current, event.itemId, (it) => ({ ...it, group: event.group }));
		}
		case 'configureItem': {
			if (!findItem(current, event.itemId)) return current;
			return mapItem(current, event.itemId, (it) => ({
				...it,
				restSec: event.restSec ?? it.restSec,
				note: event.note === undefined ? it.note : event.note,
				...(event.weightStepKg !== undefined && { weightStepKg: event.weightStepKg })
			}));
		}
		case 'pick': {
			const item = findItem(current, event.itemId);
			if (!item || !hasOpen(item) || current.hold) return current;
			return bump({ ...current, pickedItemId: event.itemId });
		}
		case 'extendRest': {
			if (phaseOf(current, now) !== 'resting') return current;
			const rest = current.rest!;
			const endsAt = Math.max(now, ms(rest.endsAt) + event.seconds * 1000);
			return bump({ ...current, rest: endsAt > now ? { ...rest, endsAt: iso(endsAt) } : null });
		}
		case 'skipRest':
			return current.rest ? bump({ ...current, rest: null }) : current;
		case 'startHold': {
			const found = findSet(current, event.setId);
			if (!found || !isOpen(found.set) || current.hold || found.item.mode === 'reps')
				return current;
			const { item, set } = found;
			const right = current.leftDone?.setId === set.id;
			const seconds =
				item.mode === 'seconds' ? (set.actual?.seconds ?? 0) : (set.target?.seconds ?? 0);
			const started = right
				? bump(current)
				: mapSet(current, set.id, (s) => ({ ...s, startedAt: iso(now) }));
			return {
				...started,
				leftDone: right ? current.leftDone : null,
				rest: null,
				hold: {
					setId: set.id,
					side: item.mode === 'seconds' && item.perSide ? (right ? 'right' : 'left') : null,
					startedAt: iso(now),
					endsAt: seconds > 0 ? iso(now + seconds * 1000) : null
				}
			};
		}
		case 'stopHold': {
			if (!current.hold) return current;
			const seconds = Math.floor((now - ms(current.hold.startedAt)) / 1000);
			if (seconds < 1) return bump({ ...current, hold: null });
			return endHold(current, seconds, now);
		}
		case 'finish': {
			const earliest = ms(current.startedAt) + 1000;
			const end = Math.max(earliest, event.at ? ms(event.at) : now);
			const items = current.doc.items.map((item) => ({
				...item,
				sets: item.sets.map((s) => (s.status === 'done' ? s : { ...s, actual: null }))
			}));
			return {
				...withDoc(current, items),
				endedAt: iso(end),
				rest: null,
				hold: null,
				leftDone: null,
				pickedItemId: null
			};
		}
	}
}

export function lastDoneAt(state: WorkoutState): number | null {
	const times = state.doc.items
		.flatMap((item) => item.sets)
		.flatMap((s) => (s.status === 'done' && s.doneAt ? [ms(s.doneAt)] : []));
	return times.length > 0 ? Math.max(...times) : null;
}

/** When a forgotten workout most likely ended: with its last set. */
export function suggestedEnd(state: WorkoutState): string {
	const last = lastDoneAt(state);
	return last === null ? state.startedAt : iso(last);
}

/** Done sets that were due a "reps left" answer and have none. */
export function unansweredEffort(state: WorkoutState, prompt: EffortPrompt): string[] {
	if (prompt === 'never') return [];
	return state.doc.items
		.filter((item) => item.mode === 'reps')
		.flatMap((item) => {
			const done = item.sets.filter((s) => s.status === 'done' && s.kind === 'work');
			const due = prompt === 'every' ? done : done.slice(-1);
			return due.filter((s) => s.effort === null).map((s) => s.id);
		});
}

export type PrefillInput = {
	/** Position among the sets of its kind. */
	index: number;
	kind: SetKind;
	/** Lowest and highest repetitions of the plan. */
	range: number[] | null;
	plannedKg?: number | null;
	plannedSeconds?: number | null;
	/** A weight the user accepted. */
	suggestedKg?: number | null;
	/** The done sets of the last workout with this exercise. */
	last: { kind: SetKind; actual: SetActual }[];
};

/** The values a set starts with. */
export function prefill(input: PrefillInput): {
	kg: number | null;
	reps: number | null;
	seconds: number | null;
} {
	const before = input.last.filter((s) => s.kind === input.kind);
	const same = before[Math.min(input.index, before.length - 1)]?.actual;
	const kg = input.suggestedKg ?? input.plannedKg ?? same?.kg ?? null;
	const [low, high] = input.range ?? [null, null];
	const lastReps = same?.reps ?? null;
	const sameWeight = kg === (same?.kg ?? null);
	const reps =
		lastReps === null || !sameWeight
			? (low ?? lastReps)
			: Math.min(high ?? lastReps, Math.max(low ?? lastReps, lastReps));
	return { kg, reps, seconds: input.plannedSeconds ?? same?.seconds ?? null };
}
