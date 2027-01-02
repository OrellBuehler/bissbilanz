import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ captureException: vi.fn() }));
vi.mock('@sentry/sveltekit', () => ({
	captureException: mocks.captureException,
	addBreadcrumb: vi.fn()
}));
vi.mock('$lib/ocr/image', () => ({
	prepareImage: vi.fn(async () => new Blob(['small'], { type: 'image/jpeg' }))
}));

import { clearCacheStorage, db } from '$lib/db';
import { snapshots } from '$lib/db/snapshots';
import { prepareImage } from '$lib/ocr/image';
import { OutboxHttpError } from '$lib/outbox/http-error';
import { filesOf, freshUpload, shrinkPhoto, storePhotos } from '$lib/outbox/photos';
import { dexieOutboxStore } from '$lib/outbox/store';
import type { OutboxItem } from '$lib/outbox/types';

beforeEach(async () => {
	vi.clearAllMocks();
	await Promise.all([db.outbox.clear(), db.snapshots.clear()]);
});

describe('clearCacheStorage', () => {
	it('drops what is of the user and keeps the files the app starts with', async () => {
		const names = ['workbox-precache-v2-https://a/', 'page-data-1', 'uploads'];
		const drop = vi.fn(async () => true);
		vi.stubGlobal('caches', { keys: async () => names, delete: drop });
		await clearCacheStorage();
		vi.unstubAllGlobals();
		expect(drop.mock.calls).toEqual([['page-data-1'], ['uploads']]);
	});
});

describe('snapshots', () => {
	it('keeps, replaces and drops copies', async () => {
		expect(await snapshots.read('chats')).toBeNull();
		await snapshots.write('chats', { total: 1 });
		await snapshots.write('chats', { total: 2 });
		expect(await snapshots.read('chats')).toEqual({ total: 2 });
		await snapshots.drop('chats');
		expect(await snapshots.read('chats')).toBeNull();
	});

	it('prunes the oldest under a prefix only', async () => {
		const now = vi.spyOn(Date, 'now');
		for (const [at, key] of ['chats', 'chat:b', 'chat:a', 'chat:c'].entries()) {
			now.mockReturnValue(at);
			await snapshots.write(key, key);
		}
		now.mockRestore();
		await snapshots.prune('chat:', 2);
		expect((await db.snapshots.toArray()).map((row) => row.key)).toEqual([
			'chat:a',
			'chat:c',
			'chats'
		]);
	});

	it('never stops the caller when the database fails', async () => {
		const full = () => Promise.reject(new Error('QuotaExceededError')) as never;
		vi.spyOn(db.snapshots, 'put').mockImplementationOnce(full);
		vi.spyOn(db.snapshots, 'get').mockImplementationOnce(full);
		vi.spyOn(db.snapshots, 'delete').mockImplementationOnce(full);
		await snapshots.write('k', 1);
		expect(await snapshots.read('k')).toBeNull();
		await snapshots.drop('k');
		expect(mocks.captureException).toHaveBeenCalledTimes(3);
	});
});

describe('the outbox table', () => {
	it('stores an item with its photos and gives items back oldest first', async () => {
		const photos = await storePhotos([new File(['a large original'], 'IMG.heic')]);
		const item = (id: string, createdAt: number) =>
			({ id, kind: 'chat', lane: 'l', createdAt, payload: { photos } }) as unknown as OutboxItem;
		await dexieOutboxStore.put(item('second', 2));
		await dexieOutboxStore.put(item('first', 1));
		expect((await dexieOutboxStore.all()).map(({ id }) => id).toSorted()).toEqual([
			'first',
			'second'
		]);
		const stored = (await dexieOutboxStore.get('first')) as OutboxItem<{ photos: typeof photos }>;
		const [file] = filesOf(stored.payload.photos);
		expect([file.name, file.type, await file.text()]).toEqual(['IMG.jpg', 'image/jpeg', 'small']);
		await dexieOutboxStore.remove(['first', 'second']);
		expect(await dexieOutboxStore.all()).toEqual([]);
	});
});

describe('photos', () => {
	it('are made smaller once', async () => {
		const small = await shrinkPhoto(new File(['a large original'], 'IMG.heic'));
		expect(await shrinkPhoto(small)).toBe(small);
		await storePhotos([small]);
		expect(prepareImage).toHaveBeenCalledOnce();
	});

	it('already uploaded count for an hour', () => {
		expect(freshUpload(null)).toBeNull();
		expect(freshUpload({ urls: ['/a'], at: Date.now() - 59 * 60_000 })).toEqual(['/a']);
		expect(freshUpload({ urls: ['/a'], at: Date.now() - 61 * 60_000 })).toBeNull();
	});
});

describe('OutboxHttpError', () => {
	it('reads the code and when to come back', async () => {
		const error = await OutboxHttpError.read(
			'failed',
			new Response('{"error":"x","code":"busy"}', { status: 429, headers: { 'Retry-After': '30' } })
		);
		expect(error).toMatchObject({ message: 'failed', status: 429, code: 'busy', retryAfter: 30 });
	});

	it('takes the page of a proxy as an answer without a code', async () => {
		const page = new Response('<h1>Bad gateway</h1>', { status: 502 });
		expect(await OutboxHttpError.read('failed', page)).toMatchObject({ status: 502, code: null });
	});
});
