import * as Sentry from '@sentry/sveltekit';
import { isWaitingPhoto, waitingPhotoPreview } from './waiting-photos';

/** What an `<img>` shows for an image URL, also for a photo that still waits on the device. */
export function photoSrc(url: () => string | null | undefined): {
	readonly current: string | null;
} {
	let preview = $state.raw<{ name: string; src: string | null } | null>(null);

	$effect(() => {
		const name = url();
		if (!isWaitingPhoto(name)) return;
		let gone = false;
		waitingPhotoPreview(name)
			.then((src) => {
				if (!gone) preview = { name, src };
			})
			.catch((err: unknown) => Sentry.captureException(err, { level: 'warning' }));
		return () => {
			gone = true;
		};
	});

	return {
		get current() {
			const wanted = url() ?? null;
			if (!isWaitingPhoto(wanted)) return wanted;
			return preview?.name === wanted ? preview.src : null;
		}
	};
}
