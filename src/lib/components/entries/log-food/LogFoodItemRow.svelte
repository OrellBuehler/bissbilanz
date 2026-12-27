<script lang="ts">
	import { Button } from '$lib/components/ui/button/index.js';
	import ExpandedRow from '$lib/components/ledger/ExpandedRow.svelte';
	import MacroLine from '$lib/components/ledger/MacroLine.svelte';
	import PickRow from '$lib/components/ledger/PickRow.svelte';
	import Stepper from '$lib/components/ledger/Stepper.svelte';
	import { formatKcal } from '$lib/utils/number';
	import { amountLabel, servingCaption, type LogFoodItem } from './items';
	import * as m from '$lib/paraglide/messages';

	type Props = {
		item: LogFoodItem;
		expanded: boolean;
		servings: number;
		/** Calories left in the day before this entry; null without a goal. */
		remainingKcal: number | null;
		/** True while this row's "+" or Add is saving. */
		busy?: boolean;
		onToggle: () => void;
		onQuickAdd: () => void;
		onServingsChange: (servings: number) => void;
		onAdd: () => void;
		/** Opening the food's detail page (the sheet closes). */
		onDetails?: () => void;
		/** Set in plan mode: how many eat, and the row plans instead of logging. */
		plan?: { people: number; onPeopleChange?: (people: number) => void };
		/** Editing the food itself, over the sheet. */
		onEdit?: () => void;
	};

	let {
		item,
		expanded,
		servings,
		remainingKcal,
		busy = false,
		onToggle,
		onQuickAdd,
		onServingsChange,
		onAdd,
		onDetails,
		plan,
		onEdit
	}: Props = $props();

	const known = $derived(item.calories !== null);
	// Without nutrition data (an Open Food Facts hit) the row says where it comes from.
	const unknownMeta = $derived(
		[item.brand, item.source].filter((part): part is string => !!part).join(' · ')
	);
	const entryKcal = $derived((item.calories ?? 0) * servings);
	const leaves = $derived(
		remainingKcal === null || !known
			? undefined
			: m.ledger_leaves({ value: signed(Math.round(remainingKcal - entryKcal)) })
	);

	function signed(value: number): string {
		return value < 0 ? `−${Math.abs(value)}` : String(value);
	}
</script>

{#if expanded}
	<ExpandedRow aria-label={item.name}>
		<div class="flex items-start justify-between gap-3">
			<div class="flex min-w-0 flex-col gap-[3px]">
				<button
					type="button"
					class="type-body text-left font-semibold text-ink"
					aria-expanded="true"
					onclick={onToggle}>{item.name}</button
				>
				<p class="type-label text-ink-secondary">
					{servingCaption(item)}
					{#if item.kind === 'food' && onDetails}
						{#if servingCaption(item)}<span aria-hidden="true">{' · '}</span>{/if}<a
							href="/foods/{item.id}"
							class="font-medium text-ledger-accent hover:underline"
							aria-label={m.ledger_food_details({ name: item.name })}
							onclick={onDetails}>{m.ledger_nutrients()}</a
						>
					{/if}
					{#if item.kind === 'food' && onEdit}
						<span aria-hidden="true">{' · '}</span><button
							type="button"
							class="relative font-medium text-ledger-accent after:absolute after:-inset-x-2 after:-top-1 after:-bottom-3 hover:underline"
							aria-label={m.ledger_day_edit_item({ name: item.name })}
							onclick={onEdit}>{m.ledger_edit()}</button
						>
					{/if}
				</p>
			</div>
			{#if known}
				<span class="type-emphasis shrink-0 text-ledger-accent">{formatKcal(entryKcal)}</span>
			{/if}
		</div>
		{#if plan?.onPeopleChange}
			<div class="flex items-center justify-between gap-3">
				<span class="type-body-dense text-ink">{m.mealplan_people()}</span>
				<Stepper
					value={plan.people}
					onChange={plan.onPeopleChange}
					step={1}
					min={1}
					max={50}
					label={m.mealplan_people()}
				/>
			</div>
		{/if}
		<div class="flex items-center gap-2.5">
			<Stepper
				value={servings}
				onChange={onServingsChange}
				step={0.5}
				min={0.1}
				max={100}
				suffix=" ×"
				label={m.ledger_servings()}
				decrementLabel={m.ledger_less()}
				incrementLabel={m.ledger_more()}
				valueText={amountLabel(item, servings)}
			/>
			<Button class="min-w-0 flex-1" disabled={busy} onclick={onAdd}>
				<span class="truncate">
					{#if plan}
						{m.mealplan_add_to_plan()}
					{:else if item.servingSize && item.servingUnit}
						{m.ledger_add_amount({ amount: amountLabel(item, servings) })}
					{:else}
						{m.add_food_add()}
					{/if}
				</span>
			</Button>
		</div>
		{#if known}
			<MacroLine
				protein={(item.protein ?? 0) * servings}
				carbs={(item.carbs ?? 0) * servings}
				fat={(item.fat ?? 0) * servings}
				extra={plan ? undefined : leaves}
			/>
		{/if}
	</ExpandedRow>
{:else}
	<PickRow
		name={item.name}
		rating={item.rating}
		macros={known ? item : null}
		meta={known ? undefined : unknownMeta}
		calories={item.calories}
		expanded={false}
		onclick={onToggle}
		onAdd={onQuickAdd}
		addLabel={plan
			? m.mealplan_plan_item({ name: item.name })
			: m.ledger_add_one({ name: item.name })}
		{busy}
	/>
{/if}
