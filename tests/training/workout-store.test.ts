import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { TrainingItem } from '$lib/training/types';
import { trainingItem, trainingSet } from '../helpers/training';

const captureException = vi.fn();
vi.mock('@sentry/sveltekit', () => ({
	captureException: (...args: unknown[]) => captureException(...args),
	captureMessage: vi.fn(),
	addBreadcrumb: vi.fn()
}));

class MemoryStorage {
	private data = new Map<string, string>();
	full = false;
	get length() {
		return this.data.size;
	}
	key = (i: number) => [...this.data.keys()][i] ?? null;
	getItem = (key: string) => this.data.get(key) ?? null;
	setItem = (key: string, value: string) => {
		if (this.full) throw new DOMException('full', 'QuotaExceededError');
		this.data.set(key, value);
	};
	removeItem = (key: string) => void this.data.delete(key);
}

const NOW = Date.parse('2026-03-02T17:00:00.000Z');
const HOUR = 60 * 60_000;
let storage: MemoryStorage;
let onStorage: (event: { key: string }) => void;

const catalogModule = await import('$lib/training/catalog');
const { db } = await import('$lib/db');
const { clearWorkoutDrafts, draftKey } = await import('$lib/training/draft');
const { trainingService } = await import('$lib/services/training-service.svelte');
const store = await import('$lib/stores/workout.svelte');

const squat = (): TrainingItem =>
	trainingItem('i1', [
		trainingSet('a', { status: 'open', doneAt: null }),
		trainingSet('b', { status: 'open', doneAt: null })
	]);
const done = (setId: string) =>
	({ type: 'done', setId, needsWeight: true, effortPrompt: 'never' }) as const;

beforeEach(async () => {
	vi.useFakeTimers({ now: NOW, toFake: ['Date'] });
	storage = new MemoryStorage();
	vi.stubGlobal('localStorage', storage);
	vi.stubGlobal('window', {
		addEventListener: (_type: string, listener: typeof onStorage) => (onStorage = listener)
	});
	vi.stubGlobal('navigator', { onLine: false });
	captureException.mockClear();
	await Promise.all(db.tables.map((t) => t.clear()));
	store.loadWorkout('u1');
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.useRealTimers();
	vi.restoreAllMocks();
});

describe('the running workout', () => {
	test('is still there after a reload in the middle of a set', async () => {
		await store.startWorkout({ items: [squat()] });
		expect(store.dispatchWorkout(done('a'))).toBe(true);
		store.dispatchWorkout({ type: 'edit', setId: 'b', patch: { kg: 85 } });

		store.loadWorkout('u1');

		const state = store.getWorkout()!;
		expect(state.doc.items[0].sets.map((s) => [s.status, s.actual?.kg])).toEqual([
			['done', 80],
			['open', 85]
		]);
		expect(state.rest?.endsAt).toBe(new Date(NOW + 120_000).toISOString());
	});

	test('takes the body weight of the day with it', async () => {
		await db.weightEntries.bulkAdd([
			{ id: 'w1', weightKg: 71, entryDate: '2026-02-20' },
			{ id: 'w2', weightKg: 99, entryDate: '2026-04-01' }
		] as never[]);
		expect((await store.startWorkout()).doc.bodyWeightKg).toBe(71);
	});

	test('starting while one runs keeps the running one', async () => {
		const first = await store.startWorkout({ items: [squat()] });
		expect((await store.startWorkout()).id).toBe(first.id);
	});

	test('belongs to one user of the browser', async () => {
		await store.startWorkout();
		store.loadWorkout('u2');
		expect(store.getWorkout()).toBeNull();
		store.loadWorkout('u1');
		expect(store.getWorkout()).not.toBeNull();
	});

	test('a tap goes to what another tab stored, not over it', async () => {
		await store.startWorkout({ items: [squat()] });
		const key = draftKey('u1');
		const other = JSON.parse(storage.getItem(key)!);
		other.state.doc.notes = 'from the other tab';
		storage.setItem(key, JSON.stringify(other));

		store.dispatchWorkout(done('a'));
		expect(store.getWorkout()!.doc.notes).toBe('from the other tab');
	});

	test('goes on in this tab, with a warning, when the browser cannot store it', async () => {
		await store.startWorkout({ items: [squat()] });
		storage.full = true;
		store.dispatchWorkout(done('a'));
		store.dispatchWorkout(done('b'));
		expect(store.isWorkoutUnsaved()).toBe(true);
		expect(store.getWorkout()!.doc.items[0].sets.every((s) => s.status === 'done')).toBe(true);
		storage.full = false;
		store.updateWorkoutNote('ok');
		expect(store.isWorkoutUnsaved()).toBe(false);
	});

	test('an unreadable copy is put aside, not deleted', () => {
		storage.setItem(draftKey('u1'), '{"state": broken');
		store.loadWorkout('u1');
		expect(store.getWorkout()).toBeNull();
		expect(storage.length).toBe(1);
		expect(storage.getItem(storage.key(0)!)).toBe('{"state": broken');
		clearWorkoutDrafts();
		expect(storage.length).toBe(0);
	});
});

