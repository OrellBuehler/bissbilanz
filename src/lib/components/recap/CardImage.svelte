<script lang="ts">
	import { CARD_IMAGE, cardRows, renderCard, rowText } from '$lib/recap/card';
	import type { ShareItem } from '$lib/recap/share';
	import type { Recap } from '$lib/recap/types';
	import { cn } from '$lib/utils';

	type Props = {
		recap: Recap;
		items: ShareItem[];
		open: boolean;
		background: boolean;
		cropped?: boolean;
		canvas?: HTMLCanvasElement;
		class?: string;
		style?: string;
	};
	let {
		recap,
		items,
		open,
		background,
		cropped = false,
		canvas = $bindable(),
		class: className,
		style = ''
	}: Props = $props();

	let edges = $state({ top: 0, bottom: CARD_IMAGE.height });
	const rows = $derived(items.flatMap((item) => cardRows(recap, item)));

	$effect(() => {
		if (!canvas) return;
		void renderCard(canvas, recap, items, { open, background }).then((drawn) => {
			if (drawn) edges = drawn;
		});
	});

	const crop = $derived(
		cropped
			? { x: 90, y: edges.top, width: CARD_IMAGE.width - 180, height: edges.bottom - edges.top }
			: { x: 0, y: 0, ...CARD_IMAGE }
	);
</script>

<div
	class={cn('relative overflow-hidden', className)}
	style="aspect-ratio:{crop.width}/{crop.height};{cropped ? 'height:100%;' : ''}{style}"
>
	<canvas
		bind:this={canvas}
		aria-hidden="true"
		class="absolute max-w-none font-sans"
		style="--recap-mono:var(--font-mono);width:{(CARD_IMAGE.width / crop.width) *
			100}%;left:{(-crop.x / crop.width) * 100}%;top:{(-crop.y / crop.height) * 100}%"
	></canvas>
	<dl class="sr-only">
		{#each rows as row (row.label)}
			<dt>{row.label}</dt>
			<dd>{rowText(row)}</dd>
		{/each}
	</dl>
</div>
