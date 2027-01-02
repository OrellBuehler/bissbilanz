import * as Sentry from '@sentry/sveltekit';
import { readPreview } from '$lib/chat/photos';
import { prepareImage } from '$lib/ocr/image';

/** A photo as the outbox keeps it: plain bytes, because Safari loses files stored as such. */
export type StoredPhoto = { name: string; type: string; data: ArrayBuffer };

/** Names of uploaded photos. An upload nothing refers to is deleted after a day. */
export type UploadedPhotos = { urls: string[]; at: number };

const UPLOAD_REUSE_MS = 60 * 60_000;

export const freshUpload = (uploaded: UploadedPhotos | null, now = Date.now()): string[] | null =>
	uploaded && now - uploaded.at < UPLOAD_REUSE_MS ? uploaded.urls : null;

const shrunk = new WeakSet<File>();

/**
 * Phone captures run to several MB and the server keeps 1024px, so photos wait and are
 * sent downscaled. A format the browser cannot decode stays as it is.
 */
export async function shrinkPhoto(file: File): Promise<File> {
	if (shrunk.has(file)) return file;
	const small = await smallerCopy(file);
	shrunk.add(small);
	return small;
}

async function smallerCopy(file: File): Promise<File> {
	try {
		const blob = await prepareImage(file);
		if (blob.size >= file.size) return file;
		const name = file.name.replace(/\.[^.]+$/, '') || 'photo';
		return new File([blob], `${name}.jpg`, { type: blob.type });
	} catch (err) {
		Sentry.addBreadcrumb({
			category: 'photos',
			level: 'warning',
			message: 'photo downscale failed, keeping the original',
			data: { reason: err instanceof Error ? err.message : String(err), type: file.type }
		});
		return file;
	}
}

export async function storePhotos(files: File[]): Promise<StoredPhoto[]> {
	const stored: StoredPhoto[] = [];
	// One at a time: decoding ten camera captures at once is a memory spike on a phone.
	for (const file of files) {
		const small = await shrinkPhoto(file);
		stored.push({ name: small.name, type: small.type, data: await small.arrayBuffer() });
	}
	return stored;
}

const fileOf = (photo: StoredPhoto): File => {
	const file = new File([photo.data], photo.name, { type: photo.type });
	shrunk.add(file);
	return file;
};

export const filesOf = (photos: readonly StoredPhoto[]): File[] => photos.map(fileOf);

const previews = new WeakMap<ArrayBuffer, Promise<string>>();

/** Data URLs to show waiting photos with: the page's CSP has no blob: for images. */
export const previewsOf = (photos: readonly StoredPhoto[]): Promise<string[]> =>
	Promise.all(
		photos.map((photo) => {
			const known = previews.get(photo.data);
			if (known) return known;
			const preview = readPreview(fileOf(photo));
			previews.set(photo.data, preview);
			return preview;
		})
	);
