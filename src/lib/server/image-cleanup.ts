import * as Sentry from '@sentry/sveltekit';
import { readdir, stat, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { and, asc, gt, isNotNull } from 'drizzle-orm';
import { getDB } from '$lib/server/db';
import {
	foods,
	recipes,
	recipeSteps,
	aiTasks,
	chatMessages,
	chatQueuedMessages
} from '$lib/server/schema';
import {
	UPLOAD_DIR,
	UPLOAD_FILENAME_PATTERN,
	forgetUploads,
	uploadFilename
} from '$lib/server/images';

/**
 * How long an unreferenced upload is kept before the sweep may remove it.
 *
 * `POST /api/images/upload` returns a URL before it is attached to a food or meal, so a file is
 * legitimately unreferenced for as long as the user is still filling in the
 * create form that will attach it. 24h is comfortably longer than any create
 * flow, including one interrupted by a backgrounded app.
 */
export const ORPHAN_GRACE_MS = 24 * 60 * 60 * 1000;

/**
 * Delete upload files that no row references and that are older than the grace
 * period.
 *
 * This is the one cleanup here that can destroy user data if it misfires, so it
 * fails closed: any error reading the directory or querying the DB aborts the
 * whole sweep, and a non-empty directory with an empty referenced set is
 * treated as a misconfigured UPLOAD_DIR rather than an empty database.
 */
const PAGE_SIZE = 5000;

const forEachPage = async <T extends { id: string }>(
	fetchPage: (after: string | null) => Promise<T[]>,
	visit: (row: T) => void
): Promise<void> => {
	let after: string | null = null;
	while (true) {
		const rows = await fetchPage(after);
		for (const row of rows) visit(row);
		if (rows.length < PAGE_SIZE) return;
		after = rows[rows.length - 1].id;
	}
};

export const cleanupOrphanedImages = async (now = Date.now()): Promise<number> => {
	let entries: string[];
	try {
		entries = await readdir(UPLOAD_DIR);
	} catch (err) {
		// No directory yet (nothing uploaded on this instance) — nothing to do.
		if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
			console.error('[image-cleanup] Could not read UPLOAD_DIR', err);
			Sentry.captureException(err, { tags: { job: 'image-cleanup' } });
		}
		return 0;
	}

	// Only ever consider files we could have written ourselves.
	const candidates = entries.filter((name) => UPLOAD_FILENAME_PATTERN.test(name));
	if (candidates.length === 0) return 0;

	const db = getDB();
	const onDisk = new Set(candidates);
	const referenced = new Set<string>();
	let anyReferenced = false;
	const note = (urls: (string | null)[]) => {
		for (const url of urls) {
			const name = uploadFilename(url);
			if (name === null) continue;
			anyReferenced = true;
			if (onDisk.has(name)) referenced.add(name);
		}
	};
	// Deliberately unguarded: a DB failure must propagate, never be read as
	// "nothing is referenced". Read page by page (keyset on the primary key) so
	// an account with 100k foods never materialises every row at once.
	// Before the messages, not beside them: a queued message can become a chat message between the
	// two reads, and read the other way round its photos would be in neither.
	await forEachPage(
		(after) =>
			db
				.select({ id: chatQueuedMessages.id, imageUrls: chatQueuedMessages.imageUrls })
				.from(chatQueuedMessages)
				.where(
					and(
						isNotNull(chatQueuedMessages.imageUrls),
						after ? gt(chatQueuedMessages.id, after) : undefined
					)
				)
				.orderBy(asc(chatQueuedMessages.id))
				.limit(PAGE_SIZE),
		(row) => note(row.imageUrls ?? [])
	);
	await Promise.all([
		forEachPage(
			(after) =>
				db
					.select({ id: foods.id, imageUrl: foods.imageUrl })
					.from(foods)
					.where(and(isNotNull(foods.imageUrl), after ? gt(foods.id, after) : undefined))
					.orderBy(asc(foods.id))
					.limit(PAGE_SIZE),
			(row) => note([row.imageUrl])
		),
		forEachPage(
			(after) =>
				db
					.select({ id: recipes.id, imageUrl: recipes.imageUrl })
					.from(recipes)
					.where(and(isNotNull(recipes.imageUrl), after ? gt(recipes.id, after) : undefined))
					.orderBy(asc(recipes.id))
					.limit(PAGE_SIZE),
			(row) => note([row.imageUrl])
		),
		forEachPage(
			(after) =>
				db
					.select({ id: recipeSteps.id, imageUrl: recipeSteps.imageUrl })
					.from(recipeSteps)
					.where(
						and(isNotNull(recipeSteps.imageUrl), after ? gt(recipeSteps.id, after) : undefined)
					)
					.orderBy(asc(recipeSteps.id))
					.limit(PAGE_SIZE),
			(row) => note([row.imageUrl])
		),
		forEachPage(
			(after) =>
				db
					.select({ id: aiTasks.id, imageUrls: aiTasks.photoUrls })
					.from(aiTasks)
					.where(and(isNotNull(aiTasks.photoUrls), after ? gt(aiTasks.id, after) : undefined))
					.orderBy(asc(aiTasks.id))
					.limit(PAGE_SIZE),
			(row) => note(row.imageUrls ?? [])
		),
		forEachPage(
			(after) =>
				db
					.select({ id: chatMessages.id, imageUrls: chatMessages.imageUrls })
					.from(chatMessages)
					.where(
						and(isNotNull(chatMessages.imageUrls), after ? gt(chatMessages.id, after) : undefined)
					)
					.orderBy(asc(chatMessages.id))
					.limit(PAGE_SIZE),
			(row) => note(row.imageUrls ?? [])
		)
	]);
	// An empty referenced set alongside upload files is the shape of a wrong
	// UPLOAD_DIR or an empty mount, not of a genuinely image-free database.
	if (!anyReferenced) {
		console.warn(
			`[image-cleanup] Aborting: ${candidates.length} upload file(s) but no referenced images`
		);
		Sentry.captureMessage('image-cleanup aborted: upload files but no referenced images', {
			level: 'warning',
			tags: { job: 'image-cleanup' }
		});
		return 0;
	}

	const cutoff = now - ORPHAN_GRACE_MS;
	const removed: string[] = [];
	for (const filename of candidates) {
		if (referenced.has(filename)) continue;
		const path = join(UPLOAD_DIR, filename);
		try {
			const info = await stat(path);
			if (info.mtimeMs > cutoff) continue;
			await unlink(path);
			removed.push(filename);
		} catch (err) {
			// Raced with another delete, or unreadable — skip it.
			console.error(`[image-cleanup] Could not remove ${filename}`, err);
			if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
				Sentry.captureException(err, { level: 'warning', tags: { job: 'image-cleanup' } });
			}
		}
	}

	// The ownership rows are what authorize `/uploads/<file>`, so they go with
	// the bytes rather than accumulating for every abandoned create form.
	await forgetUploads(removed);

	if (removed.length > 0) {
		console.log(`[image-cleanup] Removed ${removed.length} orphaned image file(s)`);
	}
	return removed.length;
};
