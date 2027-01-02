/**
 * A food or recipe photo picked without a server, through the real upload helper, services,
 * offline queue and sync loop; only fetch is stubbed. The server must get the photo first,
 * then the write with its URL, and never the name the photo has on the device.
 */
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const state = vi.hoisted(() => ({
	serverDown: false,
	captureException: vi.fn(),
	captureMessage: vi.fn()
}));
vi.mock('@sentry/sveltekit', () => ({
	captureException: state.captureException,
	captureMessage: state.captureMessage,
	addBreadcrumb: vi.fn(),
	logger: { error: vi.fn() }
}));
vi.mock('$lib/stores/sync-state.svelte', () => ({
	addSyncConflict: vi.fn(),
	addSyncError: vi.fn(),
	setSyncing: vi.fn(),
	setPendingCount: vi.fn(),
	setFailedCount: vi.fn(),
	setLastSyncedAt: vi.fn(),
	clearSyncErrors: vi.fn(),
	setAuthRequired: vi.fn(),
	setServerDown: vi.fn(),
	getSyncState: () => ({ serverDown: state.serverDown })
}));
vi.mock('$lib/paraglide/messages', () => ({
	image_upload_failed: () => 'upload failed',
	image_uploaded: () => 'uploaded',
	image_removed: () => 'removed',
	image_remove_failed: () => 'remove failed',
	offline_photo_kept: () => 'waiting',
	offline_photo_refused: () => 'photo refused',
	offline_no_room: () => 'no room',
	sync_error_item: ({ reason }: { reason: string }) => `rejected: ${reason}`
}));
vi.mock('svelte-sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock('$lib/ocr/image', () => ({
	prepareImage: vi.fn(async () => new Blob(['small'], { type: 'image/jpeg' }))
}));
vi.mock('$lib/api/client', async () => {
	const { apiFetch } = await import('$lib/utils/api');
	const call =
		(method: string) =>
		async (path: string, opts: { params?: { path?: { id: string } }; body?: unknown } = {}) => {
			const response = await apiFetch(path.replace('{id}', opts.params?.path?.id ?? ''), {
				method,
				headers: { 'content-type': 'application/json' },
				body: opts.body === undefined ? undefined : JSON.stringify(opts.body)
			});
			const parsed = await response.json();
			return response.ok ? { data: parsed, response } : { error: parsed, response };
		};
	return {
		api: {
			GET: call('GET'),
			POST: call('POST'),
			PUT: call('PUT'),
			PATCH: call('PATCH'),
			DELETE: call('DELETE')
		}
	};
});

const { toast } = await import('svelte-sonner');
const { db } = await import('$lib/db');
const { addSyncError } = await import('$lib/stores/sync-state.svelte');
const { foodService } = await import('$lib/services/food-service.svelte');
const { recipeService } = await import('$lib/services/recipe-service.svelte');
const { entryService } = await import('$lib/services/entry-service.svelte');
const { retryNow } = await import('$lib/stores/offline-queue');
const { syncQueue } = await import('$lib/stores/sync');
const { isWaitingPhoto, sweepWaitingPhotos, waitingPhotoPreview } =
	await import('$lib/photos/waiting-photos');
const { removeImage, uploadImage, uploadImageFile } = await import('$lib/utils/image-upload');

const FOOD = 'f0000000-0000-4000-8000-000000000001';
const RECIPE = 'c0000000-0000-4000-8000-000000000001';
const HOUR = 60 * 60_000;

type Sent = { line: string; body: Record<string, unknown>; purpose: FormDataEntryValue | null };
let sent: Sent[];
let uploads: number;
let reported: unknown[];
let network: { onLine: boolean };
/** What the server answers instead of taking the request. */
let refuse: (line: string) => Response | undefined;

const json = (status: number, body: unknown) =>
	new Response(JSON.stringify(body), {
		status,
		headers: { 'content-type': 'application/json' }
	});
const writes = () => sent.filter((request) => !request.line.startsWith('GET'));
const lines = () => writes().map((request) => request.line);
const photo = () => new File(['a large camera photo'], 'dish.png', { type: 'image/png' });
const skyr = { name: 'Skyr', servingSize: 100, servingUnit: 'g', calories: 60 } as never;

