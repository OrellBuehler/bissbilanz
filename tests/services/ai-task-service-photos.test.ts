import 'fake-indexeddb/auto';
import { describe, expect, test, beforeEach, afterEach, vi } from 'vitest';

const h = vi.hoisted(() => ({ apiFetch: vi.fn(), prepareImage: vi.fn() }));

vi.mock('$lib/api/client', () => ({
	api: { GET: vi.fn(), POST: vi.fn(), PATCH: vi.fn(), DELETE: vi.fn() }
}));

vi.mock('$lib/services/entry-service.svelte', () => ({
	entryService: { refresh: vi.fn() }
}));

vi.mock('$lib/utils/api', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/utils/api')>()),
	apiFetch: h.apiFetch
}));

vi.mock('$lib/ocr/image', () => ({ prepareImage: h.prepareImage }));

vi.mock('@sentry/sveltekit', () => ({ captureException: vi.fn(), addBreadcrumb: vi.fn() }));

import { aiTaskService } from '../../src/lib/services/ai-task-service.svelte';
import { api } from '../../src/lib/api/client';
import { db } from '../../src/lib/db';
import { outbox } from '../../src/lib/outbox/outbox.svelte';
import * as Sentry from '@sentry/sveltekit';

vi.stubGlobal(
	'fetch',
	vi.fn(async () => new Response('{"ok":true}'))
);

const mockApi = api as unknown as {
	POST: ReturnType<typeof vi.fn>;
	PATCH: ReturnType<typeof vi.fn>;
};

const photoFiles = (count: number, size = 4000) =>
	Array.from(
		{ length: count },
		(_, index) => new File([new Uint8Array(size)], `IMG_${index}.heic`, { type: 'image/heic' })
	);

const urlsFor = (count: number) =>
	Array.from({ length: count }, (_, index) => `/uploads/${index}.webp`);

const uploadAnswers = (count: number) =>
	h.apiFetch.mockResolvedValue(
		new Response(JSON.stringify({ photoUrls: urlsFor(count) }), { status: 201 })
	);

const sentParts = () => {
	const body = h.apiFetch.mock.calls[0]![1].body as FormData;
	return body.getAll('photo') as File[];
};

