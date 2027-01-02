<script lang="ts">
	import Photo from '$lib/components/shared/Photo.svelte';
	import { goto } from '$lib/i18n';
	import { page } from '$app/state';
	import { browser } from '$app/env';
	import { untrack } from 'svelte';
	import { toast } from 'svelte-sonner';
	import * as Sentry from '@sentry/sveltekit';
	import Heart from '@lucide/svelte/icons/heart';
	import Ellipsis from '@lucide/svelte/icons/ellipsis';
	import ChefHat from '@lucide/svelte/icons/chef-hat';
	import { Button, buttonVariants } from '$lib/components/ui/button/index.js';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu/index.js';
	import * as AlertDialog from '$lib/components/ui/alert-dialog/index.js';
	import ScreenHeader from '$lib/components/ledger/ScreenHeader.svelte';
	import HeaderAction from '$lib/components/ledger/HeaderAction.svelte';
	import HeaderTextAction from '$lib/components/ledger/HeaderTextAction.svelte';
	import HeroNumber from '$lib/components/ledger/HeroNumber.svelte';
	import MacroSplitBar from '$lib/components/ledger/MacroSplitBar.svelte';
	import MacroColumns, { type MacroColumn } from '$lib/components/ledger/MacroColumns.svelte';
	import LedgerSection from '$lib/components/ledger/LedgerSection.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import BottomActionBar from '$lib/components/ledger/BottomActionBar.svelte';
	import Stepper from '$lib/components/ledger/Stepper.svelte';
	import RatingSection from '$lib/components/ratings/RatingSection.svelte';
	import RecipeEditor from '$lib/components/recipes/RecipeEditor.svelte';
	import FoodPackageExportDialog from '$lib/components/food-package/FoodPackageExportDialog.svelte';
	import DeleteBlockedDialog from '$lib/components/usage/DeleteBlockedDialog.svelte';
	import WhereUsedDialog from '$lib/components/usage/WhereUsedDialog.svelte';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import type { DexieFood } from '$lib/db/types';
	import { recipeService } from '$lib/services/recipe-service.svelte';
	import { foodService } from '$lib/services/food-service.svelte';
	import { entryService } from '$lib/services/entry-service.svelte';
	import { pendingIdsFor } from '$lib/stores/offline-queue';
	import { openLogFood } from '$lib/stores/log-food.svelte';
	import { perServing } from '$lib/utils/recipe-serving';
	import { caloriesPerHundredGrams, cookedWeightServingSize } from '$lib/utils/recipe-yield';
	import { formatIngredientAmount } from '$lib/utils/recipe-steps';
	import { formatGrams, formatKcal, formatServings } from '$lib/utils/number';
	import { getCurrentMealByTime } from '$lib/utils/meals';
	import { mealLabel } from '$lib/utils/meal-label';
	import { today, currentTime24h, timeToIsoString } from '$lib/utils/dates';
	import { CATEGORY_ORDER, NUTRIENTS_BY_CATEGORY } from '$lib/nutrients';
	import { categoryLabel, nutrientName } from '$lib/nutrients-i18n';
	import type { RatingPatch } from '$lib/utils/rating';
	import * as m from '$lib/paraglide/messages';

	const id = $derived(page.params.id ?? '');

	const detail = useLiveQuery(() => recipeService.recipeById(id));
	const recipe = $derived(detail.value?.recipe);
	const steps = $derived(detail.value?.steps ?? []);
	const ingredients = $derived(
		[...(detail.value?.ingredients ?? [])].sort((a, b) => a.sortOrder - b.sortOrder)
	);
	const foodsQuery = useLiveQuery(
		() => foodService.foodsByIds(ingredients.map((i) => i.foodId)),
		[] as DexieFood[]
	);
	const foodName = (foodId: string) => foodsQuery.value.find((f) => f?.id === foodId)?.name ?? '…';

	let servings = $state(1);
	let logging = $state(false);
	let editorOpen = $state(false);
	let shareOpen = $state(false);
	let confirmDelete = $state(false);
	let blocked = $state<{ entryCount: number } | null>(null);
	let usageOpen = $state(false);
	let duplicating = $state(false);
	let extended = $state<Record<string, number | null | undefined> | null>(null);

	const meal = getCurrentMealByTime();

	// A deep link can open before the recipe was ever cached: wait for the first
	// fetch before claiming it does not exist. The fetch also brings the
	// per-serving nutrients, which are not cached offline.
	let fetched = $state(false);
	$effect(() => {
		if (!browser) return;
		const target = id;
		fetched = false;
		extended = null;
		servings = 1;
		// Ingredient names come from the foods mirror.
		void foodService.refresh();
		void pendingIdsFor('recipes')
			.then((pending) => (pending.has(target) ? null : recipeService.refreshById(target)))
			.then((fresh) => {
				if (target !== id) return;
				extended = (fresh?.extendedNutrientsPerServing as typeof extended) ?? null;
			})
			.finally(() => (fetched = true));
	});

	// "Duplicate" lands here with ?edit=1 so the copy can be renamed right away.
	$effect(() => {
		if (!browser || !recipe) return;
		if (page.url.searchParams.get('edit') !== '1') return;
		untrack(() => (editorOpen = true));
		void goto(`/recipes/${id}`, { replace: true });
	});

	// ── Figures for the chosen servings ────────────────────────────────
	const per = $derived(recipe ? perServing(recipe) : null);
	const scaled = (value: number) => value * servings;
	const gramsPerServing = $derived(
		recipe ? cookedWeightServingSize(recipe.cookedWeight, recipe.totalServings) : null
	);

	const eyebrow = $derived.by(() => {
		const amount =
			servings === 1
				? m.ledger_per_serving()
				: m.ledger_day_per_servings({ count: formatServings(servings) });
		return gramsPerServing
			? `${amount} · ${formatGrams(Math.round(gramsPerServing * servings))} g`
			: amount;
	});

	const split = $derived.by(() => {
		if (!per) return { protein: 0, carbs: 0, fat: 0 };
		const p = per.protein * 4;
		const c = per.carbs * 4;
		const f = per.fat * 9;
		const total = p + c + f;
		if (total <= 0) return { protein: 0, carbs: 0, fat: 0 };
		return {
			protein: Math.round((p / total) * 100),
			carbs: Math.round((c / total) * 100),
			fat: Math.round((f / total) * 100)
		};
	});

	const columns = $derived.by((): MacroColumn[] =>
		per
			? [
					{
						key: 'protein',
						label: m.macro_protein(),
						value: formatGrams(scaled(per.protein)),
						suffix: ' g'
					},
					{
						key: 'carbs',
						label: m.macro_carbs(),
						value: formatGrams(scaled(per.carbs)),
						suffix: ' g'
					},
					{ key: 'fat', label: m.macro_fat(), value: formatGrams(scaled(per.fat)), suffix: ' g' },
					{
						key: 'fiber',
						label: m.macro_fiber(),
						value: formatGrams(scaled(per.fiber)),
						suffix: ' g'
					}
				]
			: []
	);

	const wholeRows = $derived.by(() => {
		if (!recipe) return [];
		const rows: { key: string; label: string; value: string }[] = [
			{ key: 'servings', label: m.ledger_servings(), value: formatServings(recipe.totalServings) },
			{
				key: 'calories',
				label: m.macro_calories(),
				value: `${formatKcal(recipe.calories ?? 0)} ${m.ledger_kcal()}`
			}
		];
		if (recipe.cookedWeight) {
			rows.push({
				key: 'cooked',
				label: m.ledger_day_cooked_weight(),
				value: `${formatGrams(recipe.cookedWeight)} g`
			});
			const per100 = caloriesPerHundredGrams(recipe.calories ?? 0, recipe.cookedWeight);
			if (per100 !== null) {
				rows.push({
					key: 'per100',
					label: m.ledger_day_per_100g(),
					value: `${formatKcal(per100)} ${m.ledger_kcal()}`
				});
			}
		}
		rows.push(
			{ key: 'protein', label: m.macro_protein(), value: `${formatGrams(recipe.protein ?? 0)} g` },
			{ key: 'carbs', label: m.macro_carbs(), value: `${formatGrams(recipe.carbs ?? 0)} g` },
			{ key: 'fat', label: m.macro_fat(), value: `${formatGrams(recipe.fat ?? 0)} g` },
			{ key: 'fiber', label: m.macro_fiber(), value: `${formatGrams(recipe.fiber ?? 0)} g` }
		);
		return rows;
	});

	const nutrientGroups = $derived.by(() => {
		const values = extended;
		if (!values) return [];
		return CATEGORY_ORDER.map((category) => ({
			category,
			rows: NUTRIENTS_BY_CATEGORY[category]
				.filter((def) => typeof values[def.key] === 'number')
				.map((def) => ({
					key: def.key,
					label: nutrientName(def),
					value: `${formatGrams(scaled(values[def.key] as number))} ${def.unit}`
				}))
		})).filter((group) => group.rows.length > 0);
	});

	// ── Actions ────────────────────────────────────────────────────────
	// Back to wherever the recipe was opened from; the recipe list for a deep link.
	const close = () => {
		if (history.length > 1) history.back();
		else void goto('/recipes');
	};

	const toggleFavorite = async () => {
		if (!recipe) return;
		await recipeService.update(recipe.id, { isFavorite: !recipe.isFavorite });
	};

	const saveRating = async (target: string, patch: RatingPatch) => {
		const result = await recipeService.update(target, patch);
		if (result.status === 'failed') toast.error(m.detail_save_failed());
	};

	const logRecipe = async () => {
		if (!recipe || logging) return;
		logging = true;
		try {
			const date = today();
			await entryService.create({
				recipeId: recipe.id,
				mealType: meal,
				servings,
				date,
				eatenAt: timeToIsoString(currentTime24h(), date) ?? undefined
			});
			toast.success(m.ledger_logged({ name: recipe.name, meal: mealLabel(meal) }));
		} catch (err) {
			Sentry.captureException(err, { extra: { recipeId: recipe.id } });
			toast.error(m.ledger_log_failed({ name: recipe.name }));
		} finally {
			logging = false;
		}
	};

	const duplicate = async () => {
		if (!recipe || duplicating) return;
		duplicating = true;
		try {
			const result = await recipeService.duplicate(
				recipe.id,
				m.recipe_copy_name({ name: recipe.name })
			);
			if (result.status === 'failed') {
				toast.error(m.detail_save_failed());
				return;
			}
			await goto(`/recipes/${result.id}?edit=1`);
		} finally {
			duplicating = false;
		}
	};

	const remove = async () => {
		if (!recipe) return;
		confirmDelete = false;
		const result = await recipeService.delete(recipe.id);
		if (result.status === 'blocked') {
			blocked = { entryCount: result.entryCount };
			return;
		}
		void goto('/recipes', { replace: true });
	};
