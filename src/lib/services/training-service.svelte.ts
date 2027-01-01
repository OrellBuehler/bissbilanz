import { liveQuery } from 'dexie';
import { browser } from '$app/env';
import { db } from '$lib/db';
import { api } from '$lib/api/client';
import { refreshTable } from './base';
import {
	enqueueDocument,
	pendingIdsFor,
	requestDrain,
	TRAINING_HISTORY_KEY
} from '$lib/stores/offline-queue';
import { shiftDate, today } from '$lib/utils/dates';
import { lastSetsOf, type LastTime } from '$lib/training/session';
import { TRAINING_SCHEMA_VERSION } from '$lib/training/types';
import type { DexieTrainingExercise, DexieTrainingSession } from '$lib/db/types';

/** Between two reads of the whole history a refresh covers this many days. */
const REFRESH_DAYS = 90;
/** So often the whole history is read again: an old workout can change on another device too. */
const HISTORY_INTERVAL_MS = 7 * 86_400_000;
const PAGE = 100;

/**
 * A document write of the training module. A 404 on one means that the server does not
 * know these routes (yet), not that the row is gone, so it is parked instead of dropped.
 */
export const isTrainingWrite = (req: { method: string; url: string }) =>
	req.method === 'PUT' && req.url.startsWith('/api/training/');

const sessions = () =>
	liveQuery(() => db.trainingSessions.orderBy('startedAt').reverse().toArray());

/** The workouts of one day, the latest first. */
const sessionsOn = (date: string) =>
	liveQuery(async () => {
		const rows = await db.trainingSessions.where('date').equals(date).sortBy('startedAt');
		return rows.reverse();
	});

const session = (id: string) => liveQuery(() => db.trainingSessions.get(id));

const exercises = () => liveQuery(() => db.trainingExercises.toArray());

/** The rows written since the page was loaded, in order. */
const written: string[] = [];
const noteWrite = (id: string) => void written.push(id);

/**
 * A written document carries the version of this build, whatever the stored one said: by it
 * a later server knows which fields this build could not send, and keeps them.
 */
const ownVersion = <T extends { schemaVersion: number }>(doc: T): T => ({
	...doc,
	schemaVersion: TRAINING_SCHEMA_VERSION
});

/**
 * The rows a refresh that starts now may not touch: a write that was sent while the server
 * was asked has left the queue, but its answer does not have it yet.
 */
async function changedFromNow(table: string): Promise<() => string[]> {
	const since = written.length;
	const queued = await pendingIdsFor(table);
	return () => [...queued, ...written.slice(since)];
}

async function fetchSessions(from?: string): Promise<DexieTrainingSession[] | null> {
	const rows: DexieTrainingSession[] = [];
	let before: string | undefined;
	do {
		const { data } = await api.GET('/api/training/sessions', {
			params: { query: { from, before, limit: PAGE } }
		});
		if (!data) return null;
		rows.push(...(data.sessions as DexieTrainingSession[]));
		before = data.nextBefore ?? undefined;
	} while (before);
	return rows;
}

/** All workouts the first time and once a week, the last 90 days otherwise. False without an answer. */
async function refreshSessions(): Promise<boolean> {
	if (!browser) return false;
	const read = await db.syncMeta.get(TRAINING_HISTORY_KEY);
	const isRecent = read && Date.now() - read.lastSyncedAt < HISTORY_INTERVAL_MS;
	const from = isRecent ? shiftDate(today(), -REFRESH_DAYS) : undefined;
	return refreshTable<DexieTrainingSession>({
		table: db.trainingSessions,
		syncTableName: 'trainingSessions',
		refreshedKey: from ? undefined : TRAINING_HISTORY_KEY,
		keepParked: true,
		writtenMeanwhile: await changedFromNow('trainingSessions'),
		fetchServer: () => fetchSessions(from),
		keepLocalRow: (row) => !from || row.date >= from
	});
}

