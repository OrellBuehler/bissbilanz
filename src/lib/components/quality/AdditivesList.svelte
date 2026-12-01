<script lang="ts">
	import { cn } from '$lib/utils';
	import { getAdditiveInfo } from '$lib/utils/additives';
	import * as m from '$lib/paraglide/messages';

	type Props = {
		additives: string[];
		compact?: boolean;
	};

	let { additives, compact = false }: Props = $props();

	const sorted = $derived(
		additives
			.map((tag) => ({ tag, ...getAdditiveInfo(tag) }))
			.sort((a, b) => {
				const order = { high: 0, moderate: 1, low: 2 };
				return order[a.risk] - order[b.risk];
			})
	);

	const displayed = $derived(compact ? sorted.slice(0, 5) : sorted);
	const remaining = $derived(sorted.length - displayed.length);

	// The risk is spelled out, in the status colour only where it is a warning.
	const risk = {
		high: { label: () => m.quality_risk_high(), tone: 'text-destructive font-medium' },
		moderate: { label: () => m.quality_risk_moderate(), tone: 'text-warning font-medium' },
		low: { label: () => m.quality_risk_low(), tone: 'text-ink-secondary' }
	} as const;
</script>

{#if sorted.length > 0}
	<ul class="flex flex-col gap-1">
		{#each displayed as additive, i (`${additive.tag}:${i}`)}
			<li class="type-label flex items-baseline justify-between gap-3">
				<span class="min-w-0 break-words text-ink-secondary">{additive.name}</span>
				<span class={cn('shrink-0 text-right', risk[additive.risk].tone)}>
					{risk[additive.risk].label()}
				</span>
			</li>
		{/each}
		{#if remaining > 0}
			<li class="type-meta text-ink-secondary">+{remaining}</li>
		{/if}
	</ul>
{/if}