beforeEach(async () => {
	vi.clearAllMocks();
	await db.outbox.clear();
	outbox.reset();
	vi.stubGlobal('navigator', { onLine: true });
	mockApi.POST.mockResolvedValue({ data: { task: { id: 't1', photoUrls: [] } } });
	mockApi.PATCH.mockResolvedValue({ data: { task: { id: 't1', photoUrls: [] } } });
});

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('aiTaskService photos', () => {
	test('uploads ten photos in one request, downscaled and in order, and creates the task with all urls', async () => {
		h.prepareImage.mockImplementation(
			async () => new Blob([new Uint8Array(500)], { type: 'image/jpeg' })
		);
		uploadAnswers(10);

		await aiTaskService.create({
			description: 'lunch',
			photoFiles: photoFiles(10),
			date: '2026-11-21'
		});

		expect(h.apiFetch).toHaveBeenCalledTimes(1);
		expect(h.apiFetch.mock.calls[0]![0]).toBe('/api/ai-tasks/photo');
		const parts = sentParts();
		expect(parts.map((file) => file.name)).toEqual(
			Array.from({ length: 10 }, (_, index) => `IMG_${index}.jpg`)
		);
		expect(parts.every((file) => file.type === 'image/jpeg' && file.size === 500)).toBe(true);
		expect(mockApi.POST).toHaveBeenCalledWith('/api/ai-tasks', {
			body: expect.objectContaining({ photoUrls: urlsFor(10), source: 'web' }),
			headers: expect.anything()
		});
	});

	test('sends the original when the browser cannot decode the photo and leaves a breadcrumb', async () => {
		h.prepareImage.mockRejectedValue(new Error('cannot decode'));
		uploadAnswers(2);
		const files = photoFiles(2);

		await aiTaskService.create({ photoFiles: files, date: '2026-11-21' });

		expect(sentParts().map((file) => file.name)).toEqual(['IMG_0.heic', 'IMG_1.heic']);
		expect(Sentry.addBreadcrumb).toHaveBeenCalledWith(
			expect.objectContaining({
				category: 'photos',
				data: expect.objectContaining({ reason: 'cannot decode', type: 'image/heic' })
			})
		);
	});

	test('keeps the original when downscaling would not make it smaller', async () => {
		h.prepareImage.mockImplementation(
			async () => new Blob([new Uint8Array(9000)], { type: 'image/jpeg' })
		);
		uploadAnswers(1);

		await aiTaskService.create({ photoFiles: photoFiles(1), date: '2026-11-21' });

		expect(sentParts().map((file) => file.name)).toEqual(['IMG_0.heic']);
	});

	test('an edit keeps the existing urls and appends the newly uploaded ones', async () => {
		h.prepareImage.mockImplementation(
			async () => new Blob([new Uint8Array(10)], { type: 'image/jpeg' })
		);
		uploadAnswers(3);

		await aiTaskService.update('t1', {
			photoUrls: ['/uploads/old-1.webp', '/uploads/old-2.webp'],
			photoFiles: photoFiles(3),
			date: '2026-11-21'
		});

		expect(mockApi.PATCH).toHaveBeenCalledWith('/api/ai-tasks/{id}', {
			params: { path: { id: 't1' } },
			body: expect.objectContaining({
				photoUrls: ['/uploads/old-1.webp', '/uploads/old-2.webp', ...urlsFor(3)]
			}),
			headers: expect.anything()
		});
	});

	test('a failed upload stops before the task is created', async () => {
		h.prepareImage.mockImplementation(
			async () => new Blob([new Uint8Array(10)], { type: 'image/jpeg' })
		);
		h.apiFetch.mockResolvedValue(new Response('{}', { status: 400 }));

		await expect(
			aiTaskService.create({ photoFiles: photoFiles(10), date: '2026-11-21' })
		).rejects.toThrow('photo_upload_failed');
		expect(mockApi.POST).not.toHaveBeenCalled();
	});
});

const noAnswer = () => mockApi.POST.mockRejectedValue(new TypeError('Failed to fetch'));
const created = (id = 't1') =>
	mockApi.POST.mockResolvedValue({
		data: { task: { id, photoUrls: [] } },
		response: new Response(null, { status: 201 })
	});
const bodies = () => mockApi.POST.mock.calls.map(([, init]) => init.body);

