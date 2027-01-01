import * as Sentry from '@sentry/sveltekit';
import { db } from '$lib/db';
import { filesOf, freshUpload, previewsOf, storePhotos } from '$lib/outbox/photos';
import { isTransientStatus } from '$lib/stores/offline-queue';
import { watchRequest } from '$lib/stores/server-health';
import { applyClientVersionHeaders, isUpdateRequired } from '$lib/utils/client-version';

/**
 * A photo picked while the server cannot be reached stays on the device under a name of its
 * own. Local rows and queued writes use that name like the URL of an uploaded image, and the
 * sync queue swaps it for the URL right before the write goes out: the server never sees it.
 */
const PREFIX = 'local-photo:';
const NAMES = /local-photo:[0-9a-f-]{36}/g;
const KEEP_MS = 24 * 60 * 60_000;

export type PhotoPurpose = 'recipe_step';

export const isWaitingPhoto = (url: string | null | undefined): url is string =>
	!!url?.startsWith(PREFIX);

const namesIn = (body: string): string[] => [...new Set(body.match(NAMES))];

export const usesWaitingPhoto = (body: object): boolean => namesIn(JSON.stringify(body)).length > 0;

export async function keepPhoto(file: File, purpose?: PhotoPurpose): Promise<string> {
	const [photo] = await storePhotos([file]);
	const id = `${PREFIX}${crypto.randomUUID()}`;
	await db.waitingPhotos.add({ id, photo, purpose, keptAt: Date.now(), uploaded: null });
	return id;
}

export async function waitingPhotoPreview(name: string): Promise<string | null> {
	const row = await db.waitingPhotos.get(name);
	return row ? (await previewsOf([row.photo]))[0] : null;
}

export function sendPhoto(file: File, purpose?: PhotoPurpose): Promise<Response> {
	const body = new FormData();
	body.append('image', file);
	// A step photo keeps its aspect ratio (up to 1280px) instead of the square thumbnail.
	if (purpose) body.append('purpose', purpose);
	return watchRequest(
		(signal) =>
			fetch('/api/images/upload', {
				method: 'POST',
				headers: applyClientVersionHeaders(new Headers()),
				body,
				signal
			}),
		{ patient: true }
	);
}

/** Where each photo of a write is on the server; null for one the server does not take. */
type Uploads = Map<string, string | null>;

async function upload(name: string): Promise<string | null | Response> {
	const row = await db.waitingPhotos.get(name);
	if (!row) return null;
	const known = row.attached ? row.uploaded?.urls : freshUpload(row.uploaded);
	if (known) return known[0];

	const response = await sendPhoto(filesOf([row.photo])[0], row.purpose);
	if (response.ok) {
		const { imageUrl } = (await response.json()) as { imageUrl: string };
		await db.waitingPhotos.update(name, { uploaded: { urls: [imageUrl], at: Date.now() } });
		return imageUrl;
	}
	if (isTransientStatus(response.status) || response.status === 401 || isUpdateRequired(response)) {
		return response;
	}
	Sentry.captureMessage('Waiting photo rejected by the server', {
		level: 'warning',
		extra: { status: response.status, type: row.photo.type, size: row.photo.data.byteLength }
	});
	return null;
}

/**
 * Uploads the photos a queued write names and returns the body to send. A photo the server
 * refuses is left out, so the rest of the change still goes through. When the upload has to
 * wait, its answer stands for the write's own.
 */
export async function withUploads(
	body: string
): Promise<{ body: string; uploads: Uploads } | { answer: Response }> {
	const uploads: Uploads = new Map();
	for (const name of namesIn(body)) {
		const url = await upload(name);
		if (url instanceof Response) return { answer: url };
		uploads.set(name, url);
	}
	if (uploads.size === 0) return { body, uploads };
	const sent: unknown = JSON.parse(body, (_key, value: unknown) =>
		typeof value === 'string' && uploads.has(value) ? (uploads.get(value) ?? undefined) : value
	);
	return { body: JSON.stringify(sent), uploads };
}

/** The write is through: local rows get the URLs of its photos. */
export async function settleUploads(
	uploads: Uploads,
	write: { affectedTable?: string; affectedId?: string }
): Promise<void> {
	const { affectedTable: table, affectedId: id } = write;
	if (uploads.size === 0 || !id) return;
	const swap = (row: { imageUrl?: string | null }) => {
		const url = row.imageUrl ? uploads.get(row.imageUrl) : undefined;
		if (url !== undefined) row.imageUrl = url;
	};
	if (table === 'foods') {
		await db.foods.where('id').equals(id).modify(swap);
		await db.foodEntries.where('foodId').equals(id).modify(swap);
	} else if (table === 'recipes') {
		await db.recipes.where('id').equals(id).modify(swap);
		await db.recipeSteps.where('recipeId').equals(id).modify(swap);
		await db.foodEntries.where('recipeId').equals(id).modify(swap);
	}
	await db.waitingPhotos
		.where('id')
		.anyOf([...uploads.keys()])
		.modify({ attached: true });
}

/** Drops photos nothing waits for any more: the form was closed, or they are on the server. */
export async function sweepWaitingPhotos(now = Date.now()): Promise<void> {
	const old = await db.waitingPhotos.filter((row) => now - row.keptAt > KEEP_MS).primaryKeys();
	if (old.length === 0) return;
	const used = new Set<string>();
	await db.syncQueue.each((item) => namesIn(item.body).forEach((name) => used.add(name)));
	await db.waitingPhotos.bulkDelete(old.filter((name) => !used.has(name)));
}
