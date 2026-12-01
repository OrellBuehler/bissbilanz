<script lang="ts">
	import RecipeSuggestionRow from '$lib/components/recipe-suggestions/RecipeSuggestionRow.svelte';
	import ServingsPicker from '$lib/components/favorites/ServingsPicker.svelte';
	import FavoriteMealPicker from '$lib/components/favorites/FavoriteMealPicker.svelte';
	import ScreenHeader from '$lib/components/ledger/ScreenHeader.svelte';
	import HeroNumber from '$lib/components/ledger/HeroNumber.svelte';
	import MacroColumns, { type MacroColumn } from '$lib/components/ledger/MacroColumns.svelte';
	import LedgerSection from '$lib/components/ledger/LedgerSection.svelte';
	import EmptyState from '$lib/components/ledger/EmptyState.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import { formatKcal, formatGrams } from '$lib/utils/number';
	import { mealLabel } from '$lib/utils/meal-label';
	import { DEFAULT_MEAL_TYPES, mergeMealTypes, resolveMealTypeForMinute } from '$lib/utils/meals';
	import { sumEntries, remainingBudget } from '$lib/utils/nutrition';
	import {
		suggestRecipes,
		perServingMacros,
		MIN_REMAINING_CALORIES,
		type RecipeSuggestion
	} from '$lib/analytics/recipe-suggestions';
	import { today } from '$lib/utils/dates';
	import { api } from '$lib/api/client';
	import { toast } from 'svelte-sonner';
	import { browser } from '$app/env';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import { recipeService } from '$lib/services/recipe-service.svelte';
	import { goalsService } from '$lib/services/goals-service.svelte';
	import { entryService } from '$lib/services/entry-service.svelte';
	import { preferencesService } from '$lib/services/preferences-service.svelte';
	import { mealTypeService } from '$lib/services/meal-type-service.svelte';
	import { dayPropertiesService } from '$lib/services/day-properties-service.svelte';
	import { adjustGoalsForActivity } from '$lib/utils/activity-goals';
	import * as m from '$lib/paraglide/messages';

	type DisplaySuggestion = RecipeSuggestion & {
		name: string;
		imageUrl: string | null;
		isFavorite: boolean;
	};

	const dateToday = today();

	const recipesQuery = useLiveQuery(() => recipeService.allRecipes(), []);
	const goalsQuery = useLiveQuery(() => goalsService.goals(), undefined);
	const entriesQuery = useLiveQuery(() => entryService.entriesByDate(dateToday), []);
	const prefsQuery = useLiveQuery(() => preferencesService.preferences(), undefined);
	const mealTypesQuery = useLiveQuery(() => mealTypeService.mealTypes(), []);
	const dayPropsQuery = useLiveQuery(() => dayPropertiesService.watch(dateToday), undefined);

	let pickerOpen = $state(false);
	let pickerItem: DisplaySuggestion | null = $state(null);
	let mealPickerOpen = $state(false);
	let pendingLog: { suggestion: DisplaySuggestion; servings: number } | null = $state(null);
	let prefsLoaded = $state(false);

	const recipes = $derived(recipesQuery.value ?? []);
	const totals = $derived(sumEntries(entriesQuery.value ?? []));
	const prefs = $derived(prefsQuery.value ?? null);
	const goals = $derived(
		adjustGoalsForActivity(goalsQuery.value ?? null, dayPropsQuery.value?.activityCalories, {
			enabled: prefs?.activityGoalAdjustment ?? false,
			creditPercent: prefs?.activityCreditPercent ?? 100
		})
	);
	const mealOptions = $derived(
		mergeMealTypes(
			[...DEFAULT_MEAL_TYPES],
			(mealTypesQuery.value ?? []).map((t) => t.name)
		)
	);

	const loading = $derived(
		recipesQuery.loading || goalsQuery.loading || entriesQuery.loading || !prefsLoaded
	);

	const remaining = $derived(goals ? remainingBudget(goals, totals) : null);
	const goalReached = $derived(remaining != null && remaining.calories < MIN_REMAINING_CALORIES);

	const candidates = $derived(
		recipes
			.filter((r) => r.calories != null && r.totalServings > 0)
			.map((r) => ({
				id: r.id,
				name: r.name,
				imageUrl: r.imageUrl,
				isFavorite: r.isFavorite,
				perServing: perServingMacros({
					totalServings: r.totalServings,
					calories: r.calories ?? 0,
					protein: r.protein ?? 0,
					carbs: r.carbs ?? 0,
					fat: r.fat ?? 0,
					fiber: r.fiber ?? 0
				})
			}))
	);

	const suggestions = $derived<DisplaySuggestion[]>(
		remaining
			? suggestRecipes(remaining, candidates).map((s) => {
					const meta = candidates.find((c) => c.id === s.id);
					return {
						...s,
						name: meta?.name ?? '',
						imageUrl: meta?.imageUrl ?? null,
						isFavorite: meta?.isFavorite ?? false
					};
				})
			: []
	);

	// What is left of today's goals: never below zero, like the mobile apps.
	const remainingColumns = $derived<MacroColumn[]>(
		remaining
			? (
					[
						['protein', m.macro_protein(), remaining.protein],
						['carbs', m.macro_carbs(), remaining.carbs],
						['fat', m.macro_fat(), remaining.fat]
					] as const
				).map(([key, label, value]) => ({
					key,
					label,
					value: formatGrams(Math.max(0, value)),
					suffix: ' g'
				}))
			: []
	);

	$effect(() => {
		if (browser) {
			recipeService.refresh();
			goalsService.refresh();
			entryService.refresh(dateToday);
			mealTypeService.refresh();
			dayPropertiesService.refresh(dateToday);
			loadPreferences();
		}
	});

	const loadPreferences = async () => {
		await preferencesService.refresh();
		prefsLoaded = true;
	};

	const getConfiguredMeal = (): string | null => {
		if ((prefs?.favoriteMealAssignmentMode ?? 'time_based') === 'ask_meal') return null;
		const now = new Date();
		const minuteOfDay = now.getHours() * 60 + now.getMinutes();
		return resolveMealTypeForMinute(minuteOfDay, prefs?.favoriteMealTimeframes ?? []) ?? null;
	};

	const logEntry = async (suggestion: DisplaySuggestion, servings: number, mealType: string) => {
		const { data, error } = await api.POST('/api/entries', {
			body: { recipeId: suggestion.id, mealType, servings, date: dateToday }
		});

		if (error) return;

		toast.info(m.favorites_logged_toast({ name: suggestion.name, meal: mealLabel(mealType) }), {
			action: data?.entry
				? {
						label: m.favorites_undo(),
						onClick: async () => {
							await api.DELETE('/api/entries/{id}', {
								params: { path: { id: data.entry.id } }
							});
							entryService.refresh(dateToday);
						}
					}
				: undefined,
			duration: 5000
		});

		entryService.refresh(dateToday);
	};

	const continuePendingLog = () => {
		if (!pendingLog) return;
		const resolvedMeal = getConfiguredMeal();
		if (resolvedMeal) {
			void logEntry(pendingLog.suggestion, pendingLog.servings, resolvedMeal);
			pendingLog = null;
			return;
		}

		mealPickerOpen = true;
	};

	const handleTap = (suggestion: DisplaySuggestion) => {
		pendingLog = { suggestion, servings: suggestion.servings };
		pickerItem = suggestion;
		pickerOpen = true;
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
			void logEntry(pendingLog.suggestion, pendingLog.servings, mealType);
		}
		mealPickerOpen = false;
		pendingLog = null;
	};
