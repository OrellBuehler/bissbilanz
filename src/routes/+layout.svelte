<script lang="ts">
	import '../app.css';
	import { Toaster } from '$lib/components/ui/sonner/index.js';
	import { beforeNavigate, onNavigate } from '$app/navigation';
	import { updated } from '$app/state';
	import { IsMobile } from '$lib/hooks/is-mobile.svelte.js';
	import { installLocalizedLinks } from '$lib/i18n';
	import { onMount } from 'svelte';

	let { children } = $props();

	const isMobile = new IsMobile();

	// Internal links are plain paths; they get the active language's prefix here.
	onMount(() => installLocalizedLinks());

	// Once a newer build is live (vite.config.ts sets the version poll interval), leave
	// the stale bundle with a full-page navigation instead of importing chunks
	// the deploy has already deleted.
	beforeNavigate(({ willUnload, to }) => {
		if (updated.current && !willUnload && to?.url) {
			location.href = to.url.href;
		}
	});

	onNavigate((navigation) => {
		if (!document.startViewTransition) return;

		// Skip view transitions on mobile — the sidebar sheet close animation
		// conflicts with the view transition snapshot, causing a visible flash.
		if (isMobile.current) return;

		return new Promise((resolve) => {
			document.startViewTransition(async () => {
				resolve();
				await navigation.complete;
			});
		});
	});
</script>

<svelte:head>
	<link rel="manifest" href="/manifest.webmanifest" />
</svelte:head>

{@render children()}
<Toaster />
