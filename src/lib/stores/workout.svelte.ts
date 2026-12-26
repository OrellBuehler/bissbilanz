import * as Sentry from '@sentry/sveltekit';
import { browser } from '$app/env';
import {
	draftKey,
	readDraft,
	removeDraft,
	writeDraft,
	type WorkoutDraft
} from '$lib/training/draft';
import { loadCatalog } from '$lib/training/catalog';
import { newWorkout, sessionRow } from '$lib/training/session';
import {
	applyEvent,
	lastDoneAt,
	settle,
	suggestedEnd,
	type WorkoutEvent,
	type WorkoutState
} from '$lib/training/workout-session';
import type { TrainingItem, TrainingSession } from '$lib/training/types';
import { trainingService } from '$lib/services/training-service.svelte';
import { today } from '$lib/utils/dates';

/** While a workout runs, the server gets a copy at most this often. */
const UPLOAD_EVERY_MS = 5 * 60_000;
/** After this long without a set the app asks whether the workout still runs. */
export const FORGOTTEN_AFTER_MS = 2 * 60 * 60_000;
/** After this long it finishes the workout itself, with the time of the last set. */
const FINISH_AFTER_MS = 24 * 60 * 60_000;

/**
 * The running workout of this device. Every tap reads the stored copy, goes through
 * `applyEvent`, is stored and only then drawn, so a reload or a second tab loses nothing.
 */
let userId: string | null = null;
let draft = $state.raw<WorkoutDraft | null>(null);
let storageFailed = $state(false);

const onStorage = (event: StorageEvent) => {
	if (userId && event.key === draftKey(userId)) draft = readDraft(userId);
};

/** Reads the workout of this user. Safe to call on every page visit. */
export function loadWorkout(user: string): void {
	if (!browser) return;
	if (userId === null) window.addEventListener('storage', onStorage);
	userId = user;
	draft = readDraft(user);
}

export const getWorkout = (): WorkoutState | null => draft?.state ?? null;

/** True once a tap could not be stored: the workout then lives in this tab only. */
export const isWorkoutUnsaved = (): boolean => storageFailed;

function store(next: WorkoutDraft): void {
	draft = next;
	if (!userId) return;
	try {
		writeDraft(userId, next);
		storageFailed = false;
	} catch (err) {
		storageFailed = true;
		Sentry.captureException(err, { level: 'warning', extra: { context: 'workout.store' } });
	}
}

/** The stored copy, which another tab may have changed; this tab's when storing failed. */
const current = (): WorkoutDraft | null => (userId && !storageFailed ? readDraft(userId) : draft);

export async function startWorkout(
	options: { name?: string | null; items?: TrainingItem[] } = {}
): Promise<WorkoutState> {
	const running = current();
	if (running) return running.state;
	const date = today();
	const state = newWorkout({
		id: crypto.randomUUID(),
		now: Date.now(),
		date,
		bodyWeightKg: await trainingService.bodyWeightOn(date),
		...options
	});
	store({ state, uploadedAt: null, uploadedRev: null });
	return state;
}

/** Applies one tap; false when it was ignored. */
export function dispatchWorkout(event: WorkoutEvent, now = Date.now()): boolean {
	const running = current();
	if (!running) {
		draft = null;
		return false;
	}
	const state = applyEvent(running.state, event, now);
	store({ ...running, state });
	return state.doc.rev !== running.state.doc.rev;
}

export function updateWorkoutNote(notes: string | null): void {
	const running = current();
	if (!running) return;
	const { state } = running;
	store({ ...running, state: { ...state, doc: { ...state.doc, notes, rev: state.doc.rev + 1 } } });
}

/** Closes holds and rests that are over; true when a hold just completed its set. */
export function settleWorkout(now = Date.now()): boolean {
	if (!draft) return false;
	const state = settle(draft.state, now);
	if (state === draft.state) return false;
	const completed = state.doc.rev !== draft.state.doc.rev;
	const running = current();
	if (running) store({ ...running, state: settle(running.state, now) });
	return completed;
}

/** Sends a copy of the running workout, e.g. when its screen is left. */
export async function uploadWorkout({ force = false } = {}): Promise<void> {
	const running = current();
	if (!running || (running.state.doc.items.length === 0 && !running.uploadedAt)) return;
	if (!force && running.uploadedAt && Date.now() - running.uploadedAt < UPLOAD_EVERY_MS) return;
	store({ ...running, uploadedAt: Date.now(), uploadedRev: null });
	await trainingService.saveSession(sessionRow(running.state, null));
	const latest = current();
	if (latest?.state.id === running.state.id)
		store({ ...latest, uploadedRev: running.state.doc.rev });
}

/** Ends the workout and stores it; the running copy goes only once that has worked. */
export async function finishWorkout(at?: string): Promise<TrainingSession | null> {
	const running = current();
	if (!running) return null;
	const state = applyEvent(running.state, { type: 'finish', at }, Date.now());
	// Offline without the catalogue the workout is stored without its results.
	const catalog = await loadCatalog().catch((err: unknown) => {
		Sentry.captureException(err, { level: 'warning', extra: { context: 'workout.finish' } });
		return null;
	});
	const row = sessionRow(state, catalog);
	await trainingService.saveSession(row);
	forget();
	return row;
}

export async function discardWorkout(): Promise<void> {
	const running = current();
	forget();
	if (running?.uploadedAt) await trainingService.deleteSession(running.state.id);
}

function forget(): void {
	draft = null;
	if (userId) removeDraft(userId);
}

/** How long ago the last set was closed, or the workout started. */
export const quietFor = (state: WorkoutState, now = Date.now()): number =>
	now - (lastDoneAt(state) ?? Date.parse(state.startedAt));

/** The copy that was sent has been deleted or corrected on another device since. */
async function isOvertaken({ state, uploadedRev }: WorkoutDraft): Promise<boolean> {
	if (uploadedRev == null) return false;
	const stored = await trainingService.storedSession(state.id);
	return stored?.doc.rev !== uploadedRev;
}

/**
 * Finishes a workout nobody has touched for a day; one without a set is dropped. Once other
 * devices may change the copy that was sent, theirs wins; without an answer from the server
 * nothing is closed.
 */
export async function closeForgottenWorkout(): Promise<void> {
	const quiet = () => {
		const running = current();
		return running && quietFor(running.state) >= FORGOTTEN_AFTER_MS ? running : null;
	};
	const found = quiet();
	if (!found) return;
	if (found.uploadedAt && !(await trainingService.refreshSessions())) return;
	const running = quiet();
	if (!running) return;
	if (await isOvertaken(running)) return forget();
	if (quietFor(running.state) < FINISH_AFTER_MS) return;
	if (lastDoneAt(running.state) === null) await discardWorkout();
	else await finishWorkout(suggestedEnd(running.state));
}