</script>

<svelte:head>
	<title>{m.nav_recipe_suggestions()} — {m.app_title()}</title>
</svelte:head>

<div class="flex flex-col gap-[22px]">
	<ScreenHeader
		eyebrow={m.dashboard_recipe_suggestions_title()}
		title={m.nav_recipe_suggestions()}
	/>

	{#if loading}
		<p class="type-label py-6 text-ink-secondary">{m.favorites_loading()}</p>
	{:else if !goals}
		<EmptyState title={m.recipe_suggestions_no_goals_desc()}>
			{#snippet actions()}
				<Button variant="outline" href="/goals">{m.recipe_suggestions_set_goals()}</Button>
			{/snippet}
		</EmptyState>
	{:else}
		<div class="grid gap-x-14 gap-y-[22px] lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
			<section class="flex min-w-0 flex-col gap-[22px]" aria-labelledby="remaining-heading">
				<div class="flex flex-col gap-2">
					<h2 id="remaining-heading" class="type-eyebrow text-ink-secondary">
						{m.recipe_suggestions_remaining_title()}
					</h2>
					<HeroNumber
						value={formatKcal(Math.max(0, remaining?.calories ?? 0))}
						unit={m.ledger_kcal()}
						size="figure"
					/>
				</div>
				<MacroColumns columns={remainingColumns} />
			</section>

			<div class="min-w-0">
				{#if recipes.length === 0}
					<EmptyState title={m.recipe_suggestions_no_recipes_desc()}>
						{#snippet actions()}
							<Button variant="outline" href="/recipes">{m.favorites_browse_recipes()}</Button>
						{/snippet}
					</EmptyState>
				{:else if goalReached}
					<EmptyState
						title={m.recipe_suggestions_goal_reached_title()}
						message={m.recipe_suggestions_goal_reached_desc()}
					/>
				{:else if suggestions.length === 0}
					<EmptyState title={m.recipe_suggestions_no_fit_desc()} />
				{:else}
					<LedgerSection title={m.ledger_day_suggestions()} id="recipe-suggestions">
						{#each suggestions as suggestion (suggestion.id)}
							<RecipeSuggestionRow
								name={suggestion.name}
								isFavorite={suggestion.isFavorite}
								servings={suggestion.servings}
								macros={suggestion.macros}
								fit={suggestion.fit}
								onTap={() => handleTap(suggestion)}
							/>
						{/each}
					</LedgerSection>
				{/if}
			</div>
		</div>
	{/if}
</div>

<ServingsPicker
	bind:open={pickerOpen}
	itemName={pickerItem?.name ?? ''}
	initialServings={pickerItem?.servings ?? 1}
	onConfirm={handlePickerConfirm}
	onClose={() => {
		pickerOpen = false;
		pickerItem = null;
		pendingLog = null;
	}}
/>

<FavoriteMealPicker
	bind:open={mealPickerOpen}
	itemName={pendingLog?.suggestion.name ?? ''}
	{mealOptions}
	onConfirm={handleMealConfirm}
	onClose={() => {
		mealPickerOpen = false;
		pendingLog = null;
	}}
/>
