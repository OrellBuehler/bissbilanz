<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import RatingMark from '$lib/components/ledger/RatingMark.svelte';
	import NumText from '$lib/components/ledger/NumText.svelte';
	import { mealCaption, mealKcal, mealShortLabel } from '$lib/utils/meal-plan-view';
	import { formatKcal } from '$lib/utils/number';
	import { cn } from '$lib/utils';
	import type { DexiePlannedMeal } from '$lib/db/types';
	import * as m from '$lib/paraglide/messages';

	type Props = {
		meal: DexiePlannedMeal;
		/** The meals around it, for its leftovers. */
		meals: DexiePlannedMeal[];
		/** `row` is a day's line on a phone, `cell` a block of the desktop grid. */
		layout?: 'row' | 'cell';
		/** The meal type, shown once per group of rows. */
		showMeal?: boolean;
		onOpen: (meal: DexiePlannedMeal) => void;
	};

	let { meal, meals, layout = 'row', showMeal = true, onOpen }: Props = $props();

	const kcal = $derived(mealKcal(meal));
	const parts = $derived(mealCaption(meal, meals));
	const caption = $derived(
		[...(layout === 'cell' && kcal !== null ? [formatKcal(kcal)] : []), ...parts].join(
			layout === 'cell' ? ' · ' : ', '
		)
	);
	const tone = $derived(meal.logged ? 'text-ink-secondary' : 'text-ink');
</script>

{#snippet name()}
	<span class={cn('min-w-0', layout === 'cell' ? 'type-body-dense' : 'type-body', tone)}>
		<span class="break-words hyphens-auto">{meal.name}</span>
		{#if meal.rating}<span class="ml-1 inline-flex align-baseline"
				><RatingMark rating={meal.rating} /></span
			>{/if}
	</span>
{/snippet}

{#snippet note()}
	{#if caption || meal.logged}
		<span class="type-label text-ink-secondary">
			<NumText text={caption} />
			{#if meal.logged}
				<span class="inline-flex items-center gap-1"
					>{caption ? (layout === 'cell' ? '· ' : ', ') : ''}<Check
						class="size-3.5"
						strokeWidth={2.4}
					/>{m.mealplan_logged()}</span
				>
			{/if}
		</span>
	{/if}
{/snippet}

{#if layout === 'cell'}
	<button
		type="button"
		class="-mx-1.5 flex min-w-0 flex-col gap-0.5 rounded-md px-1.5 py-1 text-left hover:bg-raised"
		onclick={() => onOpen(meal)}
	>
		{@render name()}
		{@render note()}
	</button>
{:else}
	<button
		type="button"
		class="-mx-2 flex min-h-11 w-[calc(100%+1rem)] items-center gap-3 rounded-md px-2 py-2 text-left hover:bg-raised"
		onclick={() => onOpen(meal)}
	>
		<span class="type-label w-[4.5rem] break-words shrink-0 self-start pt-0.5 text-ink-secondary">
			{showMeal ? mealShortLabel(meal.mealType) : ''}
			{#if !showMeal}<span class="sr-only">{mealShortLabel(meal.mealType)}</span>{/if}
		</span>
		<span class="flex min-w-0 flex-1 flex-col gap-[3px]">
			{@render name()}
			{@render note()}
		</span>
		{#if kcal !== null}
			<span class="type-row-value shrink-0 text-ink-secondary">{formatKcal(kcal)}</span>
		{/if}
	</button>
{/if}
