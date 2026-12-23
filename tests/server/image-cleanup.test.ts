import { describe, test, expect, beforeEach, afterAll, vi } from 'vitest';
import { mkdtemp, mkdir, readdir, rm, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const UPLOAD_DIR = await mkdtemp(join(tmpdir(), 'bissbilanz-uploads-'));
process.env.UPLOAD_DIR = UPLOAD_DIR;

type Rows = { foods: string[]; recipes: string[]; recipeSteps: string[]; aiTasks: string[] };
const noRows = (): Rows => ({ foods: [], recipes: [], recipeSteps: [], aiTasks: [] });
let referenced: Rows = noRows();
let uploadOwned = true;
let chatAttached = false;
let chatQueued = false;
let queuedPhotos: string[] = [];
let queuedPages = 0;
let startsDuringScan = false;
let messagesRead = false;
let forgetCalls = 0;
let dbError: Error | null = null;
const pageQueries = { foods: 0, recipes: 0, recipeSteps: 0, aiTasks: 0 };

const schema = await import('$lib/server/schema');

const fakeDB = {
	select() {
		return {
			from(table: unknown) {
				if (table === schema.uploads)
					return {
						where: () => ({ limit: async () => (uploadOwned ? [{ filename: 'owned' }] : []) })
					};
				if (table === schema.chatMessages)
					return {
						where: () => ({
							limit: async () => (chatAttached ? [{ id: 'message-1' }] : []),
							orderBy: () => ({
								limit: async () => {
									messagesRead = true;
									return [];
								}
							})
						})
					};
				if (table === schema.chatQueuedMessages)
					return {
						where: () => ({
							limit: async () => (chatQueued ? [{ id: 'queued-1' }] : []),
							orderBy: () => ({
								limit: async () => {
									const page = queuedPages++;
									if (startsDuringScan && messagesRead) return [];
									return page === 0 && queuedPhotos.length > 0
										? [{ id: 'queued-1', imageUrls: queuedPhotos }]
										: [];
								}
							})
						})
					};
				const key =
					table === schema.foods
						? 'foods'
						: table === schema.recipes
							? 'recipes'
							: table === schema.recipeSteps
								? 'recipeSteps'
								: 'aiTasks';
				return {
					where: () => ({
						orderBy: () => ({
							limit: async () => {
								if (dbError) throw dbError;
								const page = pageQueries[key]++;
								if (key === 'aiTasks') {
									// ai_tasks holds an array column, one row per task
									return page === 0 ? [{ id: 'task-1', imageUrls: referenced.aiTasks }] : [];
								}
								return referenced[key]
									.map((imageUrl, index) => ({
										id: `${key}-${String(index).padStart(6, '0')}`,
										imageUrl
									}))
									.slice(page * 5000, (page + 1) * 5000);
							}
						})
					})
				};
			}
		};
	},
	delete(table: unknown) {
		return {
			where: async () => {
				if (table === schema.uploads) forgetCalls++;
			}
		};
	}
};

vi.mock('$lib/server/db', () => ({ getDB: () => fakeDB }));

const { cleanupOrphanedImages, ORPHAN_GRACE_MS } = await import('$lib/server/image-cleanup');
const { unlinkUpload, unlinkUploads, uploadFilename } = await import('$lib/server/images');

const NAMES = [
	'aaaaaaaa-0000-4000-8000-000000000001.webp',
	'bbbbbbbb-0000-4000-8000-000000000002.webp',
	'cccccccc-0000-4000-8000-000000000003.webp',
	'dddddddd-0000-4000-8000-000000000004.webp'
];

const write = async (name: string, ageMs = 0) => {
	const path = join(UPLOAD_DIR, name);
	await writeFile(path, 'x');
	if (ageMs > 0) {
		const when = new Date(Date.now() - ageMs);
		await utimes(path, when, when);
	}
	return path;
};

const listDir = () => readdir(UPLOAD_DIR);

beforeEach(async () => {
	await rm(UPLOAD_DIR, { recursive: true, force: true });
	await mkdir(UPLOAD_DIR, { recursive: true });
	referenced = noRows();
	for (const key of Object.keys(pageQueries) as (keyof typeof pageQueries)[]) pageQueries[key] = 0;
	dbError = null;
	uploadOwned = true;
	chatAttached = false;
	chatQueued = false;
	queuedPhotos = [];
	queuedPages = 0;
	startsDuringScan = false;
	messagesRead = false;
	forgetCalls = 0;
});

afterAll(async () => {
	await rm(UPLOAD_DIR, { recursive: true, force: true });
});

describe('uploadFilename', () => {
	test('resolves our own upload URLs', () => {
		expect(uploadFilename(`/uploads/${NAMES[0]}`)).toBe(NAMES[0]);
	});

	test('rejects anything that is not an upload path', () => {
		expect(
			uploadFilename('https://images.openfoodfacts.org/images/products/1/front.jpg')
		).toBeNull();
		expect(uploadFilename('/uploads/../../etc/passwd')).toBeNull();
		expect(uploadFilename('/uploads/notes.txt')).toBeNull();
		expect(uploadFilename(null)).toBeNull();
		expect(uploadFilename(undefined)).toBeNull();
	});
});

describe('unlinkUpload', () => {
	test('forged image references cannot delete another owner upload', async () => {
		await write(NAMES[0]);
		uploadOwned = false;
		await unlinkUpload(`/uploads/${NAMES[0]}`, 'attacker');
		expect(await listDir()).toEqual([NAMES[0]]);
	});
	test('removes the referenced upload file', async () => {
		await write(NAMES[0]);
		await unlinkUpload(`/uploads/${NAMES[0]}`, 'owner');
		expect(await listDir()).toEqual([]);
		expect(forgetCalls).toBe(1);
	});

	test('keeps a photo an assistant chat message still shows', async () => {
		await write(NAMES[0]);
		chatAttached = true;
		await unlinkUpload(`/uploads/${NAMES[0]}`, 'owner');
		expect(await listDir()).toEqual([NAMES[0]]);
		expect(forgetCalls).toBe(0);
	});

	test('keeps a photo of a chat message that still waits for the assistant', async () => {
		await write(NAMES[0]);
		chatQueued = true;
		await unlinkUpload(`/uploads/${NAMES[0]}`, 'owner');
		expect(await listDir()).toEqual([NAMES[0]]);
		expect(forgetCalls).toBe(0);
	});

	test('never unlinks a file named after an Open Food Facts URL', async () => {
		await write(NAMES[0]);
		await writeFile(join(UPLOAD_DIR, 'front.jpg'), 'x');

		await unlinkUpload('https://images.openfoodfacts.org/images/products/1/front.jpg', 'owner');
		await unlinkUploads(
			[
				'https://images.openfoodfacts.org/images/products/1/front.jpg',
				`https://static.openfoodfacts.org/${NAMES[0]}`
			],
			'owner'
		);

		expect((await listDir()).sort()).toEqual(['front.jpg', NAMES[0]].sort());
	});

	test('tolerates a file that is already gone', async () => {
		await expect(unlinkUpload(`/uploads/${NAMES[0]}`, 'owner')).resolves.toBeUndefined();
	});
});

describe('cleanupOrphanedImages', () => {
	test('removes an aged-out unreferenced file', async () => {
		await write(NAMES[0], ORPHAN_GRACE_MS + 60_000);
		referenced.foods = [`/uploads/${NAMES[1]}`];
		await write(NAMES[1]);

		expect(await cleanupOrphanedImages()).toBe(1);
		expect(await listDir()).toEqual([NAMES[1]]);
		// The ownership row authorizes /uploads/<file>, so it must not outlive it.
		expect(forgetCalls).toBe(1);
	});

	test('keeps the photos of a chat message that still waits for the assistant', async () => {
		await write(NAMES[0], ORPHAN_GRACE_MS + 60_000);
		await write(NAMES[1], ORPHAN_GRACE_MS + 60_000);
		queuedPhotos = [`/uploads/${NAMES[0]}`];

		expect(await cleanupOrphanedImages()).toBe(1);
		expect(await listDir()).toEqual([NAMES[0]]);
	});

	test('keeps the photos of a waiting message that starts while the scan runs', async () => {
		await write(NAMES[0], ORPHAN_GRACE_MS + 60_000);
		referenced.foods = [`/uploads/${NAMES[1]}`];
		queuedPhotos = [`/uploads/${NAMES[0]}`];
		startsDuringScan = true;

		expect(await cleanupOrphanedImages()).toBe(0);
		expect(await listDir()).toEqual([NAMES[0]]);
	});

	test('leaves the ownership rows alone when nothing is swept', async () => {
		await write(NAMES[0], 5 * 60 * 1000);
		referenced.foods = [`/uploads/${NAMES[0]}`];

		expect(await cleanupOrphanedImages()).toBe(0);
		expect(forgetCalls).toBe(0);
	});

	test('an upload from 5 minutes ago survives the sweep', async () => {
		await write(NAMES[0], 5 * 60 * 1000);
		referenced.foods = [`/uploads/${NAMES[1]}`];
		await write(NAMES[1]);

		expect(await cleanupOrphanedImages()).toBe(0);
		expect((await listDir()).sort()).toEqual([NAMES[0], NAMES[1]].sort());
	});

	test('keeps files referenced by any of foods, recipes, recipe steps or ai tasks', async () => {
		for (const name of NAMES) await write(name, ORPHAN_GRACE_MS + 60_000);
		referenced = {
			foods: [`/uploads/${NAMES[0]}`],
			recipes: [`/uploads/${NAMES[1]}`],
			recipeSteps: [`/uploads/${NAMES[3]}`],
			aiTasks: [`/uploads/${NAMES[2]}`]
		};

		expect(await cleanupOrphanedImages()).toBe(0);
		expect((await listDir()).sort()).toEqual([...NAMES].sort());
	});

	test('reads references page by page, so every page of foods counts', async () => {
		await write(NAMES[0], ORPHAN_GRACE_MS + 60_000);
		await write(NAMES[1], ORPHAN_GRACE_MS + 60_000);
		referenced.foods = [
			...Array.from({ length: 5000 }, () => 'https://images.openfoodfacts.org/x.jpg'),
			`/uploads/${NAMES[0]}`
		];

		expect(await cleanupOrphanedImages()).toBe(1);
		expect(await listDir()).toEqual([NAMES[0]]);
		expect(pageQueries.foods).toBe(2);
	});

	test('never touches files outside the upload filename pattern', async () => {
		await writeFile(join(UPLOAD_DIR, 'important.db'), 'x');
		await writeFile(join(UPLOAD_DIR, 'front.jpg'), 'x');
		const old = new Date(Date.now() - ORPHAN_GRACE_MS * 2);
		await utimes(join(UPLOAD_DIR, 'important.db'), old, old);
		await utimes(join(UPLOAD_DIR, 'front.jpg'), old, old);
		referenced.foods = [`/uploads/${NAMES[0]}`];
		await write(NAMES[0]);

		expect(await cleanupOrphanedImages()).toBe(0);
		expect((await listDir()).sort()).toEqual(['front.jpg', 'important.db', NAMES[0]].sort());
	});

	test('aborts when nothing is referenced but the directory holds uploads', async () => {
		await write(NAMES[0], ORPHAN_GRACE_MS * 2);
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

		expect(await cleanupOrphanedImages()).toBe(0);
		expect(await listDir()).toEqual([NAMES[0]]);
		expect(warn).toHaveBeenCalled();
		warn.mockRestore();
	});

	test('propagates a DB failure instead of deleting everything', async () => {
		await write(NAMES[0], ORPHAN_GRACE_MS * 2);
		dbError = new Error('connection refused');

		await expect(cleanupOrphanedImages()).rejects.toThrow('connection refused');
		expect(await listDir()).toEqual([NAMES[0]]);
	});

	test('is a no-op when the upload directory does not exist', async () => {
		await rm(UPLOAD_DIR, { recursive: true, force: true });
		expect(await cleanupOrphanedImages()).toBe(0);
	});
});