describe('the clock of the workout', () => {
	test('a rest that is over goes away, which is no change of the workout', async () => {
		await store.startWorkout({ items: [squat()] });
		store.dispatchWorkout(done('a'));
		const { rev } = store.getWorkout()!.doc;
		expect(store.settleWorkout(NOW + 60_000)).toBe(false);
		expect(store.getWorkout()!.rest).not.toBeNull();
		expect(store.settleWorkout(NOW + 121_000)).toBe(false);
		expect(store.getWorkout()!.rest).toBeNull();
		expect(store.getWorkout()!.doc.rev).toBe(rev);
	});

	test('a hold that is over completes its set', async () => {
		const plank = trainingItem(
			'i1',
			[trainingSet('a', { status: 'open', doneAt: null, target: null, actual: { seconds: 30 } })],
			{ mode: 'seconds' }
		);
		await store.startWorkout({ items: [plank] });
		store.dispatchWorkout({ type: 'startHold', setId: 'a' });
		expect(store.settleWorkout(NOW + 60_000)).toBe(true);
		expect(store.getWorkout()!.doc.items[0].sets[0].status).toBe('done');
	});

	test('without a workout there is nothing to do', async () => {
		expect(store.settleWorkout()).toBe(false);
		expect(store.dispatchWorkout(done('a'))).toBe(false);
		store.updateWorkoutNote('nobody reads this');
		expect(await store.finishWorkout()).toBeNull();
		await store.discardWorkout();
		await store.uploadWorkout({ force: true });
		expect(store.getWorkout()).toBeNull();
		expect(await db.syncQueue.count()).toBe(0);
	});

	test('another tab that stored or ended the workout is followed', async () => {
		await store.startWorkout({ items: [squat()] });
		const key = draftKey('u1');
		const stored = JSON.parse(storage.getItem(key)!);
		stored.state.doc.notes = 'from the other tab';
		storage.setItem(key, JSON.stringify(stored));
		onStorage({ key: 'something else' });
		expect(store.getWorkout()!.doc.notes).toBeNull();
		onStorage({ key });
		expect(store.getWorkout()!.doc.notes).toBe('from the other tab');
		storage.removeItem(key);
		expect(store.dispatchWorkout(done('a'))).toBe(false);
		expect(store.getWorkout()).toBeNull();
	});
});

