<script lang="ts">
	import RecipeEditor from '$lib/components/recipes/RecipeEditor.svelte';
	import PickRow from '$lib/components/favorites/PickRow.svelte';
	import ScreenHeader from '$lib/components/ledger/ScreenHeader.svelte';
	import HeaderAction from '$lib/components/ledger/HeaderAction.svelte';
	import SectionHeader from '$lib/components/ledger/SectionHeader.svelte';
	import OutlinedField from '$lib/components/ledger/OutlinedField.svelte';
	import EmptyState from '$lib/components/ledger/EmptyState.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu/index.js';
	import FoodPackageExportDialog from '$lib/components/food-package/FoodPackageExportDialog.svelte';
	import FoodPackageImportDialog from '$lib/components/food-package/FoodPackageImportDialog.svelte';
	import HintCard from '$lib/components/help/HintCard.svelte';
	import Plus from '@lucide/svelte/icons/plus';
	import Search from '@lucide/svelte/icons/search';
	import Star from '@lucide/svelte/icons/star';
	import Ellipsis from '@lucide/svelte/icons/ellipsis';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import X from '@lucide/svelte/icons/x';
	import * as m from '$lib/paraglide/messages';
	import { browser } from '$app/env';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { untrack } from 'svelte';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import { recipeService } from '$lib/services/recipe-service.svelte';
	import { foodService } from '$lib/services/food-service.svelte';
	import { consumeQuickAction } from '$lib/stores/command-palette.svelte';
	import { openLogFood } from '$lib/stores/log-food.svelte';
	import { isDismissed } from '$lib/stores/hints.svelte';
	import { filterRecipes } from '$lib/components/foods/foodFilters';
	import { perServing } from '$lib/utils/recipe-serving';

	type Sort = 'name' | 'recent' | 'calories';

	let packageExportOpen = $state(false);
	let packageImportOpen = $state(false);
	let editorOpen = $state(false);
	let editorRecipeId = $state<string | null>(null);
	let searchField = $state<HTMLInputElement | null>(null);

	let query = $state('');
	let sortBy = $state<Sort>('name');

	const recipesQuery = useLiveQuery(() => recipeService.allRecipes());
	const recipes = $derived(recipesQuery.value ?? []);

	const visibleRecipes = $derived(
		[...filterRecipes(recipes, query)].sort((a, b) => {
			if (sortBy === 'calories') return perServing(a).calories - perServing(b).calories;
			if (sortBy === 'recent') {
				const aTime = a.updatedAt ?? a.createdAt ?? '';
				const bTime = b.updatedAt ?? b.createdAt ?? '';
				return bTime.localeCompare(aTime);
			}
			return a.name.localeCompare(b.name);
		})
	);

	const sortOptions = $derived<{ value: Sort; label: string }[]>([
		{ value: 'name', label: m.recipes_sort_name() },
		{ value: 'recent', label: m.recipes_sort_recent() },
		{ value: 'calories', label: m.recipes_sort_calories() }
	]);
	const sortLabel = $derived(sortOptions.find((o) => o.value === sortBy)?.label ?? '');

	$effect(() => {
		if (browser) {
			recipeService.refresh();
			void foodService.refresh();
		}
	});

	const openEditor = (id: string | null) => {
		editorRecipeId = id;
		editorOpen = true;
	};

	// A recipe linked from a "where it's used" list opens straight into its editor.
	$effect(() => {
		if (!browser) return;
		const editId = page.url.searchParams.get('edit');
		if (!editId) return;
		untrack(() => openEditor(editId));
		goto('/recipes', { replace: true });
	});

	// "New recipe" from the command palette.
	$effect(() => {
		if (!consumeQuickAction(['new-recipe'])) return;
		untrack(() => openEditor(null));
	});
</script>

<svelte:head>
	<title>{m.recipes_title()} — {m.app_title()}</title>
</svelte:head>

