<script lang="ts">
	import { Button } from '$lib/components/ui/button/index.js';
	import NumberInput from '$lib/components/shared/NumberInput.svelte';
	import * as Select from '$lib/components/ui/select/index.js';
	import * as Popover from '$lib/components/ui/popover/index.js';
	import * as Command from '$lib/components/ui/command/index.js';
	import { toast } from 'svelte-sonner';
	import X from '@lucide/svelte/icons/x';
	import ChevronsUpDown from '@lucide/svelte/icons/chevrons-up-down';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import NumText from '$lib/components/ledger/NumText.svelte';
	import { macroLine } from '$lib/components/ledger/MacroLine.svelte';
	import { servingUnitValues, unitDimension, type ServingUnit } from '$lib/units';
	import { liveQuery } from 'dexie';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import { foodService } from '$lib/services/food-service.svelte';
	import type { DexieFood } from '$lib/db/types';
	import { cn } from '$lib/utils';
	import { formatKcal } from '$lib/utils/number';
	import * as m from '$lib/paraglide/messages';
	import { getLocale } from '$lib/paraglide/runtime';
	import {
		NO_EXTERNAL_HITS,
		adoptPick,
		externalTerm,
		offeredSwiss,
		pickKey,
		startExternalSearch,
		type ExternalPick
	} from './ingredient-sources';

	type FoodOption = Pick<DexieFood, 'name' | 'brand' | 'protein' | 'carbs' | 'fat' | 'calories'>;

	const unitLabels: Record<string, () => string> = {
		g: () => m.food_form_unit_g(),
		kg: () => m.food_form_unit_kg(),
		ml: () => m.food_form_unit_ml(),
		cl: () => m.food_form_unit_cl(),
		l: () => m.food_form_unit_l(),
		oz: () => m.food_form_unit_oz(),
		lb: () => m.food_form_unit_lb(),
		fl_oz: () => m.food_form_unit_fl_oz(),
		cup: () => m.food_form_unit_cup(),
		tbsp: () => m.food_form_unit_tbsp(),
		tsp: () => m.food_form_unit_tsp()
	};

	type Props = {
		ingredient: { foodId: string; quantity: number; servingUnit: string };
		/** 1-based position, for the accessible names of the row's controls. */
		index?: number;
		onRemove?: () => void;
	};

	let { ingredient = $bindable(), index = 1, onRemove = () => {} }: Props = $props();

	let foodPickerOpen = $state(false);
	let foodQuery = $state('');

	// The picker lists the best matches from the local mirror, which can hold
	// 100k foods; only the selected food is looked up by id.
	const foodResults = useLiveQuery(
		() =>
			foodPickerOpen
				? foodService.search(foodQuery)
				: liveQuery(async (): Promise<DexieFood[]> => []),
		[] as DexieFood[]
	);
	const selectedMatches = useLiveQuery(
		() => foodService.foodsByIds(ingredient.foodId ? [ingredient.foodId] : []),
		[] as DexieFood[]
	);

	const ownCount = $derived(foodResults.value.length);
	let external = $state.raw(NO_EXTERNAL_HITS);
	let adoptingKey = $state<string | null>(null);

	// Swiss and Open Food Facts hits follow the own foods while those are few, once
	// the own results for the query are in; offline there is nothing to ask.
	$effect(() => {
		if (foodResults.loading) return;
		const term = foodPickerOpen ? externalTerm(foodQuery, ownCount, navigator.onLine) : null;
		if (term === null) {
			external = NO_EXTERNAL_HITS;
			return;
		}
		return startExternalSearch(term, getLocale(), (hits) => (external = hits));
	});

	const swissOffered = $derived(offeredSwiss(external.swiss, foodResults.value));
	const blocked = (key: string | null) => adoptingKey !== null && adoptingKey !== key;

	const selectFood = (id: string, servingUnit?: string | null) => {
		ingredient.foodId = id;
		if (servingUnit) {
			ingredient.servingUnit = servingUnit;
		}
		foodPickerOpen = false;
		foodQuery = '';
	};

	const handleFoodChange = (value: string) => {
		selectFood(value, foodResults.value.find((f) => f.id === value)?.servingUnit);
	};

	const adopt = async (pick: ExternalPick) => {
		if (adoptingKey !== null) return;
		adoptingKey = pickKey(pick);
		try {
			const food = await adoptPick(pick, getLocale());
			if (food) selectFood(food.id, food.servingUnit);
			else
				toast.error(
					pick.kind === 'swiss' ? m.add_food_swiss_add_failed() : m.add_food_off_add_failed()
				);
		} finally {
			adoptingKey = null;
		}
	};

	const stopEnter = (e: KeyboardEvent) => {
		if (e.key === 'Enter') e.stopPropagation();
	};

	const showEmpty = $derived(
		!foodResults.loading &&
			ownCount === 0 &&
			swissOffered.length === 0 &&
			external.off.length === 0 &&
			!external.swissLoading &&
			!external.offLoading &&
			!external.offUnavailable
	);

	const selectedFood = $derived(selectedMatches.value[0]);

	// Only offer units in the same dimension (mass or volume) as the selected
	// food's own unit — a cross-dimension unit has no valid conversion.
	const compatibleUnits = $derived(
		selectedFood?.servingUnit
			? servingUnitValues.filter(
					(unit) => unitDimension(unit) === unitDimension(selectedFood.servingUnit as ServingUnit)
				)
			: servingUnitValues
	);

	const label = $derived(selectedFood?.name || m.ledger_day_ingredient_n({ n: index }));
