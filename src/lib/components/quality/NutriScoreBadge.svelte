<script lang="ts">
	import { cn } from '$lib/utils';
	import * as m from '$lib/paraglide/messages';

	type Props = {
		score: 'a' | 'b' | 'c' | 'd' | 'e';
		/** Only the food's own grade, for tight rows. */
		compact?: boolean;
	};

	let { score, compact = false }: Props = $props();

	const grades = ['a', 'b', 'c', 'd', 'e'] as const;
	const label = $derived(`${m.quality_nutriscore()} ${score.toUpperCase()}`);

	// A typographic mark: the five grades in mono, the food's own one set solid
	// in ink. No traffic-light colours (Ledger keeps colour for bars and status).
	const letterClass = (active: boolean) =>
		cn(
			'flex size-[22px] items-center justify-center rounded-[4px] font-mono text-xs uppercase',
			active ? 'bg-ink font-semibold text-on-ink' : 'text-ink-tertiary'
		);
</script>

{#if compact}
	<span role="img" aria-label={label} class={letterClass(true)}>{score}</span>
{:else}
	<span role="img" aria-label={label} class="inline-flex items-center gap-0.5">
		{#each grades as grade (grade)}
			<span aria-hidden="true" class={letterClass(grade === score)}>{grade}</span>
		{/each}
	</span>
{/if}
