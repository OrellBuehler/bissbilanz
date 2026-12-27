<script lang="ts">
	import EmptyState from '$lib/components/ledger/EmptyState.svelte';
	import PickRow from '$lib/components/ledger/PickRow.svelte';
	import * as m from '$lib/paraglide/messages';
	import type { Snippet } from 'svelte';

	type FoodItem = {
		id: string;
		name: string;
		brand?: string | null;
		calories: number;
		protein: number;
		carbs: number;
		fat: number;
		rating?: number | null;
		ratingNote?: string | null;
	};

	type Props = {
		foods?: FoodItem[];
		/** The accent "+" on each row: log this food. */
		onLog?: (id: string) => void;
		/** Bulk-edit mode: a tap selects instead of opening the food. */
		selecting?: boolean;
		selectedIds?: string[];
		onToggleSelect?: (id: string) => void;
		/** The note on the rating as the second line, without the stars (the Rated groups name them). */
		notes?: boolean;
		/** Shown instead of the default "no foods yet" message. */
		empty?: Snippet;
	};

	let {
		foods = [],
		onLog,
		selecting = false,
		selectedIds = [],
		onToggleSelect,
		notes = false,
		empty
	}: Props = $props();

	const selected = $derived(new Set(selectedIds));
</script>

<!--
	Foods as picker rows, as on the phones: a row opens the food (edit, merge,
	enrich and delete live there), the "+" logs it, selection mode picks rows.
-->
{#if foods.length === 0}
	{#if empty}
		{@render empty()}
	{:else}
		<EmptyState title={m.foods_empty()} />
	{/if}
{:else}
	<ul class="flex flex-col">
		{#each foods as food (food.id)}
			{@const note = notes ? food.ratingNote?.trim() : ''}
			<li>
				<PickRow
					name={food.name}
					brand={food.brand}
					macros={food}
					rating={notes ? undefined : food.rating}
					detail={note ? quoted : undefined}
					calories={food.calories}
					href="/foods/{food.id}"
					onclick={selecting ? () => onToggleSelect?.(food.id) : undefined}
					selected={selecting ? selected.has(food.id) : undefined}
					ariaLabel={selecting ? m.foods_select_row({ name: food.name }) : undefined}
					onAdd={onLog ? () => onLog(food.id) : undefined}
					addLabel={m.ledger_foods_log_food({ name: food.name })}
				/>
				{#snippet quoted()}{m.ledger_rating_note_quote({ note: note ?? '' })}{/snippet}
			</li>
		{/each}
	</ul>
{/if}