</script>

<svelte:head>
	<title>{recipe?.name ?? m.recipes_title()} — {m.app_title()}</title>
</svelte:head>

{#if !recipe}
	<div class="flex flex-col gap-[22px]">
		<ScreenHeader
			title={m.recipes_title()}
			backHref="/recipes"
			backLabel={m.recipe_cook_back_to_recipes()}
		/>
		<p class="type-label py-6 text-ink-secondary" aria-live="polite">
			{detail.loading || !fetched ? m.favorites_loading() : m.recipe_cook_not_found()}
		</p>
	</div>
{:else}
	<!-- Fills the screen so the action bar sits at the bottom even for a short recipe. -->
	<div class="flex min-h-[calc(100dvh-1.75rem)] flex-col gap-5">
		<ScreenHeader size="large" {eyebrow} title={recipe.name}>
			{#snippet leading()}
				<HeaderTextAction dismiss class="-ml-3" onclick={close}>{m.ledger_close()}</HeaderTextAction
				>
			{/snippet}
			{#snippet actions()}
				<HeaderAction
					label={recipe.isFavorite ? m.ledger_favorite_remove() : m.ledger_favorite_add()}
					icon={Heart}
					filled={recipe.isFavorite}
					aria-pressed={recipe.isFavorite}
					onclick={toggleFavorite}
				/>
				<DropdownMenu.Root>
					<DropdownMenu.Trigger>
						{#snippet child({ props })}
							<HeaderAction {...props} label={m.ledger_more_actions()} icon={Ellipsis} />
						{/snippet}
					</DropdownMenu.Trigger>
					<DropdownMenu.Content align="end" class="min-w-56">
						<DropdownMenu.Item onclick={() => openLogFood({ recipeId: recipe.id })}>
							{m.ledger_log_with_details()}
						</DropdownMenu.Item>
						<DropdownMenu.Item disabled={duplicating} onclick={duplicate}>
							{m.recipes_duplicate()}
						</DropdownMenu.Item>
						<DropdownMenu.Item onclick={() => (shareOpen = true)}>
							{m.food_package_share_recipe()}
						</DropdownMenu.Item>
						<DropdownMenu.Separator />
						<DropdownMenu.Item
							class="text-destructive data-highlighted:text-destructive"
							onclick={() => (confirmDelete = true)}
						>
							{m.recipes_delete()}
						</DropdownMenu.Item>
					</DropdownMenu.Content>
				</DropdownMenu.Root>
				<HeaderTextAction onclick={() => (editorOpen = true)}>{m.ledger_edit()}</HeaderTextAction>
			{/snippet}
		</ScreenHeader>

		<div class="grid gap-x-14 gap-y-[22px] md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
			<div class="flex min-w-0 flex-col gap-5">
				<div class="flex items-end justify-between gap-4">
					<HeroNumber
						value={formatKcal(scaled(per?.calories ?? 0))}
						unit={m.ledger_kcal()}
						size="display"
					/>
					{#if recipe.imageUrl}
						<Photo
							src={recipe.imageUrl}
							class="size-16 shrink-0 rounded-[10px] object-cover"
							loading="lazy"
						/>
					{/if}
				</div>
				<div class="flex flex-col gap-2.5">
					<MacroSplitBar
						label={m.ledger_split_description(split)}
						segments={[
							{ share: (per?.protein ?? 0) * 4, fillClass: 'bg-protein' },
							{ share: (per?.carbs ?? 0) * 4, fillClass: 'bg-carbs' },
							{ share: (per?.fat ?? 0) * 9, fillClass: 'bg-fat' }
						]}
					/>
					<MacroColumns {columns} />
				</div>
				{#if steps.length > 0}
					<Button variant="outline" size="lg" class="w-full" href="/recipes/{recipe.id}/cook">
						<ChefHat class="size-5" />
						{m.recipe_start_cooking()}
					</Button>
				{/if}
				<RatingSection
					itemId={recipe.id}
					rating={recipe.rating}
					note={recipe.ratingNote}
					onSave={saveRating}
				/>
			</div>

			<div class="flex min-w-0 flex-col gap-[22px]">
				<LedgerSection title={m.recipe_form_ingredients()} id="recipe-ingredients">
					{#each ingredients as ingredient (ingredient.id)}
						<LedgerRow
							label={foodName(ingredient.foodId)}
							value={formatIngredientAmount(ingredient.quantity, ingredient.servingUnit)}
							href="/foods/{ingredient.foodId}"
						/>
					{:else}
						<p
							class="type-label flex min-h-10 items-center border-b border-hairline text-ink-secondary"
						>
							{m.add_from_recipe_no_ingredients()}
						</p>
					{/each}
				</LedgerSection>

				{#if steps.length > 0}
					<LedgerSection title={m.recipe_form_steps()} id="recipe-steps">
						<ol class="flex flex-col">
							{#each steps as step, i (step.id)}
								<li class="flex gap-4 border-b border-hairline py-3">
									<span class="type-row-value w-5 shrink-0 font-semibold text-ink">{i + 1}</span>
									<span class="type-body-dense min-w-0 flex-1 whitespace-pre-line text-ink"
										>{step.text}</span
									>
									{#if step.imageUrl}
										<Photo
											src={step.imageUrl}
											alt={m.recipe_cook_step_image({ n: i + 1 })}
											class="size-12 shrink-0 rounded-[10px] object-cover"
											loading="lazy"
										/>
									{/if}
								</li>
							{/each}
						</ol>
					</LedgerSection>
				{/if}

				<LedgerSection title={m.ledger_day_whole_recipe()} id="recipe-whole">
					{#each wholeRows as row (row.key)}
						<LedgerRow label={row.label} value={row.value} density="dense" />
					{/each}
				</LedgerSection>

				{#each nutrientGroups as group (group.category)}
					<LedgerSection title={categoryLabel(group.category)}>
						{#each group.rows as row (row.key)}
							<LedgerRow label={row.label} value={row.value} density="dense" />
						{/each}
					</LedgerSection>
				{/each}
			</div>
		</div>

		<BottomActionBar class="mt-auto">
			<Stepper
				value={servings}
				onChange={(v) => (servings = v)}
				step={0.5}
				min={0.1}
				max={100}
				size={52}
				format={formatServings}
				suffix=" ×"
				label={m.ledger_servings()}
				decrementLabel={m.ledger_less()}
				incrementLabel={m.ledger_more()}
				valueText={m.ledger_day_servings_count({ count: formatServings(servings) })}
			/>
			<!-- Long meal names (German) wrap to a second line rather than being cut. -->
			<Button
				size="lg"
				class="min-w-0 flex-1 px-4 leading-tight whitespace-normal"
				disabled={logging}
				onclick={logRecipe}
			>
				{m.ledger_log_to_meal({ meal: mealLabel(meal) })}
			</Button>
		</BottomActionBar>
	</div>

	<RecipeEditor bind:open={editorOpen} recipeId={recipe.id} />

	<FoodPackageExportDialog bind:open={shareOpen} recipeIds={[recipe.id]} recipesOnly />

	<AlertDialog.Root bind:open={confirmDelete}>
		<AlertDialog.Content>
			<AlertDialog.Header>
				<AlertDialog.Title>{m.recipes_delete()}</AlertDialog.Title>
				<AlertDialog.Description>{m.confirm_delete_description()}</AlertDialog.Description>
			</AlertDialog.Header>
			<AlertDialog.Footer>
				<AlertDialog.Cancel>{m.cancel()}</AlertDialog.Cancel>
				<AlertDialog.Action class={buttonVariants({ variant: 'destructive' })} onclick={remove}>
					{m.recipes_delete()}
				</AlertDialog.Action>
			</AlertDialog.Footer>
		</AlertDialog.Content>
	</AlertDialog.Root>

	<DeleteBlockedDialog
		open={blocked !== null}
		title={m.recipes_delete_blocked_title()}
		description={m.recipes_delete_blocked({ count: blocked?.entryCount ?? 0 })}
		actionLabel={m.usage_where_logged()}
		onAction={() => {
			blocked = null;
			usageOpen = true;
		}}
		onClose={() => (blocked = null)}
	/>

	<WhereUsedDialog bind:open={usageOpen} kind="recipe" id={recipe.id} name={recipe.name} />
{/if}
