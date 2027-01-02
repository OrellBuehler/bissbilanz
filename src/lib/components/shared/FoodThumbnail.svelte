<script lang="ts" module>
	export type FoodThumbnailSize = 'xs' | 'sm' | 'md' | 'lg' | 'fill';
</script>

<script lang="ts">
	import { photoSrc } from '$lib/photos/photo-src.svelte';
	import { cn } from '$lib/utils.js';
	import { thumbnailInitial } from '$lib/utils/thumbnail';

	type Props = {
		name: string;
		imageUrl?: string | null;
		/** `fill` stretches to the parent, which owns the aspect ratio and rounding. */
		size?: FoodThumbnailSize;
		class?: string;
	};

	let { name, imageUrl, size = 'md', class: className }: Props = $props();

	const SIZES: Record<FoodThumbnailSize, { box: string; text: string }> = {
		xs: { box: 'size-8 rounded-md', text: 'text-xs' },
		sm: { box: 'size-10 rounded-md', text: 'text-sm' },
		md: { box: 'size-12 rounded-lg', text: 'text-base' },
		lg: { box: 'size-16 rounded-[10px]', text: 'text-xl' },
		fill: { box: 'h-full w-full', text: 'text-4xl sm:text-5xl' }
	};

	const variant = $derived(SIZES[size]);
	const initial = $derived(thumbnailInitial(name));

	// Catalog and Open Food Facts URLs point at third-party hosts that can 404 or
	// be blocked by the CSP; fall back to the placeholder instead of a broken tile.
	// Reset on every `imageUrl` change, so a transient failure — an image that
	// could not load while offline — does not stick for the rest of the session.
	let failed = $state(false);
	$effect(() => {
		imageUrl;
		failed = false;
	});
	const photo = photoSrc(() => imageUrl);
	const src = $derived(failed ? null : photo.current);
</script>

{#if src}
	<img
		{src}
		alt=""
		loading="lazy"
		onerror={() => (failed = true)}
		class={cn('shrink-0 overflow-hidden object-cover', variant.box, className)}
	/>
{:else}
	<!-- Ledger placeholder: the raised surface and the initial in the secondary ink, no tint. -->
	<div
		aria-hidden="true"
		class={cn(
			'flex shrink-0 items-center justify-center overflow-hidden bg-raised',
			variant.box,
			className
		)}
	>
		<span class={cn('leading-none font-semibold text-ink-secondary', variant.text)}>{initial}</span>
	</div>
{/if}