</script>

{#snippet option(food: FoodOption, withBrand: boolean, busy = false)}
	<span class="flex min-w-0 flex-1 flex-col gap-0.5">
		<span class="type-body-dense break-words text-ink">{food.name}</span>
		<span class="flex min-w-0 items-baseline text-ink-secondary">
			{#if withBrand && food.brand}
				<span class="type-label min-w-0 truncate">{food.brand}</span>
				<span class="type-meta shrink-0 whitespace-pre">{` · ${macroLine(food)}`}</span>
			{:else}
				<span class="type-meta truncate">{macroLine(food)}</span>
			{/if}
		</span>
	</span>
	<span class="type-row-value shrink-0 text-ink">{formatKcal(food.calories)}</span>
	{#if busy}
		<LoaderCircle class="size-4 animate-spin text-ledger-accent" />
	{/if}
{/snippet}

<!-- A ledger row: the food on the left (opens the picker), amount and unit fields, remove. -->
<div class="flex min-h-15 min-w-0 items-center gap-2 border-b border-hairline py-2">
	<Popover.Root bind:open={foodPickerOpen}>
		<Popover.Trigger>
			{#snippet child({ props })}
				<button
					{...props}
					type="button"
					role="combobox"
					aria-expanded={foodPickerOpen}
					aria-label={selectedFood?.name
						? `${m.recipe_form_select_food()}: ${selectedFood.name}`
						: m.recipe_form_select_food()}
					class="-ml-2 flex min-h-11 min-w-0 flex-1 items-center gap-1.5 rounded-md px-2 text-left transition-colors hover:bg-raised"
				>
					<span
						class={cn(
							'type-body-dense min-w-0 flex-1 break-words',
							selectedFood?.name ? 'text-ink' : 'text-ink-secondary'
						)}
					>
						{selectedFood?.name || m.recipe_form_select_food()}
					</span>
					<ChevronsUpDown class="size-4 shrink-0 text-ink-tertiary" />
				</button>
			{/snippet}
		</Popover.Trigger>
		<Popover.Content class="w-[min(22rem,calc(100vw-2rem))] p-0" align="start">
			<Command.Root shouldFilter={false}>
				<Command.Input placeholder={m.add_food_search_placeholder()} bind:value={foodQuery} />
				<Command.List>
					{#if showEmpty}
						<Command.Empty forceMount>{m.recipe_form_no_foods()}</Command.Empty>
					{/if}
					<Command.Group>
						{#each foodResults.value as food (food.id)}
							<Command.Item
								value={food.id}
								disabled={blocked(null)}
								onSelect={() => handleFoodChange(food.id)}
							>
								{@render option(food, true)}
							</Command.Item>
						{/each}
					</Command.Group>
					{#if external.swissLoading || swissOffered.length > 0}
						<Command.Group heading={m.add_food_swiss_section()}>
							{#if external.swissLoading}
								<p class="type-label px-2 py-3 text-ink-secondary" aria-live="polite">
									{m.add_food_swiss_searching()}
								</p>
							{:else}
								{#each swissOffered as product (product.id)}
									{@const pick = { kind: 'swiss', product } as const}
									<Command.Item
										value={pickKey(pick)}
										disabled={blocked(pickKey(pick))}
										aria-busy={adoptingKey === pickKey(pick)}
										onSelect={() => adopt(pick)}
									>
										{@render option(product, false, adoptingKey === pickKey(pick))}
									</Command.Item>
								{/each}
								<p class="type-label px-2 py-3 text-ink-secondary">
									<NumText
										text={m.add_food_swiss_source({ source: swissOffered[0]!.sourceName })}
									/>
									<a
										href={swissOffered[0]!.sourceUrl}
										target="_blank"
										rel="noopener noreferrer"
										class="font-medium text-ledger-accent hover:underline"
										onkeydown={stopEnter}>naehrwertdaten.ch</a
									>
								</p>
							{/if}
						</Command.Group>
					{/if}
					{#if external.offLoading || external.offUnavailable || external.off.length > 0}
						<Command.Group heading={m.add_food_off_section()}>
							{#if external.offLoading}
								<p class="type-label px-2 py-3 text-ink-secondary" aria-live="polite">
									{m.add_food_off_searching()}
								</p>
							{:else if external.offUnavailable}
								<p class="type-label px-2 py-3 text-ink-secondary" aria-live="polite">
									{m.add_food_off_unavailable()}
								</p>
							{:else}
								{#each external.off as product (product.barcode)}
									{@const pick = { kind: 'off', product } as const}
									<Command.Item
										value={pickKey(pick)}
										disabled={blocked(pickKey(pick))}
										aria-busy={adoptingKey === pickKey(pick)}
										onSelect={() => adopt(pick)}
									>
										{@render option(product, true, adoptingKey === pickKey(pick))}
									</Command.Item>
								{/each}
							{/if}
						</Command.Group>
					{/if}
				</Command.List>
			</Command.Root>
		</Popover.Content>
	</Popover.Root>
	<NumberInput
		class="h-10 w-[4.5rem] shrink-0 text-right font-mono"
		placeholder={m.recipe_form_qty()}
		aria-label="{m.recipe_form_qty()} · {label}"
		bind:value={() => ingredient.quantity, (v) => (ingredient.quantity = v ?? 0.1)}
	/>
	<Select.Root
		type="single"
		value={ingredient.servingUnit}
		onValueChange={(v) => (ingredient.servingUnit = v)}
	>
		<Select.Trigger
			class="h-10 w-[4.75rem] shrink-0 font-mono"
			aria-label="{m.recipe_form_unit()} · {label}"
		>
			{ingredient.servingUnit === 'fl_oz' ? 'fl oz' : ingredient.servingUnit}
		</Select.Trigger>
		<Select.Content>
			{#each compatibleUnits as unit}
				<Select.Item value={unit}>{unitLabels[unit]?.() ?? unit}</Select.Item>
			{/each}
		</Select.Content>
	</Select.Root>
	<Button
		type="button"
		variant="ghost"
		size="icon"
		class="-mr-2.5 text-destructive hover:text-destructive"
		aria-label={m.ledger_day_ingredient_remove({ name: label })}
		onclick={onRemove}
	>
		<X class="size-5" />
	</Button>
</div>
