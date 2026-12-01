<script lang="ts">
	import { Button } from '$lib/components/ui/button/index.js';
	import AddButton from '$lib/components/ledger/AddButton.svelte';
	import ExpandedRow from '$lib/components/ledger/ExpandedRow.svelte';
	import MacroLine, { macroLine } from '$lib/components/ledger/MacroLine.svelte';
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
		onDetails
	}: Props = $props();

	const known = $derived(item.calories !== null);
	const meta = $derived(
		known
			? macroLine(item)
			: [item.brand, item.source].filter((part): part is string => !!part).join(' · ')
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
			<button
				type="button"
				class="flex min-w-0 flex-col gap-[3px] text-left"
				aria-expanded="true"
				onclick={onToggle}
			>
				<span class="type-body font-semibold text-ink">{item.name}</span>
				{#if servingCaption(item)}
					<span class="type-label text-ink-secondary">{servingCaption(item)}</span>
				{/if}
			</button>
			{#if known}
				<span class="type-emphasis shrink-0 text-ledger-accent">{formatKcal(entryKcal)}</span>
			{/if}
		</div>
		<div class="flex items-center gap-2.5">
			<Stepper
				value={servings}
				onChange={onServingsChange}
				step={0.5}
				min={0.25}
				max={100}
				suffix=" ×"
				label={m.ledger_servings()}
				decrementLabel={m.ledger_less()}
				incrementLabel={m.ledger_more()}
				valueText={amountLabel(item, servings)}
			/>
			<Button class="min-w-0 flex-1" disabled={busy} onclick={onAdd}>
				<span class="truncate">
					{#if item.servingSize && item.servingUnit}
						{m.ledger_add_amount({ amount: amountLabel(item, servings) })}
					{:else}
						{m.add_food_add()}
					{/if}
				</span>
			</Button>
		</div>
		{#if known || item.kind === 'food'}
			<div class="flex items-baseline justify-between gap-3">
				{#if known}
					<MacroLine
						protein={(item.protein ?? 0) * servings}
						carbs={(item.carbs ?? 0) * servings}
						fat={(item.fat ?? 0) * servings}
						extra={leaves}
					/>
				{/if}
				{#if item.kind === 'food' && onDetails}
					<a
						href="/foods/{item.id}"
						class="type-label shrink-0 font-medium text-ledger-accent hover:underline"
						aria-label={m.ledger_food_details({ name: item.name })}
						onclick={onDetails}>{m.ledger_nutrients()}</a
					>
				{/if}
			</div>
		{/if}
	</ExpandedRow>
{:else}
	<div class="flex min-h-15 items-center gap-3 border-b border-hairline">
		<button
			type="button"
			class="-ml-2 flex min-w-0 flex-1 items-center gap-3 self-stretch rounded-md py-2 pl-2 text-left transition-colors hover:bg-raised"
			aria-expanded="false"
			onclick={onToggle}
		>
			<span class="flex min-w-0 flex-1 flex-col gap-[3px]">
				<span class="type-body truncate text-ink">{item.name}</span>
				{#if meta}
					<span class="type-meta truncate text-ink-secondary">{meta}</span>
				{/if}
			</span>
			{#if known}
				<span class="type-row-value-large shrink-0 text-ink">{formatKcal(item.calories ?? 0)}</span>
			{/if}
		</button>
		<AddButton
			class="-mr-2.5"
			label={m.ledger_add_one({ name: item.name })}
			{busy}
			onclick={onQuickAdd}
		/>
	</div>
{/if}