describe('ending a workout', () => {
	test('works without the exercise list, only its results are missing', async () => {
		vi.spyOn(catalogModule, 'loadCatalog').mockRejectedValueOnce(new Error('offline'));
		await store.startWorkout({ items: [squat()] });
		store.dispatchWorkout(done('a'));
		vi.setSystemTime(NOW + HOUR);
		const row = await store.finishWorkout();
		expect(captureException).toHaveBeenCalledTimes(1);
		expect(row).toMatchObject({ netKcal: null, endedAt: new Date(NOW + HOUR).toISOString() });
		expect(await db.trainingSessions.count()).toBe(1);
	});

	test('stores it with its results, queues it and clears the running copy', async () => {
		await store.startWorkout({ items: [squat()] });
		store.dispatchWorkout(done('a'));
		vi.setSystemTime(NOW + HOUR);
		const row = await store.finishWorkout();

		expect(store.getWorkout()).toBeNull();
		expect(storage.getItem(draftKey('u1'))).toBeNull();
		const stored = await db.trainingSessions.get(row!.id);
		expect(stored).toMatchObject({ endedAt: new Date(NOW + HOUR).toISOString() });
		expect(stored!.doc.items[0].sets[1].actual).toBeNull();
		expect(await db.syncQueue.toArray()).toMatchObject([
			{ method: 'PUT', url: `/api/training/sessions/${row!.id}` }
		]);
	});

	test('a copy goes to the server at most every five minutes unless forced', async () => {
		await store.startWorkout({ items: [squat()] });
		await store.uploadWorkout();
		const [first] = await db.syncQueue.toArray();
		vi.setSystemTime(NOW + 60_000);
		await store.uploadWorkout();
		expect((await db.syncQueue.toArray())[0].idempotencyKey).toBe(first.idempotencyKey);
		store.dispatchWorkout(done('a'));
		await store.uploadWorkout();
		expect((await db.syncQueue.toArray())[0].idempotencyKey).toBe(first.idempotencyKey);
		await store.uploadWorkout({ force: true });
		const rows = await db.syncQueue.toArray();
		expect(rows).toHaveLength(1);
		expect(rows[0].idempotencyKey).not.toBe(first.idempotencyKey);
		expect(JSON.parse(rows[0].body).endedAt).toBeNull();
	});

	test('a copy that is already sent is not sent again', async () => {
		await store.startWorkout({ items: [squat()] });
		store.dispatchWorkout(done('a'));
		await store.uploadWorkout();
		await db.syncQueue.clear();
		vi.setSystemTime(NOW + HOUR);
		await store.uploadWorkout();
		await store.uploadWorkout({ force: true });
		expect(await db.syncQueue.count()).toBe(0);
	});

	test('an empty workout is not sent, unless the server has a fuller copy', async () => {
		await store.startWorkout();
		await store.uploadWorkout({ force: true });
		expect(await db.syncQueue.count()).toBe(0);

		store.dispatchWorkout({ type: 'addItem', item: squat() });
		await store.uploadWorkout({ force: true });
		store.dispatchWorkout({ type: 'removeItem', itemId: squat().id });
		await store.uploadWorkout({ force: true });
		const [sent] = await db.syncQueue.toArray();
		expect(JSON.parse(sent.body).doc.items).toEqual([]);
	});

	test('discarding deletes the copy on the server if there is one', async () => {
		await store.startWorkout({ items: [squat()] });
		await store.discardWorkout();
		expect(await db.syncQueue.count()).toBe(0);

		const { id } = await store.startWorkout({ items: [squat()] });
		await store.uploadWorkout();
		await store.discardWorkout();
		expect(await db.trainingSessions.count()).toBe(0);
		expect(await db.syncQueue.toArray()).toMatchObject([
			{ method: 'DELETE', url: `/api/training/sessions/${id}` }
		]);
	});
});

