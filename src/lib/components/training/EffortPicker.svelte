<script lang="ts">
	import { EFFORT_CHOICES, effortLabel } from '$lib/training/effort';
	import type { EffortScale } from '$lib/training/preferences';
	import { cn } from '$lib/utils';
	import * as m from '$lib/paraglide/messages';

	type Props = {
		value: number | null;
		scale: EffortScale;
		/** Which set is asked for, e.g. "Bench press, set 3". */
		context?: string;
		/** null takes the answer back. */
		onPick: (value: number | null) => void;
	};

	let { value, scale, context, onPick }: Props = $props();

	const question = $derived(
		scale === 'rpe' ? m.training_rpe_question() : m.training_reps_left_question()
	);
	const isPicked = (choice: number) => value !== null && Math.floor(value) === choice;
</script>

<div class="flex flex-col gap-2" role="group" aria-label={question}>
	<p class="type-label text-ink-secondary">
		{#if context}<span class="text-ink">{context}.</span>{/if}
		{question}
	</p>
	<div
		class="grid h-11 grid-cols-6 overflow-hidden rounded-[10px] border-[1.5px] border-ink bg-ground"
	>
		{#each EFFORT_CHOICES as choice (choice)}
			<button
				type="button"
				aria-pressed={isPicked(choice)}
				aria-label={scale === 'left' && choice === 5 ? m.training_reps_left_five() : undefined}
				class={cn(
					'num flex items-center justify-center text-base transition-colors focus-visible:-outline-offset-4',
					isPicked(choice) ? 'bg-ink font-semibold text-on-ink' : 'text-ink hover:bg-raised'
				)}
				onclick={() => onPick(isPicked(choice) ? null : choice)}
			>
				{isPicked(choice) && value !== null
					? effortLabel(value, scale)
					: effortLabel(choice, scale)}
			</button>
		{/each}
	</div>
</div>
