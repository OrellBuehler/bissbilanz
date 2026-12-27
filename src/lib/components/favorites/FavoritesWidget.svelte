<script lang="ts">
	import FavoriteMealPicker from '$lib/components/favorites/FavoriteMealPicker.svelte';
	import ServingsPicker from '$lib/components/favorites/ServingsPicker.svelte';
	import PickRow from '$lib/components/ledger/PickRow.svelte';
	import DashboardCard from '$lib/components/dashboard/DashboardCard.svelte';
	import SectionAction from '$lib/components/ledger/SectionAction.svelte';
	import { mealLabel } from '$lib/utils/meal-label';
	import { DEFAULT_MEAL_TYPES, mergeMealTypes, resolveMealTypeForMinute } from '$lib/utils/meals';
	import { today } from '$lib/utils/dates';
	import { api } from '$lib/api/client';
	import { entryService } from '$lib/services/entry-service.svelte';
	import { toast } from 'svelte-sonner';
	import { onMount } from 'svelte';
	import * as Sentry from '@sentry/sveltekit';
	import * as m from '$lib/paraglide/messages';

	type FavoriteItem = {
		id: string;
		name: string;
		imageUrl: string | null;
		calories: number;
		protein: number;
		carbs: number;
		fat: number;
		rating?: number | null;
		type: 'food' | 'recipe';
		logCount: number;
		brand?: string | null;
		totalServings?: number;
	};

	type Props = {
		onEntryLogged: () => void;
		favoriteTapAction?: 'instant' | 'picker';
		favoriteMealAssignmentMode?: 'time_based' | 'ask_meal';
		favoriteMealTimeframes?: Array<{
			mealType: string;
			startMinute: number;
			endMinute: number;
		}>;
	};

	let {
		onEntryLogged,
		favoriteTapAction = 'instant',
		favoriteMealAssignmentMode = 'time_based',
		favoriteMealTimeframes = []
	}: Props = $props();

	let items: FavoriteItem[] = $state([]);
	let pickerOpen = $state(false);
	let pickerItem: FavoriteItem | null = $state(null);
	let mealPickerOpen = $state(false);
	let mealOptions: string[] = $state([...DEFAULT_MEAL_TYPES]);
	let pendingLog: { item: FavoriteItem; servings: number } | null = $state(null);

	const loadFavorites = async () => {
		try {
			const { data } = await api.GET('/api/favorites');
			if (!data) return;
			// Recipes come with whole-recipe totals; a row shows and logs one serving.
			const recipes = (data.recipes ?? []).map((r) => {
				const n = r.totalServings > 0 ? r.totalServings : 1;
				return {
					...r,
					calories: r.calories / n,
					protein: r.protein / n,
					carbs: r.carbs / n,
					fat: r.fat / n
				};
			});
			const allItems: FavoriteItem[] = [...(data.foods ?? []), ...recipes];
			allItems.sort((a, b) => b.logCount - a.logCount);
			items = allItems.slice(0, 5);
		} catch (err) {
			Sentry.captureException(err, { extra: { context: 'load favorites' } });
		}
	};

	const loadMealOptions = async () => {
		try {
			const { data } = await api.GET('/api/meal-types');
			if (!data) return;
			mealOptions = mergeMealTypes(
				[...DEFAULT_MEAL_TYPES],
				(data.mealTypes ?? []).map((meal: { name: string }) => meal.name)
			);
		} catch (err) {
			Sentry.captureException(err, { extra: { context: 'load meal options' } });
			mealOptions = [...DEFAULT_MEAL_TYPES];
		}
	};

	const getConfiguredMeal = (): string | null => {
		if (favoriteMealAssignmentMode === 'ask_meal') return null;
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
						onClick: async () => {
							await entryService.delete(entryId);
							onEntryLogged();
						}
					}
				: undefined,
			duration: 5000
		});

		onEntryLogged();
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
		if (favoriteTapAction === 'picker') {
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

	onMount(() => {
		loadFavorites();
		loadMealOptions();
	});
</script>

{#if items.length > 0}
	<DashboardCard title={m.favorites_title()} contentClass="pt-0">
		{#snippet headerRight()}
			<SectionAction label={m.recipe_suggestions_see_all()} href="/favorites">
				{m.recipe_suggestions_see_all()}
			</SectionAction>
		{/snippet}
		<ul class="flex flex-col">
			{#each items as item (item.id)}
				<li>
					<PickRow
						name={item.name}
						rating={item.rating}
						brand={item.brand}
						macros={item}
						calories={item.calories}
						href={item.type === 'food' ? `/foods/${item.id}` : `/recipes/${item.id}`}
						onAdd={() => handleTap(item)}
						addLabel={favoriteTapAction === 'picker'
							? m.ledger_day_log_item({ name: item.name })
							: m.ledger_add_one({ name: item.name })}
					/>
				</li>
			{/each}
		</ul>
	</DashboardCard>
{/if}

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
