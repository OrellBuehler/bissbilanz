<script lang="ts">
	import * as Dialog from '$lib/components/ui/dialog/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import NumberInput from '$lib/components/shared/NumberInput.svelte';
	import OutlinedField from '$lib/components/ledger/OutlinedField.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import SegmentedRange from '$lib/components/ledger/SegmentedRange.svelte';
	import HeaderTextAction from '$lib/components/ledger/HeaderTextAction.svelte';
	import NumText from '$lib/components/ledger/NumText.svelte';
	import Search from '@lucide/svelte/icons/search';
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import { db } from '$lib/db';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import type { DexieRecipe } from '$lib/db/types';
	import { recipeService } from '$lib/services/recipe-service.svelte';
	import { excludeRecipe, recipeScaleFactor, scaleIngredients } from '$lib/utils/recipe-scaling';
	import { formatKcal, formatNumber } from '$lib/utils/number';
	import * as m from '$lib/paraglide/messages';
	import { filterRecipes } from '$lib/components/foods/foodFilters';

	const MAX_INGREDIENTS = 100;

	type Ingredient = { foodId: string; quantity: number; servingUnit: string };

	type Props = {
		open: boolean;
		existingCount: number;
		excludeRecipeId?: string | null;
		onAdd: (ingredients: Ingredient[]) => void;
	};

	let { open = $bindable(false), existingCount, excludeRecipeId = null, onAdd }: Props = $props();

	const amountId = $props.id();

	const recipesQuery = useLiveQuery(() => recipeService.allRecipes());
	const recipes = $derived(recipesQuery.value ?? []);

	let query = $state('');
	let selected = $state<DexieRecipe | null>(null);
	let sourceIngredients = $state<Ingredient[]>([]);
	let loading = $state(false);
	let error = $state<string | null>(null);
	let amount = $state<number | null>(null);
	let mode = $state<'servings' | 'grams'>('servings');

	const visibleRecipes = $derived(filterRecipes(excludeRecipe(recipes, excludeRecipeId), query));

	const hasCookedWeight = $derived((selected?.cookedWeight ?? 0) > 0);

	const factor = $derived(
		selected && amount != null
			? recipeScaleFactor(
					{ totalServings: selected.totalServings, cookedWeight: selected.cookedWeight },
					amount,
					mode
				)
			: null
	);

	const previewKcal = $derived(
		factor != null && selected?.calories != null ? selected.calories * factor : null
	);

	const reset = () => {
		query = '';
		selected = null;
		sourceIngredients = [];
		loading = false;
		error = null;
		amount = null;
		mode = 'servings';
	};

	let wasOpen = false;
	$effect(() => {
		if (open && !wasOpen) {
			reset();
			// The list reads the local mirror; make sure every recipe is in it.
			void recipeService.refresh();
		}
		wasOpen = open;
	});

	const loadIngredients = (id: string) =>
		db.recipeIngredients.where('recipeId').equals(id).sortBy('sortOrder');

	const pick = async (recipe: DexieRecipe) => {
		selected = recipe;
		amount = recipe.totalServings;
		mode = 'servings';
		error = null;
		sourceIngredients = [];
		loading = true;
		try {
			let rows = await loadIngredients(recipe.id);
			if (rows.length === 0) {
				await recipeService.refreshById(recipe.id);
				rows = await loadIngredients(recipe.id);
			}
			if (selected?.id !== recipe.id) return;
			if (rows.length === 0) {
				error = m.add_from_recipe_load_failed();
				return;
			}
			sourceIngredients = rows.map((i) => ({
				foodId: i.foodId,
				quantity: i.quantity,
				servingUnit: i.servingUnit
			}));
		} finally {
			if (selected?.id === recipe.id) loading = false;
		}
	};

	const back = () => {
		selected = null;
		error = null;
	};

	const confirm = () => {
		if (!selected || factor == null || sourceIngredients.length === 0) return;
		const total = existingCount + sourceIngredients.length;
		if (total > MAX_INGREDIENTS) {
			error = m.add_from_recipe_too_many({ max: String(MAX_INGREDIENTS), count: String(total) });
			return;
		}
		onAdd(scaleIngredients(sourceIngredients, factor));
		open = false;
	};
</script>

