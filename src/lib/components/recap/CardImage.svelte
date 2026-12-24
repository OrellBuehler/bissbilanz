<script lang="ts">
	import { cardRows, rowText } from '$lib/recap/card';
	import { CARD_IMAGE, renderCard, type DesignKey } from '$lib/recap/designs';
	import type { ShareItem } from '$lib/recap/share';
	import type { Recap } from '$lib/recap/types';
	import { cn } from '$lib/utils';

	type Props = {
		recap: Recap;
		items: ShareItem[];
		design: DesignKey;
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
		design,
		open,
		background,
		cropped = false,
		canvas = $bindable(),
		class: className,
		style = ''
	}: Props = $props();

	const whole = { x: 0, y: 0, ...CARD_IMAGE };
	let edges = $state.raw(whole);
	const rows = $derived(items.flatMap((item) => cardRows(recap, item)));

	$effect(() => {
		if (!canvas) return;
		void renderCard(canvas, recap, items, { design, open, background }).then((drawn) => {
			if (drawn) edges = drawn;
		});
	});

	const crop = $derived(cropped ? edges : whole);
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