const reconnect = async () => {
	network.onLine = true;
	await retryNow();
	return syncQueue();
};

beforeEach(async () => {
	sent = [];
	uploads = 0;
	reported = [];
	refuse = () => undefined;
	state.serverDown = false;
	network = { onLine: false };
	vi.clearAllMocks();
	vi.stubGlobal('navigator', network);
	vi.stubGlobal(
		'fetch',
		vi.fn(async (url: string, init: RequestInit) => {
			if (url === '/api/health') return json(200, {});
			const line = `${init.method ?? 'GET'} ${url}`;
			const isUpload = init.body instanceof FormData;
			const body = typeof init.body === 'string' ? JSON.parse(init.body) : {};
			sent.push({ line, body, purpose: isUpload ? (init.body as FormData).get('purpose') : null });
			const refused = refuse(line);
			if (refused) return refused;
			if (isUpload) return json(201, { imageUrl: `/uploads/${++uploads}.webp` });
			if (line.startsWith('GET')) return json(404, {});
			const key = url.startsWith('/api/foods') ? 'food' : 'recipe';
			const id = key === 'food' ? FOOD : RECIPE;
			return json(200, { [key]: { ...body, id } });
		})
	);
	await Promise.all(db.tables.map((table) => table.clear()));
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
	expect(state.captureException.mock.calls).toEqual(reported);
});