<Dialog.Root bind:open>
	<Dialog.Content
		showCloseButton={false}
		class="flex max-h-[85dvh] flex-col gap-0 overflow-hidden p-0 sm:max-w-[30rem]"
	>
		<div class="flex shrink-0 items-start justify-between gap-2 px-6 pt-5 pb-3">
			<div class="flex min-w-0 items-start gap-1">
				{#if selected}
					<button
						type="button"
						class="-ml-3 flex size-11 shrink-0 items-center justify-center rounded-lg text-ink hover:bg-raised"
						aria-label={m.common_back()}
						onclick={back}
					>
						<ChevronLeft class="size-[22px]" strokeWidth={2} />
					</button>
				{/if}
				<div class="flex min-w-0 flex-col gap-0.5 pt-1.5">
					<p class="type-eyebrow truncate text-ink-secondary">
						{selected ? m.add_from_recipe_title() : m.recipe_form_ingredients()}
					</p>
					<Dialog.Title class="min-w-0 break-words">
						{selected ? selected.name : m.add_from_recipe_title()}
					</Dialog.Title>
				</div>
			</div>
			<HeaderTextAction dismiss class="-mr-3" onclick={() => (open = false)}>
				{m.ledger_close()}
			</HeaderTextAction>
		</div>

		<div class="min-h-0 flex-1 overflow-y-auto px-6 pt-1 pb-6">
			{#if !selected}
				<Dialog.Description class="type-label pb-3 text-ink-secondary">
					{m.add_from_recipe_description()}
				</Dialog.Description>
				<OutlinedField
					icon={Search}
					type="search"
					placeholder={m.recipes_search_placeholder()}
					label={m.recipes_search_placeholder()}
					bind:value={query}
				/>
				<div class="mt-3 flex flex-col">
					{#if recipes.length === 0}
						<p class="type-label py-6 text-ink-secondary">{m.recipes_no_recipes()}</p>
					{:else if visibleRecipes.length === 0}
						<p class="type-label py-6 text-ink-secondary">{m.recipes_no_results()}</p>
					{:else}
						{#each visibleRecipes as recipe (recipe.id)}
							<LedgerRow
								density="picker"
								label={recipe.name}
								onclick={() => pick(recipe)}
								value={recipe.calories != null ? formatKcal(recipe.calories) : undefined}
								valueTone="ink"
							>
								{#snippet labelContent()}
									<span class="type-body min-w-0 break-words text-ink">{recipe.name}</span>
									<span class="type-label text-ink-secondary">
										<NumText
											format={(v) => m.ledger_day_servings_count({ count: v })}
											value={recipe.totalServings}
										/>
									</span>
								{/snippet}
							</LedgerRow>
						{/each}
					{/if}
				</div>
			{:else}
				<div class="flex flex-col gap-5">
					{#if hasCookedWeight}
						<SegmentedRange
							mono={false}
							fill
							label={m.add_from_recipe_amount()}
							value={mode}
							options={[
								{ value: 'servings', label: m.add_from_recipe_mode_servings() },
								{ value: 'grams', label: m.add_from_recipe_mode_grams() }
							]}
							onChange={(value) => {
								mode = value as 'servings' | 'grams';
								amount = mode === 'servings' ? selected!.totalServings : selected!.cookedWeight;
							}}
						/>
					{/if}

					<div class="grid gap-2">
						<Label for="{amountId}-amount">{m.add_from_recipe_amount()}</Label>
						<div class="flex items-center gap-3">
							<NumberInput
								id="{amountId}-amount"
								class="w-28 text-right font-mono"
								min="0"
								bind:value={amount}
							/>
							<span class="type-label text-ink-secondary">
								{mode === 'servings'
									? m.add_from_recipe_servings_hint({ count: formatNumber(selected.totalServings) })
									: m.add_from_recipe_grams_hint({
											grams: formatNumber(selected.cookedWeight ?? 0)
										})}
							</span>
						</div>
					</div>

					{#if factor == null}
						<p class="type-label text-destructive">{m.add_from_recipe_invalid_amount()}</p>
					{:else if previewKcal != null}
						<p class="type-label text-ink-secondary">
							<NumText
								format={(v) => m.add_from_recipe_preview({ kcal: v })}
								value={formatKcal(previewKcal)}
							/>
						</p>
					{/if}

					{#if loading}
						<p class="type-label text-ink-secondary">{m.add_from_recipe_loading()}</p>
					{/if}
					{#if error}
						<p class="type-label text-destructive" role="alert">{error}</p>
					{/if}

					<Button
						type="button"
						size="lg"
						class="w-full"
						disabled={loading || factor == null || sourceIngredients.length === 0}
						onclick={confirm}
					>
						{m.add_from_recipe_confirm()}
					</Button>
				</div>
			{/if}
		</div>
	</Dialog.Content>
</Dialog.Root>
