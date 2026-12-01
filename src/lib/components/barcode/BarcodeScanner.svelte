<script lang="ts">
	import * as Sentry from '@sentry/sveltekit';
	import { onMount, onDestroy } from 'svelte';
	import { browser } from '$app/env';
	import { startCamera, stopCamera, mapCameraError } from '$lib/utils/camera';
	import * as m from '$lib/paraglide/messages';

	type Props = {
		onScan: (barcode: string) => void;
		onError?: (error: string) => void;
	};

	let { onScan, onError }: Props = $props();

	let videoEl: HTMLVideoElement | undefined = $state();
	let stream: MediaStream | null = $state(null);
	let scanner: { stop: () => void } | null = null;
	let scannerReady = $state(false);
	let error = $state('');
	let destroyed = false;

	onMount(async () => {
		if (!browser || !videoEl) return;

		try {
			stream = await startCamera(videoEl);
		} catch (err) {
			const kind = mapCameraError(err);
			if (kind !== 'permission_denied' && kind !== 'not_found') {
				Sentry.captureException(err, {
					tags: { feature: 'barcode', stage: 'camera' },
					extra: { errorKind: kind }
				});
			}
			const messages: Record<string, () => string> = {
				permission_denied: m.barcode_camera_denied,
				not_found: m.barcode_camera_not_found,
				overconstrained: m.barcode_camera_overconstrained
			};
			error = (messages[kind] ?? m.barcode_camera_error)();
			onError?.(error);
			return;
		}

		if (destroyed) {
			stopCamera(stream);
			stream = null;
			return;
		}

		try {
			const { createBarcodeScanner } = await import('$lib/utils/barcode-detect');
			scanner = await createBarcodeScanner(videoEl, onScan);
			if (destroyed) {
				scanner.stop();
				scanner = null;
				stopCamera(stream);
				stream = null;
				return;
			}
			scannerReady = true;
		} catch (err) {
			Sentry.captureException(err, {
				tags: { feature: 'barcode', stage: 'detector-init' }
			});
			stopCamera(stream);
			stream = null;
			error = m.barcode_camera_error();
			onError?.(error);
		}
	});

	onDestroy(() => {
		destroyed = true;
		scanner?.stop();
		stopCamera(stream);
	});
</script>

<!-- The camera keeps a dark area in both themes; the frame is drawn in the light ink of the dark theme. -->
<div class="flex flex-col gap-4">
	<div
		class="relative mx-auto aspect-[4/3] w-full max-w-md overflow-hidden rounded-xl bg-ink dark:bg-raised"
	>
		<video
			bind:this={videoEl}
			class="h-full w-full object-cover"
			muted
			playsinline
			autoplay
			aria-label={m.barcode_viewfinder()}
		></video>
		{#if scannerReady}
			<div class="pointer-events-none absolute inset-0 flex items-center justify-center">
				<div
					class="h-24 w-64 max-w-[80%] rounded-[10px] border-2 border-on-ink outline-[100vmax] outline-ink/45 outline-solid dark:border-ink dark:outline-ground/55"
				></div>
			</div>
		{/if}
	</div>
	{#if !scannerReady && !error}
		<p class="type-label text-center text-ink-secondary" role="status">{m.barcode_starting()}</p>
	{/if}
</div>