describe('a photo picked without a server', () => {
	test('shows at once and goes out with the food it was picked for', async () => {
		const imageUrl = (await uploadImageFile(photo()))!;
		expect(isWaitingPhoto(imageUrl)).toBe(true);
		expect(await waitingPhotoPreview(imageUrl)).toBe(`data:image/jpeg;base64,${btoa('small')}`);

		await foodService.create({ ...(skyr as object), imageUrl } as never);
		const [local] = await db.foods.toArray();
		expect(local.imageUrl).toBe(imageUrl);
		await entryService.create({
			foodId: local.id,
			mealType: 'Lunch',
			servings: 1,
			date: '2026-03-02'
		});
		expect(sent).toEqual([]);

		await reconnect();
		expect(lines().slice(0, 2)).toEqual(['POST /api/images/upload', 'POST /api/foods']);
		expect(writes()[1].body).toMatchObject({ name: 'Skyr', imageUrl: '/uploads/1.webp' });
		expect((await db.foods.toArray()).map((food) => food.imageUrl)).toEqual(['/uploads/1.webp']);
		expect((await db.foodEntries.toArray()).map((entry) => entry.imageUrl)).toEqual([
			'/uploads/1.webp'
		]);
		expect(await waitingPhotoPreview(imageUrl)).not.toBeNull();
	});

	test('goes out once, however many changes name it', async () => {
		await db.foods.put({
			id: FOOD,
			name: 'Skyr',
			kind: 'food',
			imageUrl: '/uploads/old.webp'
		} as never);
		const imageUrl = await uploadImage(photo(), { type: 'food', id: FOOD });
		expect(vi.mocked(toast.success).mock.calls).toEqual([['waiting']]);
		expect((await db.foods.get(FOOD))?.imageUrl).toBe(imageUrl);
		await foodService.update(FOOD, { name: 'Skyr nature', imageUrl });

		await reconnect();
		expect(lines()).toEqual([
			'POST /api/images/upload',
			`PATCH /api/foods/${FOOD}`,
			`PATCH /api/foods/${FOOD}`
		]);
		expect(writes()[1].body).toEqual({ imageUrl: '/uploads/1.webp' });
		expect(writes()[2].body).toEqual({ name: 'Skyr nature', imageUrl: '/uploads/1.webp' });

		// The form was still open and is saved days later.
		vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 48 * HOUR });
		await foodService.update(FOOD, { name: 'Skyr', imageUrl });
		await syncQueue();
		expect(uploads).toBe(1);
		expect(writes().at(-1)?.body).toEqual({ name: 'Skyr', imageUrl: '/uploads/1.webp' });
	});

	test('takes the photos of a recipe and its steps along', async () => {
		const dish = await uploadImageFile(photo(), 'recipe-create');
		const step = await uploadImageFile(photo(), 'recipe-step', 'recipe_step');
		await recipeService.create({
			name: 'Soup',
			totalServings: 2,
			imageUrl: dish,
			ingredients: [],
			steps: [
				{ text: 'Chop', imageUrl: step },
				{ text: 'Cook', imageUrl: null }
			]
		});
		expect((await db.recipes.toArray())[0].imageUrl).toBe(dish);

		await reconnect();
		expect(writes().map((request) => request.purpose)).toEqual([null, 'recipe_step', null]);
		expect(writes()[2].body).toMatchObject({
			imageUrl: '/uploads/1.webp',
			steps: [
				{ text: 'Chop', imageUrl: '/uploads/2.webp' },
				{ text: 'Cook', imageUrl: null }
			]
		});
		expect((await db.recipeSteps.toArray()).map((row) => row.imageUrl).sort()).toEqual([
			'/uploads/2.webp',
			null
		]);
	});

	test('is not the end of the change when the server does not take it', async () => {
		await db.foods.put({ id: FOOD, name: 'Skyr', kind: 'food' } as never);
		const imageUrl = await uploadImageFile(photo());
		await foodService.update(FOOD, { name: 'Skyr nature', imageUrl });
		refuse = (line) =>
			line.endsWith('/upload') ? json(400, { error: 'not an image' }) : undefined;

		await reconnect();
		expect(writes().at(-1)).toMatchObject({
			line: `PATCH /api/foods/${FOOD}`,
			body: { name: 'Skyr nature' }
		});
		expect(writes().at(-1)?.body).not.toHaveProperty('imageUrl');
		expect(vi.mocked(addSyncError).mock.calls).toEqual([['photo refused']]);
		expect((await db.foods.get(FOOD))?.imageUrl).toBeNull();
		expect(await db.syncQueue.count()).toBe(0);
	});

	test('waits again when the server goes away during the upload', async () => {
		const imageUrl = await uploadImageFile(photo());
		await foodService.create({ ...(skyr as object), imageUrl } as never);
		refuse = () => json(503, {});

		await reconnect();
		expect(lines()).toEqual(['POST /api/images/upload']);
		expect(await db.syncQueue.count()).toBe(1);
		expect(vi.mocked(addSyncError).mock.calls).toEqual([]);

		refuse = () => undefined;
		await reconnect();
		expect(lines().slice(1)).toEqual(['POST /api/images/upload', 'POST /api/foods']);
		expect(await db.syncQueue.count()).toBe(0);
	});

	test('is uploaded again when its write came too late for the first upload', async () => {
		await db.foods.put({ id: FOOD, name: 'Skyr', kind: 'food' } as never);
		await uploadImage(photo(), { type: 'food', id: FOOD });
		refuse = (line) => (line.startsWith('PATCH') ? json(503, {}) : undefined);
		await reconnect();
		await reconnect();
		expect(uploads).toBe(1);

		// An upload nothing refers to is deleted after a day.
		refuse = () => undefined;
		vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 2 * HOUR });
		await reconnect();
		expect(uploads).toBe(2);
		expect(writes().at(-1)?.body).toEqual({ imageUrl: '/uploads/2.webp' });
	});

	test('picked while it was away, saved once it is back', async () => {
		const imageUrl = await uploadImageFile(photo());
		network.onLine = true;
		const result = await foodService.create({ ...(skyr as object), imageUrl } as never);
		expect(result.status).toBe('queued');
		await syncQueue();
		expect(lines()).toEqual(['POST /api/images/upload', 'POST /api/foods']);
	});
});