describe('a forgotten workout', () => {
	/** A workout with one set whose copy was sent, `hours` later; the server answers with `change`. */
	async function abandoned(hours: number, change?: (id: string) => Promise<unknown>) {
		const { id } = await store.startWorkout({ items: [squat()] });
		vi.setSystemTime(NOW + 10 * 60_000);
		store.dispatchWorkout(done('a'));
		await store.uploadWorkout();
		await db.syncQueue.clear();
		vi.setSystemTime(NOW + hours * HOUR);
		vi.spyOn(trainingService, 'refreshSessions').mockImplementation(async () => {
			await change?.(id);
			return !!change;
		});
		return id;
	}
	/** A set that was done within five minutes of the upload, so the copy lacks it. */
	const addUnsentSet = () => {
		const now = Date.now();
		vi.setSystemTime(NOW + 11 * 60_000);
		store.dispatchWorkout(done('b'));
		vi.setSystemTime(now);
	};
	const correct = (id: string) =>
		db.trainingSessions
			.where('id')
			.equals(id)
			.modify((row) => {
				row.endedAt = new Date(NOW + HOUR).toISOString();
				row.doc.rev++;
			});

	test.each([3, 25])('gives way to its deletion on another device after %i h', async (hours) => {
		await abandoned(hours, (id) => db.trainingSessions.delete(id));
		await store.closeForgottenWorkout();
		expect(store.getWorkout()).toBeNull();
		expect(await db.trainingSessions.count()).toBe(0);
		expect(await db.syncQueue.count()).toBe(0);
	});

	test.each([3, 25])('gives way to a correction on another device after %i h', async (hours) => {
		const id = await abandoned(hours, correct);
		await store.closeForgottenWorkout();
		expect(store.getWorkout()).toBeNull();
		expect((await db.trainingSessions.get(id))!.endedAt).toBe(new Date(NOW + HOUR).toISOString());
		expect(await db.syncQueue.count()).toBe(0);
	});

	test('ends as usual when the copy that was sent is unchanged', async () => {
		const id = await abandoned(25, async () => {});
		await store.closeForgottenWorkout();
		expect(store.getWorkout()).toBeNull();
		expect((await db.trainingSessions.get(id))!.endedAt).toBe(
			new Date(NOW + 10 * 60_000).toISOString()
		);
		expect(await db.syncQueue.count()).toBe(1);
	});

	test('stays open while the server does not answer', async () => {
		await abandoned(25);
		await store.closeForgottenWorkout();
		expect(store.getWorkout()).not.toBeNull();
		expect(await db.syncQueue.count()).toBe(0);
	});

	test('is not sent over the copy others may have changed when its screen is left', async () => {
		await abandoned(3, async () => {});
		addUnsentSet();
		await store.uploadWorkout();
		expect(await db.syncQueue.count()).toBe(0);
	});

	test('sends the sets the server lacks once it said that nobody changed the copy', async () => {
		await abandoned(3, async () => {});
		addUnsentSet();
		await store.closeForgottenWorkout();
		expect(store.getWorkout()).not.toBeNull();
		const [sent] = await db.syncQueue.toArray();
		expect(JSON.parse(sent.body)).toMatchObject({ endedAt: null });
		expect(JSON.parse(sent.body).doc.items[0].sets[1].status).toBe('done');
		await db.syncQueue.clear();
		await store.closeForgottenWorkout();
		expect(await db.syncQueue.count()).toBe(0);
	});

	test('ended by hand gives way to what another device did', async () => {
		const id = await abandoned(3, correct);
		expect(await store.finishForgottenWorkout()).toBe(true);
		expect(store.getWorkout()).toBeNull();
		expect((await db.trainingSessions.get(id))!.endedAt).toBe(new Date(NOW + HOUR).toISOString());
		expect(await db.syncQueue.count()).toBe(0);
	});

	test('ended by hand ends at its last set, and stays without an answer', async () => {
		const id = await abandoned(3);
		expect(await store.finishForgottenWorkout()).toBe(false);
		expect(store.getWorkout()).not.toBeNull();
		expect(await db.syncQueue.count()).toBe(0);

		vi.spyOn(trainingService, 'refreshSessions').mockResolvedValue(true);
		expect(await store.finishForgottenWorkout()).toBe(true);
		expect(store.getWorkout()).toBeNull();
		expect((await db.trainingSessions.get(id))!.endedAt).toBe(
			new Date(NOW + 10 * 60_000).toISOString()
		);
	});

	test('is left alone for a day, then ends with its last set', async () => {
		const { id } = await store.startWorkout({ items: [squat()] });
		vi.setSystemTime(NOW + 10 * 60_000);
		store.dispatchWorkout(done('a'));

		vi.setSystemTime(NOW + 23 * HOUR);
		await store.closeForgottenWorkout();
		expect(store.getWorkout()).not.toBeNull();
		expect(store.quietFor(store.getWorkout()!)).toBeGreaterThan(store.FORGOTTEN_AFTER_MS);

		vi.setSystemTime(NOW + 25 * HOUR);
		await store.closeForgottenWorkout();
		expect(store.getWorkout()).toBeNull();
		expect((await db.trainingSessions.get(id))!.endedAt).toBe(
			new Date(NOW + 10 * 60_000).toISOString()
		);
	});

	test('without a set it is dropped', async () => {
		await store.startWorkout({ items: [squat()] });
		vi.setSystemTime(NOW + 25 * HOUR);
		await store.closeForgottenWorkout();
		expect(store.getWorkout()).toBeNull();
		expect(await db.trainingSessions.count()).toBe(0);
	});
});

describe('signing out during a workout', () => {
	const deliver = () => db.syncQueue.clear();

	test('sends its last sets and says whether the server has them', async () => {
		expect(await store.handOverWorkout(deliver)).toBe(true);
		await store.startWorkout();
		expect(await store.handOverWorkout(deliver)).toBe(true);

		store.dispatchWorkout({ type: 'addItem', item: squat() });
		await store.uploadWorkout();
		store.dispatchWorkout(done('a'));
		const sent: string[] = [];
		const isSent = await store.handOverWorkout(async () => {
			for (const { body } of await db.syncQueue.toArray()) sent.push(body);
			await deliver();
		});
		expect(isSent).toBe(true);
		expect(JSON.parse(sent[0]).doc.items[0].sets[0].status).toBe('done');
		expect(await store.handOverWorkout(async () => {})).toBe(true);
	});

	test('says so when the server refused it', async () => {
		await store.startWorkout({ items: [squat()] });
		const refuse = () =>
			db.syncQueue.toCollection().modify({ failedAt: 1, failureReason: 'HTTP 400' });
		expect(await store.handOverWorkout(refuse)).toBe(false);
	});

	test('writes nothing over a quiet workout while the server does not answer', async () => {
		vi.spyOn(trainingService, 'refreshSessions').mockResolvedValue(false);
		await store.startWorkout({ items: [squat()] });
		store.dispatchWorkout(done('a'));
		await store.uploadWorkout();
		await deliver();
		vi.setSystemTime(NOW + 3 * HOUR);
		expect(await store.handOverWorkout(deliver)).toBe(true);

		store.updateWorkoutNote('Left knee fine');
		expect(await store.handOverWorkout(deliver)).toBe(false);
		expect(await db.syncQueue.count()).toBe(0);
	});
});