async function refreshExercises(): Promise<void> {
	if (!browser) return;
	await refreshTable<DexieTrainingExercise>({
		table: db.trainingExercises,
		syncTableName: 'trainingExercises',
		keepParked: true,
		writtenMeanwhile: await changedFromNow('trainingExercises'),
		fetchServer: async () => {
			const { data } = await api.GET('/api/training/exercises');
			return data ? (data.exercises as DexieTrainingExercise[]) : null;
		}
	});
}

const refresh = () => Promise.all([refreshSessions(), refreshExercises()]);

/**
 * Changes a workout on this device and queues it, in one transaction. `change` gets it as it
 * is stored at that moment, so that two changes right after each other both stay. Every write
 * goes through the queue: a workout is replaced as a whole, so two requests of the same one
 * must never overtake each other.
 */
async function changeSession(
	id: string,
	change: (stored: DexieTrainingSession | undefined) => DexieTrainingSession | undefined
): Promise<void> {
	await db.transaction('rw', db.trainingSessions, db.syncQueue, async () => {
		const stored = await db.trainingSessions.get(id);
		const changed = change(stored);
		if (!changed) return;
		const { date, startedAt, endedAt, netKcal, doc } = $state.snapshot(changed);
		const body = { date, startedAt, endedAt, netKcal, doc: ownVersion(doc) };
		await db.trainingSessions.put({
			...stored,
			id,
			...body,
			updatedAt: new Date().toISOString()
		} as DexieTrainingSession);
		await enqueueDocument('PUT', `/api/training/sessions/${id}`, body, {
			affectedTable: 'trainingSessions',
			affectedId: id
		});
	});
	noteWrite(id);
	requestDrain();
}

const saveSession = (row: DexieTrainingSession) => changeSession(row.id, () => row);

const storedSession = (id: string) => db.trainingSessions.get(id);

/** The queue still holds a change to this workout, one the server refused included. */
const isUnsent = async (id: string) =>
	(await pendingIdsFor('trainingSessions', { includeFailed: true })).has(id);

async function deleteSession(id: string): Promise<void> {
	await db.transaction('rw', db.trainingSessions, db.syncQueue, async () => {
		await db.trainingSessions.delete(id);
		await enqueueDocument(
			'DELETE',
			`/api/training/sessions/${id}`,
			{},
			{
				affectedTable: 'trainingSessions',
				affectedId: id
			}
		);
	});
	noteWrite(id);
	requestDrain();
}

async function saveExercise(row: DexieTrainingExercise): Promise<void> {
	const { id, name, archived, doc } = $state.snapshot(row);
	const body = { name, archived, doc: ownVersion(doc) };
	await db.transaction('rw', db.trainingExercises, db.syncQueue, async () => {
		const stored = await db.trainingExercises.get(id);
		await db.trainingExercises.put({
			...stored,
			id,
			...body,
			updatedAt: new Date().toISOString()
		} as DexieTrainingExercise);
		await enqueueDocument('PUT', `/api/training/exercises/${id}`, body, {
			affectedTable: 'trainingExercises',
			affectedId: id
		});
	});
	noteWrite(id);
	requestDrain();
}

/** The done sets of the newest finished workout with this exercise. */
async function lastTime(exerciseId: string, exceptSessionId?: string): Promise<LastTime | null> {
	let found: LastTime | null = null;
	await db.trainingSessions
		.orderBy('startedAt')
		.reverse()
		.until(() => found !== null)
		.each((row) => {
			if (row.id !== exceptSessionId) found = lastSetsOf(row, exerciseId);
		});
	return found;
}

/** The weight of the user on a day: the newest entry up to it. */
async function bodyWeightOn(date: string): Promise<number | null> {
	const day = (await db.weightEntries.where('entryDate').belowOrEqual(date).last())?.entryDate;
	if (!day) return null;
	const entries = await db.weightEntries.where('entryDate').equals(day).sortBy('loggedAt');
	return entries.at(-1)!.weightKg;
}

export const trainingService = {
	sessions,
	sessionsOn,
	session,
	exercises,
	refresh,
	refreshSessions,
	refreshExercises,
	storedSession,
	isUnsent,
	changeSession,
	saveSession,
	deleteSession,
	saveExercise,
	lastTime,
	bodyWeightOn
};
