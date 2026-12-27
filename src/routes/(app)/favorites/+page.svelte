<script lang="ts">
	import FavoriteMealPicker from '$lib/components/favorites/FavoriteMealPicker.svelte';
	import ServingsPicker from '$lib/components/favorites/ServingsPicker.svelte';
	import PickRow from '$lib/components/ledger/PickRow.svelte';
	import ScreenHeader from '$lib/components/ledger/ScreenHeader.svelte';
	import UnderlineTabs from '$lib/components/ledger/UnderlineTabs.svelte';
	import EmptyState from '$lib/components/ledger/EmptyState.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import { DEFAULT_MEAL_TYPES, mergeMealTypes, resolveMealTypeForMinute } from '$lib/utils/meals';
	import { mealLabel } from '$lib/utils/meal-label';
	import { today } from '$lib/utils/dates';
	import { perServing } from '$lib/utils/recipe-serving';
	import { api } from '$lib/api/client';
	import { toast } from 'svelte-sonner';
	import * as m from '$lib/paraglide/messages';
	import { browser } from '$app/env';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import { favoritesService } from '$lib/services/favorites-service.svelte';
	import { foodService } from '$lib/services/food-service.svelte';
	import { recipeService } from '$lib/services/recipe-service.svelte';
	import { entryService } from '$lib/services/entry-service.svelte';
	import * as Sentry from '@sentry/sveltekit';

	type FavoriteItem = {
		id: string;
		name: string;
		brand: string | null;
		imageUrl: string | null;
		/** Per serving. */
		calories: number;
		protein: number;
		carbs: number;
		fat: number;
		rating?: number | null;
		type: 'food' | 'recipe';
	};

	let tab = $state<'foods' | 'recipes'>('foods');
	let tapAction: 'instant' | 'picker' = $state('instant');
	let mealAssignmentMode: 'time_based' | 'ask_meal' = $state('time_based');
	let favoriteMealTimeframes: Array<{ mealType: string; startMinute: number; endMinute: number }> =
		$state([]);
	let mealOptions: string[] = $state([...DEFAULT_MEAL_TYPES]);

	let pickerOpen = $state(false);
	let pickerItem: FavoriteItem | null = $state(null);
	let mealPickerOpen = $state(false);
	let pendingLog: { item: FavoriteItem; servings: number } | null = $state(null);
	let prefsLoaded = $state(false);

	const favQuery = useLiveQuery(() => favoritesService.favorites());

	const foods = $derived<FavoriteItem[]>(
		(favQuery.value?.foods ?? [])
			.map((f) => ({
				id: f.id,
				name: f.name,
				brand: f.brand ?? null,
				imageUrl: f.imageUrl,
				calories: f.calories,
				protein: f.protein,
				carbs: f.carbs,
				fat: f.fat,
				rating: f.rating,
				type: 'food' as const
			}))
			.sort((a, b) => a.name.localeCompare(b.name))
	);

	// Recipes are cached with whole-recipe totals; a row shows and logs one serving.
	const recipes = $derived<FavoriteItem[]>(
		(favQuery.value?.recipes ?? [])
			.map((r) => {
				const per = perServing(r);
				return {
					id: r.id,
					name: r.name,
					brand: null,
					imageUrl: r.imageUrl,
					calories: per.calories,
					protein: per.protein,
					carbs: per.carbs,
					fat: per.fat,
					rating: r.rating,
					type: 'recipe' as const
				};
			})
			.sort((a, b) => a.name.localeCompare(b.name))
	);

	const loading = $derived(!favQuery.value && !prefsLoaded);
	const items = $derived(tab === 'foods' ? foods : recipes);

	$effect(() => {
		if (browser) {
			// The list reads the local mirror: make sure foods and recipes are in it
			// (a fresh device may not have opened either list yet).
			void Promise.all([foodService.refresh(), recipeService.refresh()]).then(() =>
				favoritesService.refresh()
			);
			loadPreferences();
		}
	});

	const loadPreferences = async () => {
		try {
			const [prefResult, mealTypesResult] = await Promise.all([
				api.GET('/api/preferences'),
				api.GET('/api/meal-types')
			]);
			if (prefResult.data) {
				tapAction = (prefResult.data.preferences?.favoriteTapAction ??
					'instant') as typeof tapAction;
				mealAssignmentMode = (prefResult.data.preferences?.favoriteMealAssignmentMode ??
					'time_based') as typeof mealAssignmentMode;
				favoriteMealTimeframes = prefResult.data.preferences?.favoriteMealTimeframes ?? [];
			}
			if (mealTypesResult.data) {
				mealOptions = mergeMealTypes(
					[...DEFAULT_MEAL_TYPES],
					(mealTypesResult.data.mealTypes ?? []).map((meal: { name: string }) => meal.name)
				);
			}
		} catch (err) {
			Sentry.captureException(err);
		} finally {
			prefsLoaded = true;
		}
	};

	const getConfiguredMeal = (): string | null => {
		if (mealAssignmentMode === 'ask_meal') return null;
		const now = new Date();
		const minuteOfDay = now.getHours() * 60 + now.getMinutes();
		return resolveMealTypeForMinute(minuteOfDay, favoriteMealTimeframes) ?? null;
	};

	const logEntry = async (item: FavoriteItem, servings = 1, mealType?: string) => {
		const meal = mealType;
		if (!meal) return;
		const base = { mealType: meal, servings, date: today() };
		const body =
			item.type === 'food' ? { ...base, foodId: item.id } : { ...base, recipeId: item.id };

		const result = await entryService.create(body);
		if (result.status === 'error') return;
		const entryId = result.status === 'applied' ? result.data?.entry?.id : undefined;

		toast.info(m.favorites_logged_toast({ name: item.name, meal: mealLabel(meal) }), {
			action: entryId
				? {
						label: m.favorites_undo(),
						onClick: () => entryService.delete(entryId)
					}
				: undefined,
			duration: 5000
		});
	};

	const continuePendingLog = () => {
		if (!pendingLog) return;
		const resolvedMeal = getConfiguredMeal();
		if (resolvedMeal) {
			void logEntry(pendingLog.item, pendingLog.servings, resolvedMeal);
			pendingLog = null;
			return;
		}
		mealPickerOpen = true;
	};

	const handleTap = (item: FavoriteItem) => {
		pendingLog = { item, servings: 1 };
		if (tapAction === 'picker') {
			pickerItem = item;
			pickerOpen = true;
			return;
		}

		continuePendingLog();
	};

	const handlePickerConfirm = (servings: number) => {
		if (pendingLog) {
			pendingLog = { ...pendingLog, servings };
		}
		pickerOpen = false;
		pickerItem = null;
		continuePendingLog();
	};

	const handleMealConfirm = (mealType: string) => {
		if (pendingLog) {
			void logEntry(pendingLog.item, pendingLog.servings, mealType);
		}
		mealPickerOpen = false;
		pendingLog = null;
	};

	const tabs = $derived([
		{ id: 'foods', label: m.favorites_foods_tab(), count: foods.length },
		{ id: 'recipes', label: m.favorites_recipes_tab(), count: recipes.length }
	]);
