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

/** Nothing in it, and no copy on the server either. */
const isBlank = (running: WorkoutDraft) =>
	running.state.doc.items.length === 0 && !running.uploadedAt;

/** The copy that was sent holds everything. */
const isSent = (running: WorkoutDraft) => running.uploadedRev === running.state.doc.rev;

/**
 * Sends a copy of the running workout, e.g. when its screen is left. `force` is for callers
 * that have asked the server about the copy it has.
 */
export async function uploadWorkout({ force = false } = {}): Promise<void> {
	const running = current();
	if (!running || isBlank(running) || isSent(running)) return;
	if (!force && running.uploadedAt) {
		if (isQuiet(running) || Date.now() - running.uploadedAt < UPLOAD_EVERY_MS) return;
	}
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

/** A workout that another device has logged a set of in the last two hours. */
export const isLiveElsewhere = (session: TrainingSession): boolean =>
	!session.endedAt &&
	Date.now() - Date.parse(session.updatedAt ?? session.startedAt) < FORGOTTEN_AFTER_MS;

/** Quiet for so long that other devices may correct or delete the copy that was sent. */
const isQuiet = (running: WorkoutDraft) => quietFor(running.state) >= FORGOTTEN_AFTER_MS;

/** The copy that was sent has been deleted or corrected on another device since. */
async function isOvertaken({ state, uploadedRev }: WorkoutDraft): Promise<boolean> {
	if (uploadedRev == null) return false;
	const stored = await trainingService.storedSession(state.id);
	return stored?.doc.rev !== uploadedRev;
}

/**
 * What other devices did to the copy of a quiet workout wins: the one here is then dropped.
 * False when the server did not answer, so that nothing may be written over that copy.
 */
async function askServer(): Promise<boolean> {
	const found = current();
	if (!found?.uploadedAt || !isQuiet(found)) return true;
	if (!(await trainingService.refreshSessions())) return false;
	const running = current();
	if (running && isQuiet(running) && (await isOvertaken(running))) forget();
	return true;
}

/** Ends the workout at its last set, or drops it when none is done. */
async function endAtLastSet({ state }: WorkoutDraft): Promise<void> {
	if (lastDoneAt(state) === null) await discardWorkout();
	else await finishWorkout(suggestedEnd(state));
}

/**
 * Finishes a workout nobody has touched for a day; one without a set is dropped. Before that
 * its last sets are sent, unless the server has them or does not answer.
 */
export async function closeForgottenWorkout(): Promise<void> {
	const found = current();
	if (!found || !isQuiet(found) || !(await askServer())) return;
	const running = current();
	if (!running || !isQuiet(running)) return;
	if (quietFor(running.state) >= FINISH_AFTER_MS) await endAtLastSet(running);
	else if (running.uploadedAt) await uploadWorkout({ force: true });
}

/** The user ends a forgotten workout; false when it stays because the server did not answer. */
export async function finishForgottenWorkout(): Promise<boolean> {
	if (!(await askServer())) return false;
	const running = current();
	if (running) await endAtLastSet(running);
	return true;
}

/**
 * Sends the running workout as it is now, before the user signs out. False when the server
 * does not have it, a refused upload included: its last sets are then on this device only.
 */
export async function handOverWorkout(deliver: () => Promise<unknown>): Promise<boolean> {
	const asked = await askServer();
	const found = current();
	if (!found || isBlank(found)) return true;
	if (asked) await uploadWorkout({ force: true });
	await deliver();
	const running = current();
	if (!running) return true;
	return isSent(running) && !(await trainingService.isUnsent(running.state.id));
}