describe('which photos wait', () => {
	beforeEach(() => {
		network.onLine = true;
	});

	test('none while the server takes them', async () => {
		expect(await uploadImageFile(photo())).toBe('/uploads/1.webp');
		expect(await db.waitingPhotos.count()).toBe(0);
	});

	test.each([401, 429, 502, 503])('those the server answers with a %s', async (status) => {
		refuse = () => json(status, {});
		expect(isWaitingPhoto(await uploadImageFile(photo()))).toBe(true);
	});

	test('those nobody answers, and no request is made while that is known', async () => {
		vi.mocked(fetch).mockImplementationOnce(() => Promise.reject(new TypeError('Failed to fetch')));
		expect(isWaitingPhoto(await uploadImageFile(photo()))).toBe(true);
		state.serverDown = true;
		vi.mocked(fetch).mockClear();
		expect(isWaitingPhoto(await uploadImageFile(photo()))).toBe(true);
		expect(fetch).not.toHaveBeenCalled();
	});

	test('not one the device has no room for', async () => {
		network.onLine = false;
		const full = new DOMException('full', 'QuotaExceededError');
		vi.spyOn(db.waitingPhotos, 'add').mockRejectedValueOnce(full);
		expect(await uploadImageFile(photo())).toBeNull();
		expect(vi.mocked(toast.error).mock.calls).toEqual([['no room']]);
		reported = [[full, expect.objectContaining({ level: 'warning' })]];
	});

	test.each([400, 413, 500])('not one the server answers with a %s', async (status) => {
		refuse = () => json(status, {});
		expect(await uploadImageFile(photo())).toBeNull();
		expect(vi.mocked(toast.error).mock.calls).toEqual([['upload failed']]);
		expect(await db.waitingPhotos.count()).toBe(0);
	});
});

describe('uploadImage and removeImage', () => {
	beforeEach(async () => {
		network.onLine = true;
		await db.recipes.put({ id: RECIPE, name: 'Soup', totalServings: 2, stepCount: 0 } as never);
	});

	test('attach and detach a photo', async () => {
		expect(await uploadImage(photo(), { type: 'recipe', id: RECIPE })).toBe('/uploads/1.webp');
		expect(await removeImage({ type: 'recipe', id: RECIPE })).toBe(true);
		expect(writes().slice(1)).toMatchObject([
			{ line: `PATCH /api/recipes/${RECIPE}`, body: { imageUrl: '/uploads/1.webp' } },
			{ line: `PATCH /api/recipes/${RECIPE}`, body: { imageUrl: null } }
		]);
		expect(vi.mocked(toast.success).mock.calls).toEqual([['uploaded'], ['removed']]);
	});

	test('say so when the server refuses the change', async () => {
		refuse = (line) => (line.startsWith('PATCH') ? json(422, { error: 'no' }) : undefined);
		expect(await uploadImage(photo(), { type: 'recipe', id: RECIPE })).toBeNull();
		expect(await removeImage({ type: 'recipe', id: RECIPE })).toBe(false);
		expect(vi.mocked(toast.error).mock.calls).toEqual([['upload failed'], ['remove failed']]);
	});
});

describe('sweepWaitingPhotos', () => {
	test('keeps a day, and for as long as a change needs them', async () => {
		const abandoned = (await uploadImageFile(photo()))!;
		await uploadImage(photo(), { type: 'food', id: FOOD });
		await sweepWaitingPhotos();
		expect(await db.waitingPhotos.count()).toBe(2);

		await sweepWaitingPhotos(Date.now() + 25 * HOUR);
		expect(await db.waitingPhotos.count()).toBe(1);
		expect(await waitingPhotoPreview(abandoned)).toBeNull();

		await reconnect();
		expect(uploads).toBe(1);
		await sweepWaitingPhotos(Date.now() + 25 * HOUR);
		expect(await db.waitingPhotos.count()).toBe(0);
	});
});

describe('foods without a server', () => {
	test('are edited from the copy on the device', async () => {
		await db.foods.put({ id: FOOD, name: 'Skyr', kind: 'food' } as never);
		expect((await foodService.forEditing(FOOD))?.name).toBe('Skyr');
		network.onLine = true;
		refuse = () => json(503, {});
		expect((await foodService.forEditing(FOOD))?.name).toBe('Skyr');
		refuse = () => json(200, { food: { id: FOOD, name: 'Skyr nature' } });
		expect((await foodService.forEditing(FOOD))?.name).toBe('Skyr nature');
		refuse = () => json(404, {});
		expect(await foodService.forEditing(FOOD)).toBeNull();
	});

	test('are deleted here at once and there later', async () => {
		await db.foods.put({ id: FOOD, name: 'Skyr', kind: 'food' } as never);
		expect((await foodService.delete(FOOD)).status).toBe('queued');
		expect(await db.foods.count()).toBe(0);
		await reconnect();
		expect(lines()).toEqual([`DELETE /api/foods/${FOOD}`]);
	});
});
