<script lang="ts">
	import { Button } from '$lib/components/ui/button/index.js';
	import NumberInput from '$lib/components/shared/NumberInput.svelte';
	import * as Select from '$lib/components/ui/select/index.js';
	import * as Popover from '$lib/components/ui/popover/index.js';
	import * as Command from '$lib/components/ui/command/index.js';
	import X from '@lucide/svelte/icons/x';
	import ChevronsUpDown from '@lucide/svelte/icons/chevrons-up-down';
	import { servingUnitValues, unitDimension, type ServingUnit } from '$lib/units';
	import { liveQuery } from 'dexie';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import { foodService } from '$lib/services/food-service.svelte';
	import type { DexieFood } from '$lib/db/types';
	import { cn } from '$lib/utils';
	import * as m from '$lib/paraglide/messages';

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

	const handleFoodChange = (value: string) => {
		ingredient.foodId = value;
		const food = foodResults.value.find((f) => f.id === value);
		if (food?.servingUnit) {
			ingredient.servingUnit = food.servingUnit;
		}
		foodPickerOpen = false;
		foodQuery = '';
	};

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
					<Command.Empty>{m.recipe_form_no_foods()}</Command.Empty>
					<Command.Group>
						{#each foodResults.value as food (food.id)}
							<Command.Item value={food.id} onSelect={() => handleFoodChange(food.id)}>
								{food.name}
							</Command.Item>
						{/each}
					</Command.Group>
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
