import { toast } from 'svelte-sonner';
import * as Sentry from '@sentry/sveltekit';
import {
	isWaitingPhoto,
	keepPhoto,
	sendPhoto,
	type PhotoPurpose
} from '$lib/photos/waiting-photos';
import { foodService } from '$lib/services/food-service.svelte';
import { recipeService } from '$lib/services/recipe-service.svelte';
import { isOutageStatus } from '$lib/stores/offline-queue';
import { getSyncState } from '$lib/stores/sync-state.svelte';
import * as m from '$lib/paraglide/messages';

type UploadTarget = { type: 'food'; id: string } | { type: 'recipe'; id: string };

/** The server's answer, or null while there is none to get. */
async function trySending(file: File, purpose?: PhotoPurpose): Promise<Response | null> {
	if (navigator.onLine === false || getSyncState().serverDown) return null;
	try {
		const response = await sendPhoto(file, purpose);
		return isOutageStatus(response.status) || response.status === 401 ? null : response;
	} catch (err) {
		if (err instanceof TypeError) return null;
		throw err;
	}
}

async function keep(file: File, purpose?: PhotoPurpose): Promise<string | null> {
	try {
		return await keepPhoto(file, purpose);
	} catch (err) {
		Sentry.captureException(err, { level: 'warning', extra: { fileSize: file.size } });
		toast.error(m.offline_no_room());
		return null;
	}
}

/**
 * Store the bytes and return the image's URL without attaching it to anything. A create
 * flow has no row to PATCH yet, so it carries the URL in the create body instead; an
 * abandoned upload is collected by the orphan sweep. Without a server the photo waits on
 * the device, and the returned name stands for its URL until the sync queue uploads it.
 */
export async function uploadImageFile(
	file: File,
	context = 'create',
	purpose?: PhotoPurpose
): Promise<string | null> {
	try {
		const response = await trySending(file, purpose);
		if (!response) return await keep(file, purpose);
		if (!response.ok) {
			const body = await response.text().catch(() => '');
			Sentry.logger.error('Image upload failed', {
				status: response.status,
				body: body.slice(0, 500),
				fileSize: file.size,
				fileType: file.type,
				context
			});
			toast.error(m.image_upload_failed());
			return null;
		}
		const { imageUrl } = (await response.json()) as { imageUrl: string };
		return imageUrl;
	} catch (err) {
		Sentry.captureException(err, { extra: { fileSize: file.size, fileType: file.type } });
		toast.error(m.image_upload_failed());
		return null;
	}
}

/** Goes through the offline-capable update, like every other edit. */
async function setImage(target: UploadTarget, imageUrl: string | null): Promise<boolean> {
	const result =
		target.type === 'food'
			? await foodService.update(target.id, { imageUrl }, { quiet: true })
			: await recipeService.update(target.id, { imageUrl });
	return result.status === 'applied' || result.status === 'queued';
}

export async function uploadImage(file: File, target: UploadTarget): Promise<string | null> {
	const imageUrl = await uploadImageFile(file, `${target.type}-edit`);
	if (!imageUrl) return null;
	if (!(await setImage(target, imageUrl))) {
		toast.error(m.image_upload_failed());
		return null;
	}
	toast.success(isWaitingPhoto(imageUrl) ? m.offline_photo_kept() : m.image_uploaded());
	return imageUrl;
}

/**
 * Detach the image from an existing food or recipe. The bytes stay on disk
 * until the orphan sweep collects them, so this is a plain `imageUrl: null`
 * PATCH — the same shape `uploadImage` uses to attach one.
 */
export async function removeImage(target: UploadTarget): Promise<boolean> {
	const removed = await setImage(target, null);
	if (removed) toast.success(m.image_removed());
	else toast.error(m.image_remove_failed());
	return removed;
}