<div class="flex flex-col gap-[22px]">
	<ScreenHeader title={m.recipes_title()}>
		{#snippet actions()}
			<DropdownMenu.Root>
				<DropdownMenu.Trigger>
					{#snippet child({ props })}
						<HeaderAction {...props} label={m.ledger_more_actions()} icon={Ellipsis} />
					{/snippet}
				</DropdownMenu.Trigger>
				<DropdownMenu.Content align="end" class="min-w-56">
					<DropdownMenu.Item onclick={() => (packageImportOpen = true)}>
						{m.food_package_import_recipes()}
					</DropdownMenu.Item>
					{#if recipes.length > 0}
						<DropdownMenu.Item onclick={() => (packageExportOpen = true)}>
							{m.food_package_share_recipes()}
						</DropdownMenu.Item>
					{/if}
				</DropdownMenu.Content>
			</DropdownMenu.Root>
			<HeaderAction
				label={m.recipes_new()}
				icon={Plus}
				tone="accent"
				onclick={() => openEditor(null)}
			/>
		{/snippet}
	</ScreenHeader>

	{#if !isDismissed('recipes')}
		<HintCard
			id="recipes"
			title={m.hint_recipes_title()}
			text={m.hint_recipes_body()}
			href="/help/recipes"
		/>
	{/if}

	{#if recipesQuery.loading && recipes.length === 0}
		<p class="type-label py-6 text-ink-secondary">{m.favorites_loading()}</p>
	{:else if recipes.length === 0}
		<EmptyState title={m.recipes_no_recipes()} message={m.recipes_new_description()}>
			{#snippet actions()}
				<Button onclick={() => openEditor(null)}>{m.recipes_new()}</Button>
				<Button variant="outline" onclick={() => (packageImportOpen = true)}>
					{m.food_package_import_recipes()}
				</Button>
			{/snippet}
		</EmptyState>
	{:else}
		<OutlinedField
			class="xl:max-w-[calc(50%-1.75rem)]"
			icon={Search}
			type="search"
			placeholder={m.recipes_search_placeholder()}
			label={m.recipes_search_placeholder()}
			bind:value={query}
			bind:ref={searchField}
		>
			{#snippet trailing()}
				{#if query}
					<button
						type="button"
						class="-mr-2 flex size-9 items-center justify-center rounded-md text-ink-secondary hover:text-ink"
						aria-label={m.ledger_clear_search()}
						onclick={() => {
							query = '';
							searchField?.focus();
						}}
					>
						<X class="size-4" />
					</button>
				{/if}
			{/snippet}
		</OutlinedField>

		<section class="flex flex-col" aria-labelledby="recipes-list-heading">
			<SectionHeader
				id="recipes-list-heading"
				title={m.recipes_title()}
				total={visibleRecipes.length}
			>
				{#snippet trailing()}
					<DropdownMenu.Root>
						<DropdownMenu.Trigger>
							{#snippet child({ props })}
								<button
									{...props}
									type="button"
									class="type-label -mr-1 flex h-9 items-center gap-1 rounded-md px-1 font-medium text-ink hover:bg-raised"
								>
									{m.ledger_day_sort_by({ option: sortLabel })}
									<ChevronDown class="size-4" />
								</button>
							{/snippet}
						</DropdownMenu.Trigger>
						<DropdownMenu.Content align="end" class="min-w-52">
							<DropdownMenu.RadioGroup
								value={sortBy}
								onValueChange={(v) => v && (sortBy = v as Sort)}
							>
								{#each sortOptions as option (option.value)}
									<DropdownMenu.RadioItem value={option.value}
										>{option.label}</DropdownMenu.RadioItem
									>
								{/each}
							</DropdownMenu.RadioGroup>
						</DropdownMenu.Content>
					</DropdownMenu.Root>
				{/snippet}
			</SectionHeader>
			{#if visibleRecipes.length === 0}
				<p
					class="type-label flex min-h-10 items-center border-b border-hairline text-ink-secondary"
				>
					{m.recipes_no_results()}
				</p>
			{:else}
				<ul class="grid xl:grid-cols-2 xl:gap-x-14">
					{#each visibleRecipes as recipe (recipe.id)}
						{@const per = perServing(recipe)}
						<li class="min-w-0">
							<PickRow
								name={recipe.name}
								macros={recipe.calories != null ? per : null}
								meta={recipe.calories == null
									? m.recipes_servings({ count: recipe.totalServings })
									: undefined}
								kcal={recipe.calories != null ? per.calories : null}
								href="/recipes/{recipe.id}"
								onAdd={() => openLogFood({ recipeId: recipe.id })}
								addLabel={m.ledger_day_log_item({ name: recipe.name })}
							>
								{#snippet badge()}
									{#if recipe.isFavorite}
										<Star
											class="size-3.5 shrink-0 text-ink-secondary"
											fill="currentColor"
											strokeWidth={1.6}
											aria-hidden="true"
										/>
										<span class="sr-only">{m.ledger_day_favorite()}</span>
									{/if}
								{/snippet}
							</PickRow>
						</li>
					{/each}
				</ul>
			{/if}
		</section>
	{/if}
</div>

<RecipeEditor bind:open={editorOpen} recipeId={editorRecipeId} />

<FoodPackageExportDialog bind:open={packageExportOpen} recipeIds={[]} recipesOnly />

<FoodPackageImportDialog bind:open={packageImportOpen} />
