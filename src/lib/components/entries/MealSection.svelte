<script lang="ts">
	import Plus from '@lucide/svelte/icons/plus';
	import { entryAmountSuffix } from '$lib/utils/entries-ui';
	import { mealLabel } from '$lib/utils/meal-label';
	import SectionHeader from '$lib/components/ledger/SectionHeader.svelte';
	import SectionAction from '$lib/components/ledger/SectionAction.svelte';
	import SwipeableEntry from '$lib/components/entries/SwipeableEntry.svelte';
	import { formatKcal } from '$lib/utils/number';
	import { cn } from '$lib/utils';
	import AddButton from '$lib/components/ledger/AddButton.svelte';
	import RatingMark from '$lib/components/ledger/RatingMark.svelte';
	import { plannedCalories } from '$lib/meal-plan/plan';
	import { mealKcal } from '$lib/utils/meal-plan-view';
	import type { DexiePlannedMeal } from '$lib/db/types';
	import * as m from '$lib/paraglide/messages';

	type Entry = {
		id: string;
		foodName?: string | null;
		calories: number | null;
		servings: number;
		mealType: string;
		eatenAt?: string | null;
		createdAt?: string | null;
		recipeId?: string | null;
		servingSize?: number | null;
		servingUnit?: string | null;
		quickCalories?: number | null;
		quickProtein?: number | null;
		quickCarbs?: number | null;
		quickFat?: number | null;
		quickFiber?: number | null;
		quickName?: string | null;
		imageUrl?: string | null;
	};

	type EditableEntry = Omit<Entry, 'foodName' | 'calories' | 'createdAt'> & {
		foodName?: string;
		calories?: number | null;
	};

	type Props = {
		title: string;
		entries?: Entry[];
		readonly?: boolean;
		/** Kept for call-site compatibility; every meal renders as a ledger group. */
		dashboardStyle?: boolean;
		highlightEntryId?: string | null;
		onAdd?: () => void;
		onEdit?: (entry: EditableEntry) => void;
		onDelete?: (id: string) => void;
		/** Meals planned for this one that are not in the diary yet. */
		planned?: DexiePlannedMeal[];
		onPlannedLog?: (meal: DexiePlannedMeal) => void;
		onPlannedOpen?: (meal: DexiePlannedMeal) => void;
	};

	let {
		title,
		entries = [],
		readonly = false,
		dashboardStyle: _dashboardStyle,
		highlightEntryId = null,
		onAdd,
		onEdit,
		onDelete,
		planned = [],
		onPlannedLog,
		onPlannedOpen
	}: Props = $props();

	// `title` is the stored meal type; shown in the app language.
	const label = $derived(mealLabel(title));
	const kcal = (entry: Entry) => (entry.calories ?? 0) * entry.servings;
	const total = $derived(entries.reduce((sum, entry) => sum + kcal(entry), 0));
	const totalText = $derived(entries.length > 0 ? formatKcal(total) : undefined);
	const plannedStatus = $derived(
		planned.length > 0 && plannedCalories(planned) > 0
			? m.mealplan_planned_status({ value: formatKcal(plannedCalories(planned)) })
			: undefined
	);

	const editable = (entry: Entry): EditableEntry => ({
		id: entry.id,
		servings: entry.servings,
		mealType: entry.mealType,
		foodName: entry.foodName ?? undefined,
		recipeId: entry.recipeId,
		servingSize: entry.servingSize,
		servingUnit: entry.servingUnit,
		calories: entry.calories,
		eatenAt: entry.eatenAt,
		quickCalories: entry.quickCalories,
		quickProtein: entry.quickProtein,
		quickCarbs: entry.quickCarbs,
		quickFat: entry.quickFat,
		quickFiber: entry.quickFiber,
		quickName: entry.quickName,
		imageUrl: entry.imageUrl
	});
</script>

{#snippet rowContent(entry: Entry)}
	{@const suffix = entryAmountSuffix(entry.servings, entry.servingSize, entry.servingUnit)}
	<span class="type-body-dense min-w-0 flex-1 text-ink">
		<span class="break-words">{entry.foodName ?? m.ledger_unknown_food()}</span>
		{#if suffix}
			{@const [, amount, unit] = /^([\d.,]+)(.*)$/.exec(suffix) ?? ['', '', suffix]}
			<span class="type-label ml-0.5 text-ink-secondary"
				><span class="num">{amount}</span>{unit}</span
			>
		{/if}
	</span>
	<span class="type-row-value shrink-0 text-ink-secondary">{formatKcal(kcal(entry))}</span>
{/snippet}

<!-- A meal is a Ledger group: name and total on an ink rule, one row per entry. -->
<section class="flex flex-col" aria-label={label}>
	<SectionHeader title={label} total={totalText} status={plannedStatus}>
		{#snippet trailing()}
			{#if !readonly && onAdd}
				<SectionAction label={m.ledger_add_to_meal({ meal: label })} icon={Plus} onclick={onAdd} />
			{/if}
		{/snippet}
	</SectionHeader>
	<ul class="flex flex-col">
		{#each entries as entry (entry.id)}
			{#if !readonly}
				<li>
					<SwipeableEntry
						id="entry-{entry.id}"
						highlighted={entry.id === highlightEntryId}
						onDelete={() => onDelete?.(entry.id)}
					>
						<button
							type="button"
							class={cn(
								'flex min-h-10 w-full min-w-0 items-center gap-3 border-b border-hairline py-2 text-left transition-colors hover:bg-raised',
								entry.id === highlightEntryId && 'bg-raised'
							)}
							onclick={() => onEdit?.(editable(entry))}
						>
							{@render rowContent(entry)}
						</button>
					</SwipeableEntry>
				</li>
			{:else}
				<li class="flex min-h-10 min-w-0 items-center gap-3 border-b border-hairline py-2">
					{@render rowContent(entry)}
				</li>
			{/if}
		{:else}
			{#if planned.length === 0}
				<li class="type-label flex min-h-10 items-center text-ink-secondary">
					{m.meal_no_entries()}
				</li>
			{/if}
		{/each}
		{#each planned as meal (meal.id)}
			{@const suffix = entryAmountSuffix(meal.servings, meal.servingSize, meal.servingUnit)}
			{@const value = mealKcal(meal)}
			<li class="flex min-h-10 min-w-0 items-center gap-1 border-b border-hairline">
				<button
					type="button"
					class="flex min-w-0 flex-1 items-center gap-3 self-stretch py-2 text-left transition-colors hover:bg-raised"
					onclick={() => onPlannedOpen?.(meal)}
				>
					<span class="type-body-dense min-w-0 flex-1 text-ink-secondary">
						<span class="break-words">{meal.name}</span>
						{#if meal.rating}<span class="ml-1 [&>span]:text-ink-secondary"
								><RatingMark rating={meal.rating} /></span
							>{/if}
						{#if suffix}<span class="type-label num ml-0.5">{suffix}</span>{/if}
					</span>
					{#if value !== null}
						<span class="type-row-value shrink-0 text-ink-secondary">{formatKcal(value)}</span>
					{/if}
				</button>
				{#if !readonly}
					<AddButton
						class="-mr-2.5"
						label={m.mealplan_log_item({ name: meal.name })}
						onclick={() => onPlannedLog?.(meal)}
					/>
				{/if}
			</li>
		{/each}
	</ul>
</section>
