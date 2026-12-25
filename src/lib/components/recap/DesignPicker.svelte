<script lang="ts">
	import * as m from '$lib/paraglide/messages';
	import { DESIGNS, renderCard, type DesignKey } from '$lib/recap/designs';
	import type { ShareItem } from '$lib/recap/share';
	import type { Recap } from '$lib/recap/types';
	import { cn } from '$lib/utils';

	type Props = {
		recap: Recap;
		items: ShareItem[];
		open: boolean;
		design: DesignKey;
		onselect: (design: DesignKey) => void;
		class?: string;
	};
	let { recap, items, open, design, onselect, class: className }: Props = $props();

	const THUMB_SCALE = 0.15;
	const canvases = $state<HTMLCanvasElement[]>([]);

	$effect(() => {
		DESIGNS.forEach(({ key }, i) => {
			if (canvases[i])
				void renderCard(canvases[i], recap, items, {
					design: key,
					open,
					background: true,
					scale: THUMB_SCALE
				});
		});
	});
</script>

<div
	class={cn('flex justify-center gap-2', className)}
	role="group"
	aria-label={m.recap_design_title()}
>
	{#each DESIGNS as { key, name }, i (key)}
		<button
			type="button"
			class="max-w-12 min-w-0 flex-1 rounded-[6px] outline-2 outline-offset-2 outline-transparent aria-pressed:outline-current"
			aria-pressed={key === design}
			aria-label={name()}
			title={name()}
			onclick={() => onselect(key)}
		>
			<canvas
				bind:this={canvases[i]}
				aria-hidden="true"
				class="block aspect-[9/14] w-full rounded-[5px] border border-current/25 object-cover font-sans"
				style="--recap-mono:var(--font-mono)"
			></canvas>
		</button>
	{/each}
</div>
