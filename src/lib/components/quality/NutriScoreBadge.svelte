<script lang="ts">
	import { cn } from '$lib/utils';
	import { NUTRI_SCORE_CLASS } from '$lib/utils/colors';
	import * as m from '$lib/paraglide/messages';

	type Props = {
		score: 'a' | 'b' | 'c' | 'd' | 'e';
		/** Only the food's own grade, for tight rows. */
		compact?: boolean;
	};

	let { score, compact = false }: Props = $props();

	const grades = ['a', 'b', 'c', 'd', 'e'] as const;
	const label = $derived(`${m.quality_nutriscore()} ${score.toUpperCase()}`);

	// The five grades in mono, the food's own one filled in its official
	// colour (the colour is the standard's meaning, as on both phone apps);
	// the letter keeps the grade readable without colour.
	const letterClass = (grade: (typeof grades)[number], active: boolean) =>
		cn(
			'flex size-[22px] items-center justify-center rounded-[4px] font-mono text-xs uppercase',
			active ? cn(NUTRI_SCORE_CLASS[grade], 'font-semibold') : 'text-ink-tertiary'
		);
</script>

{#if compact}
	<span role="img" aria-label={label} class={letterClass(score, true)}>{score}</span>
{:else}
	<span role="img" aria-label={label} class="inline-flex items-center gap-0.5">
		{#each grades as grade (grade)}
			<span aria-hidden="true" class={letterClass(grade, grade === score)}>{grade}</span>
		{/each}
	</span>
{/if}