</script>

<svelte:head>
	<title>{m.favorites_title()} — {m.app_title()}</title>
</svelte:head>

<div class="flex flex-col gap-[22px]">
	<ScreenHeader title={m.favorites_title()} />

	{#if loading}
		<p class="type-label py-6 text-ink-secondary">{m.favorites_loading()}</p>
	{:else}
		<div class="flex flex-col">
			<UnderlineTabs
				{tabs}
				value={tab}
				onChange={(id) => (tab = id as typeof tab)}
				label={m.favorites_title()}
				idPrefix="favorites"
			/>
			<div role="tabpanel" id="favorites-panel-{tab}" aria-labelledby="favorites-tab-{tab}">
				{#if items.length === 0}
					<EmptyState
						title={tab === 'foods' ? m.favorites_empty() : m.favorites_empty_recipes()}
						message={m.ledger_day_favorites_hint()}
					>
						{#snippet actions()}
							<Button variant="outline" href={tab === 'foods' ? '/foods' : '/recipes'}>
								{tab === 'foods' ? m.favorites_browse_foods() : m.favorites_browse_recipes()}
							</Button>
						{/snippet}
					</EmptyState>
				{:else}
					<ul class="grid xl:grid-cols-2 xl:gap-x-14">
						{#each items as item (item.id)}
							<li class="min-w-0">
								<PickRow
									name={item.name}
									rating={item.rating}
									brand={item.brand}
									macros={item}
									calories={item.calories}
									href={item.type === 'food' ? `/foods/${item.id}` : `/recipes/${item.id}`}
									onAdd={() => handleTap(item)}
									addLabel={tapAction === 'picker'
										? m.ledger_day_log_item({ name: item.name })
										: m.ledger_add_one({ name: item.name })}
								/>
							</li>
						{/each}
					</ul>
				{/if}
			</div>
		</div>
	{/if}
</div>

<ServingsPicker
	bind:open={pickerOpen}
	itemName={pickerItem?.name ?? ''}
	onConfirm={handlePickerConfirm}
	onClose={() => {
		pickerOpen = false;
		pickerItem = null;
		pendingLog = null;
	}}
/>

<FavoriteMealPicker
	bind:open={mealPickerOpen}
	itemName={pendingLog?.item.name ?? ''}
	{mealOptions}
	onConfirm={handleMealConfirm}
	onClose={() => {
		mealPickerOpen = false;
		pendingLog = null;
	}}
/>