describe('a meal captured without the server', () => {
	beforeEach(() => {
		h.prepareImage.mockImplementation(
			async () => new Blob([new Uint8Array(10)], { type: 'image/jpeg' })
		);
		uploadAnswers(1);
	});

	test('waits with its photos, over a restart, and is sent once', async () => {
		vi.stubGlobal('navigator', { onLine: false });
		const result = await aiTaskService.create({
			description: ' lunch ',
			photoFiles: photoFiles(1),
			date: '2026-11-21'
		});
		expect(result).toBe('waiting');
		expect(h.apiFetch).not.toHaveBeenCalled();

		outbox.reset();
		await outbox.reload();
		expect(aiTaskService.waiting).toMatchObject([
			{ input: { description: 'lunch', date: '2026-11-21' }, state: 'waiting', refusal: null }
		]);
		expect(aiTaskService.waiting[0]!.photos[0]!.data.byteLength).toBe(10);

		vi.stubGlobal('navigator', { onLine: true });
		created();
		await outbox.retryNow();
		expect(bodies()).toMatchObject([{ description: 'lunch', photoUrls: ['/uploads/0.webp'] }]);
		expect(aiTaskService.waiting).toEqual([]);
		expect(await db.outbox.count()).toBe(0);
	});

	test('does not upload the photos again when only the meal did not get through', async () => {
		noAnswer();
		await aiTaskService.create({ photoFiles: photoFiles(1), date: '2026-11-21' });
		created();
		await outbox.retryNow();
		expect(h.apiFetch).toHaveBeenCalledOnce();
		expect(bodies()).toHaveLength(2);
	});

	test('keeps the time it was captured when it arrives much later', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(new Date(2026, 10, 21, 12, 30));
		vi.stubGlobal('navigator', { onLine: false });
		await aiTaskService.create({ description: 'today', date: '2026-11-21' });
		await aiTaskService.create({ description: 'yesterday', date: '2026-11-20' });
		const eatenAt = new Date(2026, 10, 21, 8).toISOString();
		await aiTaskService.create({ description: 'timed', date: '2026-11-21', eatenAt });
		vi.setSystemTime(new Date(2026, 10, 21, 19, 0));
		vi.stubGlobal('navigator', { onLine: true });
		created();
		await outbox.retryNow();
		expect(bodies().map((body) => [body.description, body.eatenAt])).toEqual([
			['today', new Date(2026, 10, 21, 12, 30).toISOString()],
			['yesterday', undefined],
			['timed', eatenAt]
		]);
		vi.useRealTimers();
	});

	test('can be changed while it waits, and is not sent while it is being changed', async () => {
		vi.stubGlobal('navigator', { onLine: false });
		await aiTaskService.create({ description: 'soup', date: '2026-11-21' });
		const { id } = aiTaskService.waiting[0]!;
		await aiTaskService.holdWaiting(id);
		vi.stubGlobal('navigator', { onLine: true });
		created();
		await outbox.retryNow();
		expect(mockApi.POST).not.toHaveBeenCalled();
		expect(
			await aiTaskService.updateWaiting(id, { description: 'pea soup', date: '2026-11-21' })
		).toBe('sent');
		expect(bodies()).toMatchObject([{ description: 'pea soup' }]);
		expect(
			await aiTaskService.updateWaiting(id, { description: 'too late', date: '2026-11-21' })
		).toBe('gone');
	});

	test('goes out after an edit was called off', async () => {
		vi.stubGlobal('navigator', { onLine: false });
		await aiTaskService.create({ description: 'soup', date: '2026-11-21' });
		const { id } = aiTaskService.waiting[0]!;
		await aiTaskService.holdWaiting(id);
		vi.stubGlobal('navigator', { onLine: true });
		created();
		await aiTaskService.releaseWaiting(id);
		expect(bodies()).toMatchObject([{ description: 'soup' }]);
	});

	test('one the server refuses stays for the user, who sends it again under a new key', async () => {
		vi.stubGlobal('navigator', { onLine: false });
		await aiTaskService.create({ description: 'soup', date: '2026-11-21' });
		vi.stubGlobal('navigator', { onLine: true });
		mockApi.POST.mockResolvedValueOnce({
			error: { error: 'nope' },
			response: new Response(null, { status: 400 })
		});
		await outbox.retryNow();
		const [waiting] = aiTaskService.waiting;
		expect(waiting).toMatchObject({ state: 'refused', refusal: { code: 'create_failed' } });
		created();
		await aiTaskService.retryWaiting(waiting!.id);
		const keys = mockApi.POST.mock.calls.map(([, init]) => init.headers['idempotency-key']);
		expect(new Set(keys).size).toBe(2);
		expect(aiTaskService.waiting).toEqual([]);
	});

	test('an edit made twice offline is sent once, with the photos of both', async () => {
		vi.stubGlobal('navigator', { onLine: false });
		const edit = (description: string) =>
			aiTaskService.update('t1', {
				description,
				date: '2026-11-21',
				photoUrls: ['/uploads/old.webp'],
				photoFiles: photoFiles(1)
			});
		await edit('first');
		await edit('second');
		vi.stubGlobal('navigator', { onLine: true });
		uploadAnswers(2);
		mockApi.PATCH.mockResolvedValue({
			data: { task: { id: 't1', photoUrls: [] } },
			response: new Response(null, { status: 200 })
		});
		await outbox.retryNow();
		expect(mockApi.PATCH).toHaveBeenCalledOnce();
		expect(mockApi.PATCH.mock.calls[0]![1].body).toMatchObject({
			description: 'second',
			photoUrls: ['/uploads/old.webp', '/uploads/0.webp', '/uploads/1.webp']
		});
		expect(sentParts()).toHaveLength(2);
	});
});
