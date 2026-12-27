<script lang="ts">
	import * as Sentry from '@sentry/sveltekit';
	import { liveQuery } from 'dexie';
	import { goto } from '$lib/i18n';
	import { dev } from '$app/env';
	import { untrack } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { parseDate, type DateValue } from '@internationalized/date';
	import Search from '@lucide/svelte/icons/search';
	import ScanBarcode from '@lucide/svelte/icons/scan-barcode';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import Ellipsis from '@lucide/svelte/icons/ellipsis';
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import { ResponsiveModal } from '$lib/components/ui/responsive-modal/index.js';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu/index.js';
	import { Calendar } from '$lib/components/ui/calendar/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import OutlinedField from '$lib/components/ledger/OutlinedField.svelte';
	import UnderlineTabs from '$lib/components/ledger/UnderlineTabs.svelte';
	import SectionHeader from '$lib/components/ledger/SectionHeader.svelte';
	import LedgerSection from '$lib/components/ledger/LedgerSection.svelte';
	import PickRow from '$lib/components/ledger/PickRow.svelte';
	import HeaderAction from '$lib/components/ledger/HeaderAction.svelte';
	import HeaderTextAction from '$lib/components/ledger/HeaderTextAction.svelte';
	import EmptyState from '$lib/components/ledger/EmptyState.svelte';
	import NumText from '$lib/components/ledger/NumText.svelte';
	import LogFoodItemRow from './log-food/LogFoodItemRow.svelte';
	import QuickFoodEntry, { type QuickLogPayload } from './QuickFoodEntry.svelte';
	import BarcodeScanModal from '$lib/components/barcode/BarcodeScanModal.svelte';
	import AiTaskCaptureModal from '$lib/components/ai-tasks/AiTaskCaptureModal.svelte';
	import FoodEditDialog from '$lib/components/foods/FoodEditDialog.svelte';
	import {
		amountLabel,
		entryRequest,
		externalGroups,
		foodItem,
		recipeItem,
		swissItem,
		type LogFoodItem
	} from './log-food/items';
	import {
		fitAdd,
		fitCaption,
		fitItem,
		fitSuggestions,
		type FitSuggestion
	} from './log-food/suggestions';
	import { budgetHistoryStart } from '$lib/utils/budget-suggestions';
	import { logFood, openLogFood } from '$lib/stores/log-food.svelte';
	import { requestQuickAction } from '$lib/stores/command-palette.svelte';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import { foodService, type SwissFoodProduct } from '$lib/services/food-service.svelte';
	import {
		NO_OFF_ANSWER,
		OFF_SEARCH_PAUSE_MS,
		askOff,
		offSearchTerm
	} from '$lib/services/off-search';
	import { recipeService } from '$lib/services/recipe-service.svelte';
	import { entryService } from '$lib/services/entry-service.svelte';
	import { goalsService } from '$lib/services/goals-service.svelte';
	import { preferencesService } from '$lib/services/preferences-service.svelte';
	import { dayPropertiesService } from '$lib/services/day-properties-service.svelte';
	import { refreshLogFoodDay, remainingKcalForDay } from './log-food/day';
	import { Input } from '$lib/components/ui/input/index.js';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import { mealPlanService } from '$lib/services/meal-plan-service.svelte';
	import { LEFTOVER_DAYS, openLeftovers } from '$lib/meal-plan/plan';
	import type { PlannedMealDraft } from '$lib/meal-plan/types';
	import { mealShortLabel } from '$lib/utils/meal-plan-view';
	import { planDayLabel, shortWeekday } from '$lib/utils/ledger-dates';
	import { formatServings } from '$lib/utils/number';
	import { shiftDate } from '$lib/utils/dates';
	import type { DexiePlannedMeal } from '$lib/db/types';
	import { mealTypeService } from '$lib/services/meal-type-service.svelte';
	import { filterRecipes } from '$lib/components/foods/foodFilters';
	import { api } from '$lib/api/client';
	import { DEFAULT_MEAL_TYPES, getCurrentMealByTime, orderMealTypes } from '$lib/utils/meals';
	import { today, currentTime24h, timeToIsoString } from '$lib/utils/dates';
	import { formatKcal } from '$lib/utils/number';
	import { headerDayLabel } from '$lib/utils/ledger-dates';
	import { mealLabel } from '$lib/utils/meal-label';
	import type { DexieFood, DexieRecipe, DexieFoodEntry } from '$lib/db/types';
	import * as m from '$lib/paraglide/messages';
	import { getLocale } from '$lib/paraglide/runtime';

	type Tab = 'recent' | 'favorites' | 'all' | 'recipes';
	type CatalogHit = { id: string; name: string; brand: string | null; source: string };

	// ── Request ────────────────────────────────────────────────────────
	let mealType = $state(getCurrentMealByTime());
	let date = $state(today());
	let view = $state<'list' | 'quick' | 'note'>('list');
	// Plan mode (see LogFoodRequest.plan).
	let planning = $state(false);
	let swapId = $state<string | null>(null);
	let people = $state(1);
	let quickName = $state('');
	let plannedMealId = $state<string | null>(null);
	let note = $state('');
	// A second tap while a meal is being planned would plan it twice.
	let planSaving = $state(false);
	let tab = $state<Tab>('recent');
	let query = $state('');
	let dayPickerOpen = $state(false);
	let scanOpen = $state(false);
	let aiCaptureOpen = $state(false);
	let editFoodId = $state<string | null>(null);
	let searchField = $state<HTMLInputElement | null>(null);

	// The item opened in place (stepper + Add), and items pinned above the list
	// because the sheet was opened for them (a scan, "log this food").
	let expandedKey = $state<string | null>(null);
	let servings = $state(1);
	let pinned = $state<LogFoodItem | null>(null);
	let busyKey = $state<string | null>(null);

	let handledSeq = 0;
	$effect(() => {
		const seq = logFood.seq;
		if (seq === handledSeq) return;
		handledSeq = seq;
		untrack(() => applyRequest());
	});

	function applyRequest() {
		const request = logFood.request;
		mealType = request.mealType ?? getCurrentMealByTime();
		date = request.date ?? today();
		view = request.quick ? 'quick' : 'list';
		planning = request.plan ?? false;
		swapId = request.swapId ?? null;
		quickName = request.quickName ?? '';
		plannedMealId = request.plannedMealId ?? null;
		note = '';
		planSaving = false;
		people = 1;
		dayPickerOpen = false;
		expandedKey = null;
		pinned = null;
		if (request.scan) {
			startScan(false);
			return;
		}
		if (request.foodId) void pinFood(request.foodId);
		else if (request.recipeId) pinRecipe(request.recipeId);
		else {
			query = '';
			tab = 'recent';
		}
		void loadRecent();
		void goalsService.refresh();
		refreshLogFoodDay(date);
		if (planning) refreshPlan(date);
		mealTypeService.refresh();
	}

	async function pinFood(foodId: string) {
		let [food] = await foodService.getFoodsByIds([foodId]);
		if (!food) {
			await foodService.refreshById(foodId);
			[food] = await foodService.getFoodsByIds([foodId]);
		}
		if (!food) return;
		pin(foodItem(food));
	}

	/** The lists follow the local mirror; the pinned row is a copy and is read again. */
	async function onFoodEdited(foodId: string) {
		await foodService.refreshById(foodId);
		const [food] = await foodService.getFoodsByIds([foodId]);
		if (food && pinned?.kind === 'food' && pinned.id === foodId) {
			pinned = foodItem(food, pinned.lastServings);
		}
	}

	function pinRecipe(recipeId: string) {
		const recipe = recipes.find((r) => r.id === recipeId);
		if (recipe) pin(recipeItem(recipe));
		else pendingRecipeId = recipeId;
	}

	// The recipe list can arrive after the sheet opens.
	let pendingRecipeId = $state<string | null>(null);
	$effect(() => {
		const wanted = pendingRecipeId;
		if (!wanted) return;
		const recipe = recipes.find((r) => r.id === wanted);
		if (!recipe) return;
		pendingRecipeId = null;
		pin(recipeItem(recipe));
	});

	function pin(item: LogFoodItem) {
		pinned = item;
		expandedKey = item.key;
		servings = item.lastServings ?? 1;
		people = 1;
	}

	// ── Plan mode ──────────────────────────────────────────────────────
	// Leftovers come from the days before, and are used up by meals after them.
	const planSpan = (day: string) => [shiftDate(day, -LEFTOVER_DAYS), shiftDate(day, 7)] as const;

	function refreshPlan(day: string) {
		void mealPlanService.refresh(...planSpan(day));
	}

	const planQuery = useLiveQuery(
		() =>
			logFood.open && planning
				? mealPlanService.planned(...planSpan(date))
				: liveQuery(async (): Promise<DexiePlannedMeal[]> => []),
		[] as DexiePlannedMeal[]
	);

	const leftovers = $derived(
		planning && !swapId && !query.trim()
			? openLeftovers(planQuery.value, date).flatMap((leftover) => {
					const cook = planQuery.value.find((meal) => meal.id === leftover.mealId);
					return cook ? [{ cook, rest: leftover.servings }] : [];
				})
			: []
	);

	async function savePlanned(source: Partial<PlannedMealDraft>, name: string) {
		if (planSaving) return;
		planSaving = true;
		const meal: PlannedMealDraft = {
			id: crypto.randomUUID(),
			date,
			mealType,
			foodId: null,
			recipeId: null,
			servings: 1,
			people: 1,
			cookedServings: null,
			leftoverOfId: null,
			quickName: null,
			quickCalories: null,
			quickProtein: null,
			quickCarbs: null,
			quickFat: null,
			quickFiber: null,
			...source
		};
		try {
			if (swapId) {
				const { id: _id, people: _people, ...patch } = meal;
				const sourceOf = source.foodId
					? { foodId: source.foodId }
					: source.recipeId
						? { recipeId: source.recipeId }
						: {
								quickName: patch.quickName,
								quickCalories: patch.quickCalories,
								quickProtein: patch.quickProtein,
								quickCarbs: patch.quickCarbs,
								quickFat: patch.quickFat,
								quickFiber: patch.quickFiber
							};
				const result = await mealPlanService.update(swapId, {
					...sourceOf,
					date,
					mealType,
					servings: meal.servings,
					cookedServings: null,
					leftoverOfId: null
				});
				// The service has said why.
				if (result.status === 'error') {
					planSaving = false;
					return;
				}
				toast.success(m.mealplan_swapped({ name }));
			} else {
				const result = await mealPlanService.create(meal);
				if (result.status === 'error') {
					planSaving = false;
					return;
				}
				toast.success(m.mealplan_added({ name }));
			}
			logFood.open = false;
		} catch (err) {
			planSaving = false;
			Sentry.captureException(err, { extra: { context: 'LogFoodSheet.savePlanned' } });
			toast.error(m.mealplan_add_failed({ name }));
		}
	}

	function planLeftover(cook: DexiePlannedMeal, rest: number) {
		return savePlanned(
			{
				foodId: cook.foodId,
				recipeId: cook.recipeId,
				quickName: cook.quickName,
				quickCalories: cook.quickCalories,
				quickProtein: cook.quickProtein,
				quickCarbs: cook.quickCarbs,
				quickFat: cook.quickFat,
				quickFiber: cook.quickFiber,
				leftoverOfId: cook.id,
				servings: Math.min(1, rest)
			},
			cook.name
		);
	}

	function planNote() {
		const name = note.trim();
		if (name) void savePlanned({ quickName: name }, name);
	}

	function planQuick(payload: QuickLogPayload) {
		const name = payload.quickName ?? m.mealplan_eating_out();
		void savePlanned(
			{
				quickName: name,
				quickCalories: payload.quickCalories,
				quickProtein: payload.quickProtein ?? null,
				quickCarbs: payload.quickCarbs ?? null,
				quickFat: payload.quickFat ?? null,
				quickFiber: payload.quickFiber ?? null
			},
			name
		);
	}

	function pickDay(day: string) {
		date = day;
		dayPickerOpen = false;
		refreshLogFoodDay(date);
		if (planning) refreshPlan(date);
	}

	// ── Data ───────────────────────────────────────────────────────────
	const recipesQuery = useLiveQuery(() => recipeService.allRecipes(), [] as DexieRecipe[]);
	const recipes = $derived(recipesQuery.value);

	const favoritesQuery = useLiveQuery(() => foodService.favorites(), [] as DexieFood[]);
	const searchQuery = useLiveQuery(
		() => foodService.search(tab === 'all' ? query : '', { limit: 100 }),
		[] as DexieFood[]
	);

	let recentFoods = $state<Array<{ id: string; name: string; lastServings?: number }>>([]);
	let recentLoaded = $state(false);
	const recentMirror = useLiveQuery(
		() => foodService.foodsByIds(recentFoods.map((f) => f.id)),
		[] as DexieFood[]
	);

	async function loadRecent() {
		try {
			const { data } = await api.GET('/api/foods/recent');
			if (data) recentFoods = data.foods ?? [];
		} catch (err) {
			if (dev) console.warn('Failed to load recent foods:', err);
			if (navigator.onLine)
				Sentry.captureException(err, { extra: { context: 'LogFoodSheet.loadRecent' } });
		} finally {
			recentLoaded = true;
		}
	}

	const goalsQuery = useLiveQuery(() => goalsService.goals(), undefined);
	const entriesQuery = useLiveQuery(() => entryService.entriesByDate(date), [] as DexieFoodEntry[]);
	const prefsQuery = useLiveQuery(() => preferencesService.preferences(), undefined);
	const customMealsQuery = useLiveQuery(() => mealTypeService.mealTypes(), []);

	const dayPropsQuery = useLiveQuery(() => dayPropertiesService.watch(date), undefined);

	const remainingKcal = $derived(
		planning
			? null
			: remainingKcalForDay(
					goalsQuery.value?.calorieGoal,
					dayPropsQuery.value?.activityCalories,
					prefsQuery.value,
					entriesQuery.value
				)
	);

	// What the user logged lately, on this device: the usual amounts and how
	// often, for the "Fits what's left" group. Read only while the sheet is
	// open on today, and from the day it opens on.
	const historyQuery = useLiveQuery(() => {
		const day = today();
		return logFood.open && date === day
			? entryService.entriesBetween(budgetHistoryStart(day), day)
			: liveQuery(async (): Promise<DexieFoodEntry[]> => []);
	}, [] as DexieFoodEntry[]);
	const historyFoodsQuery = useLiveQuery(
		() =>
			foodService.foodsByIds([
				...new Set(historyQuery.value.flatMap((entry) => (entry.foodId ? [entry.foodId] : [])))
			]),
		[] as DexieFood[]
	);

	const mealOptions = $derived(
		orderMealTypes(
			[...DEFAULT_MEAL_TYPES, ...customMealsQuery.value.map((mt: { name: string }) => mt.name)],
			prefsQuery.value?.mealOrder
		)
	);

	// ── Online search (the Swiss Food Composition Database; the catalog,
	// then Open Food Facts when sparse and typing has rested) ─────────
	let swissResults = $state<SwissFoodProduct[]>([]);
	let swissLoading = $state(false);
	let catalogResults = $state<CatalogHit[]>([]);
	let offAnswer = $state.raw(NO_OFF_ANSWER);
	let onlineLoading = $state(false);
	let searchTimer: ReturnType<typeof setTimeout> | undefined;
	let searchRun = 0;
	const OFF_FALLBACK_THRESHOLD = 5;

	$effect(() => {
		const term = query.trim();
		const active = logFood.open && tab === 'all';
		const run = ++searchRun;
		clearTimeout(searchTimer);
		if (!active || term.length < 2) {
			swissResults = [];
			catalogResults = [];
			offAnswer = NO_OFF_ANSWER;
			swissLoading = false;
			onlineLoading = false;
			return;
		}
		onlineLoading = true;
		const typedAt = Date.now();
		searchTimer = setTimeout(() => {
			swissLoading = true;
			void untrack(() => runSwissSearch(term, run));
			void untrack(() => runOnlineSearch(term, run, typedAt));
		}, 300);
	});

	async function runSwissSearch(term: string, run: number) {
		try {
			const { data } = await foodService.searchSwiss(term, getLocale());
			if (run === searchRun) swissResults = data?.results ?? [];
		} catch (err) {
			if (navigator.onLine)
				Sentry.captureException(err, { extra: { context: 'LogFoodSheet.swissSearch' } });
			if (run === searchRun) swissResults = [];
		} finally {
			if (run === searchRun) swissLoading = false;
		}
	}

	async function runOnlineSearch(term: string, run: number, typedAt: number) {
		try {
			const { data } = await api.GET('/api/catalog/search', { params: { query: { q: term } } });
			if (run === searchRun) catalogResults = (data?.results ?? []) as CatalogHit[];
		} catch (err) {
			if (navigator.onLine)
				Sentry.captureException(err, { extra: { context: 'LogFoodSheet.catalogSearch' } });
			if (run === searchRun) catalogResults = [];
		}
		if (run !== searchRun) return;
		const sparse = searchQuery.value.length + catalogResults.length < OFF_FALLBACK_THRESHOLD;
		const offTerm = sparse ? offSearchTerm(term, navigator.onLine) : null;
		if (offTerm === null) {
			offAnswer = NO_OFF_ANSWER;
			onlineLoading = false;
			return;
		}
		const rest = typedAt + OFF_SEARCH_PAUSE_MS - Date.now();
		if (rest > 0) await new Promise((resolve) => setTimeout(resolve, rest));
		if (run !== searchRun) return;
		const answer = await askOff(offTerm, 'LogFoodSheet.offSearch');
		if (run !== searchRun) return;
		offAnswer = answer;
		onlineLoading = false;
	}

	// ── Rows per tab ───────────────────────────────────────────────────
	const recentItems = $derived.by(() => {
		const byId = new Map(recentMirror.value.map((f) => [f.id, f]));
		return recentFoods
			.map((r) => {
				const food = byId.get(r.id);
				return food ? foodItem(food, r.lastServings) : null;
			})
			.filter((item): item is LogFoodItem => item !== null);
	});

	const favoriteItems = $derived([
		...favoritesQuery.value.map((f) => foodItem(f)),
		...recipes.filter((r) => r.isFavorite).map(recipeItem)
	]);

	const matchesQuery = (item: LogFoodItem) =>
		!query.trim() || item.name.toLowerCase().includes(query.trim().toLowerCase());

	const listItems = $derived.by((): LogFoodItem[] => {
		if (tab === 'recent') return recentItems.filter(matchesQuery);
		if (tab === 'favorites') return favoriteItems.filter(matchesQuery);
		if (tab === 'recipes') return filterRecipes(recipes, query).map(recipeItem);
		return searchQuery.value.map((f) => foodItem(f));
	});

	// With a query, All foods also lists the recipes that match, as on mobile.
	const recipeMatches = $derived(
		tab === 'all' && query.trim() ? filterRecipes(recipes, query).map(recipeItem) : []
	);

	const externalItems = $derived.by(() => {
		if (tab !== 'all') return { swiss: [], online: [] };
		return externalGroups(listItems, swissResults.map(swissItem), [
			...catalogResults.map((hit) => ({
				key: `catalog:${hit.id}`,
				kind: 'catalog' as const,
				id: hit.id,
				name: hit.name,
				brand: hit.brand,
				calories: null,
				protein: null,
				carbs: null,
				fat: null,
				fiber: null,
				servingSize: null,
				servingUnit: null,
				source: m.catalog_source_badge({ source: hit.source })
			})),
			...offAnswer.results.map((hit) => ({
				key: `off:${hit.barcode}`,
				kind: 'off' as const,
				id: hit.barcode,
				name: hit.name,
				brand: hit.brand,
				calories: null,
				protein: null,
				carbs: null,
				fat: null,
				fiber: null,
				servingSize: null,
				servingUnit: null,
				source: m.add_food_off_badge()
			}))
		]);
	});
	const swissItems = $derived(externalItems.swiss);
	const onlineItems = $derived(externalItems.online);
	const swissSourceUrl = $derived(swissResults[0]?.sourceUrl);

	const visible = (items: LogFoodItem[]) =>
		pinned ? items.filter((item) => item.key !== pinned?.key) : items;

	const nothingFound = $derived(
		tab === 'all' &&
			query.trim() !== '' &&
			!pinned &&
			!onlineLoading &&
			!swissLoading &&
			visible(listItems).length === 0 &&
			recipeMatches.length === 0 &&
			swissItems.length === 0 &&
			onlineItems.length === 0
	);

	const historyItems = $derived.by((): LogFoodItem[] => {
		const recipeIds = new Set(
			historyQuery.value.flatMap((entry) => (entry.recipeId ? [entry.recipeId] : []))
		);
		return [
			...historyFoodsQuery.value.map((food) => foodItem(food)),
			...recipes.filter((recipe) => recipeIds.has(recipe.id)).map(recipeItem)
		];
	});

	// Today's suggestions sit above the recents, out of the way of a search or
	// a food the sheet was opened for.
	const fits = $derived(
		!planning && tab === 'recent' && !query.trim() && !pinned
			? fitSuggestions({
					date,
					today: today(),
					goals: goalsQuery.value,
					activityCalories: dayPropsQuery.value?.activityCalories,
					preferences: prefsQuery.value,
					dayEntries: entriesQuery.value,
					mealType,
					items: [...recentItems, ...favoriteItems, ...historyItems],
					history: historyQuery.value
				})
			: []
	);

	// ── Actions ────────────────────────────────────────────────────────
	/** Online hits become foods first; returns the item to log or expand. */
	async function resolve(item: LogFoodItem): Promise<LogFoodItem | null> {
		if (item.kind === 'food' || item.kind === 'recipe') return item;
		const food =
			item.kind === 'swiss'
				? await foodService.saveFromSwiss(item.id, getLocale())
				: item.kind === 'catalog'
					? await foodService.saveFromCatalog(item.id)
					: await foodService.saveFromOFF(item.id);
		if (!food) {
			toast.error(
				item.kind === 'swiss'
					? m.add_food_swiss_add_failed()
					: item.kind === 'catalog'
						? m.add_food_catalog_add_failed()
						: m.add_food_off_add_failed()
			);
			return null;
		}
		return foodItem(food as DexieFood);
	}

	async function toggle(item: LogFoodItem) {
		if (expandedKey === item.key) {
			expandedKey = null;
			return;
		}
		if (item.kind === 'catalog' || item.kind === 'off') {
			busyKey = item.key;
			const resolved = await resolve(item);
			busyKey = null;
			if (resolved) pin(resolved);
			return;
		}
		expandedKey = item.key;
		servings = item.lastServings ?? 1;
		people = 1;
	}

	async function log(item: LogFoodItem, amount: number, forPeople = 1) {
		busyKey = item.key;
		try {
			const resolved = await resolve(item);
			if (!resolved) return;
			if (planning) {
				await savePlanned(
					resolved.kind === 'recipe'
						? { recipeId: resolved.id, servings: amount, people: forPeople }
						: { foodId: resolved.id, servings: amount, people: forPeople },
					resolved.name
				);
				return;
			}
			await entryService.create(
				entryRequest(resolved, {
					mealType,
					date,
					servings: amount,
					eatenAt: timeToIsoString(currentTime24h(), date) ?? undefined
				})
			);
			toast.success(m.ledger_logged({ name: resolved.name, meal: mealLabel(mealType) }));
			if (expandedKey === item.key || expandedKey === resolved.key) expandedKey = null;
			if (pinned && (pinned.key === item.key || pinned.key === resolved.key)) pinned = null;
		} catch (err) {
			Sentry.captureException(err, { extra: { context: 'LogFoodSheet.log', key: item.key } });
			toast.error(m.ledger_log_failed({ name: item.name }));
		} finally {
			busyKey = null;
		}
	}

	function logFit(fit: FitSuggestion) {
		const add = fitAdd(fit);
		return log(add.item, add.servings);
	}

	async function logQuick(payload: QuickLogPayload, eatenTime: string) {
		try {
			await entryService.create({
				mealType,
				servings: 1,
				date,
				eatenAt: timeToIsoString(eatenTime, date) ?? undefined,
				...payload,
				...(plannedMealId ? { plannedMealId } : {})
			});
			toast.success(
				m.ledger_logged({
					name: payload.quickName ?? m.add_food_tab_quick(),
					meal: mealLabel(mealType)
				})
			);
			if (plannedMealId) {
				plannedMealId = null;
				logFood.open = false;
			}
			view = 'list';
		} catch (err) {
			Sentry.captureException(err, { extra: { context: 'LogFoodSheet.logQuick' } });
			toast.error(m.ledger_log_failed({ name: payload.quickName ?? m.add_food_tab_quick() }));
		}
	}

	// Leaving the quick entry of a planned keyword drops the meal it was opened for.
	function back() {
		view = 'list';
		plannedMealId = null;
		quickName = '';
	}

	function setTab(next: string) {
		tab = next as Tab;
		expandedKey = pinned?.key ?? null;
	}

	// Typing on Recent or Favorites searches everything, as on mobile.
	function onSearchInput() {
		if (query.trim() && (tab === 'recent' || tab === 'favorites')) tab = 'all';
	}

	function createFood() {
		logFood.open = false;
		requestQuickAction({ type: 'new-food' });
		void goto('/foods');
	}

	// ── Scanning ───────────────────────────────────────────────────────
	let scannedBarcode: string | null = null;
	let scanFromSheet = false;
	let reopenAfterScan: { mealType: string; date: string } = { mealType: '', date: '' };

	function startScan(fromSheet = true) {
		reopenAfterScan = { mealType, date };
		scanFromSheet = fromSheet;
		logFood.open = false;
		scannedBarcode = null;
		scanOpen = true;
	}

	async function afterScan() {
		const barcode = scannedBarcode;
		scannedBarcode = null;
		const back = reopenAfterScan;
		if (!barcode) {
			// Cancelled: back to the sheet only if the scan started there.
			if (scanFromSheet) openLogFood(back);
			return;
		}
		try {
			const food = await foodService.findByBarcode(barcode);
			if (food) {
				openLogFood({ ...back, foodId: food.id });
				return;
			}
			const { data } = await api.GET('/api/catalog/barcode/{code}', {
				params: { path: { code: barcode } }
			});
			if (data?.found && data.result) {
				const saved = await foodService.saveFromCatalog((data.result as { id: string }).id);
				if (saved) {
					openLogFood({ ...back, foodId: saved.id });
					return;
				}
			}
		} catch (err) {
			Sentry.captureException(err, { extra: { barcode } });
		}
		void goto(`/foods?barcode=${encodeURIComponent(barcode)}`);
	}

	const dayValue = $derived(parseDate(date));
	const isToday = $derived(date === today());
	const eyebrow = $derived(
		planning
			? swapId
				? m.mealplan_swap_title()
				: m.mealplan_plan_title()
			: isToday
				? m.ledger_log_to()
				: `${m.ledger_log_to()} · ${headerDayLabel(date)}`
	);
	const headerTitle = $derived(
		planning ? `${planDayLabel(date)}, ${mealShortLabel(mealType)}` : mealLabel(mealType)
	);
	const sheetTitle = $derived(planning ? m.mealplan_plan_title() : m.ledger_log_food());

	const tabs = $derived([
		{ id: 'recent', label: m.add_food_tab_recent() },
		{ id: 'favorites', label: m.add_food_tab_favorites() },
		{ id: 'all', label: m.ledger_tab_all() },
		{ id: 'recipes', label: m.add_food_tab_recipes() }
	]);
</script>

{#snippet row(item: LogFoodItem)}
	<LogFoodItemRow
		{item}
		expanded={expandedKey === item.key}
		{servings}
		{remainingKcal}
		busy={busyKey === item.key || (planSaving && expandedKey === item.key)}
		onToggle={() => toggle(item)}
		onQuickAdd={() => log(item, 1)}
		onServingsChange={(v) => (servings = v)}
		onAdd={() => log(item, servings, people)}
		onDetails={() => (logFood.open = false)}
		plan={planning
			? { people, onPeopleChange: swapId ? undefined : (value) => (people = value) }
			: undefined}
		onEdit={() => (editFoodId = item.id)}
	/>
{/snippet}

{#snippet fitRow(fit: FitSuggestion)}
	{@const item = fitItem(fit)}
	{#if expandedKey === item.key}
		{@render row(item)}
	{:else}
		<PickRow
			name={item.name}
			meta={fitCaption(fit)}
			calories={fit.suggestion.calories}
			onclick={() => toggle(item)}
			onAdd={() => logFit(fit)}
			addLabel={m.ledger_fits_add({
				amount: amountLabel(item, fit.suggestion.servings),
				name: item.name
			})}
			busy={busyKey === item.key}
		/>
	{/if}
{/snippet}

{#snippet header()}
	<div class="flex items-start justify-between gap-2">
		<div class="flex min-w-0 flex-col gap-0.5">
			<p class="type-eyebrow truncate text-ink-secondary">
				{view === 'list' ? eyebrow : `${eyebrow} · ${headerTitle}`}
			</p>
			{#if view === 'note'}
				<p class="type-title truncate text-ink">{m.mealplan_note()}</p>
			{:else if view === 'quick'}
				<p class="type-title truncate text-ink">
					{planning ? m.mealplan_estimate() : m.ledger_quick_entry()}
				</p>
			{:else}
				<DropdownMenu.Root>
					<DropdownMenu.Trigger>
						{#snippet child({ props })}
							<button
								{...props}
								type="button"
								class="type-title -ml-1 flex h-8 min-w-0 items-center gap-1.5 rounded-md px-1 text-ink hover:bg-raised"
								aria-label="{planning
									? m.mealplan_pick_day_meal()
									: m.ledger_pick_meal()}: {headerTitle}"
							>
								<span class="truncate">{headerTitle}</span>
								<ChevronDown class="size-[18px] shrink-0" strokeWidth={2} />
							</button>
						{/snippet}
					</DropdownMenu.Trigger>
					<DropdownMenu.Content align="start" class="min-w-48">
						<DropdownMenu.RadioGroup bind:value={mealType}>
							{#each mealOptions as option (option)}
								<DropdownMenu.RadioItem value={option}>{mealLabel(option)}</DropdownMenu.RadioItem>
							{/each}
						</DropdownMenu.RadioGroup>
						{#if planning}
							<DropdownMenu.Separator />
							<DropdownMenu.Item onclick={() => (dayPickerOpen = !dayPickerOpen)}>
								<span class="flex-1">{m.ledger_choose_date()}</span>
							</DropdownMenu.Item>
						{/if}
					</DropdownMenu.Content>
				</DropdownMenu.Root>
			{/if}
		</div>
		<div class="-mr-3 flex shrink-0 items-center">
			{#if view !== 'list'}
				<HeaderTextAction dismiss onclick={back}>
					<ChevronLeft class="-ml-1 size-4" />{m.common_back()}
				</HeaderTextAction>
			{:else if !planning}
				<DropdownMenu.Root>
					<DropdownMenu.Trigger>
						{#snippet child({ props })}
							<HeaderAction {...props} label={m.ledger_more_ways()} icon={Ellipsis} />
						{/snippet}
					</DropdownMenu.Trigger>
					<DropdownMenu.Content align="end" class="min-w-56">
						<DropdownMenu.Item onclick={() => (view = 'quick')}>
							{m.ledger_quick_entry()}
						</DropdownMenu.Item>
						<DropdownMenu.Item onclick={() => (dayPickerOpen = !dayPickerOpen)}>
							<span class="flex-1">{m.ledger_choose_date()}</span>
							<span class="num text-xs text-ink-secondary">
								{isToday ? m.ledger_today() : headerDayLabel(date)}
							</span>
						</DropdownMenu.Item>
						<DropdownMenu.Item onclick={() => (aiCaptureOpen = true)}>
							{m.ai_tasks_capture_button()}
						</DropdownMenu.Item>
					</DropdownMenu.Content>
				</DropdownMenu.Root>
			{/if}
			<HeaderTextAction dismiss onclick={() => (logFood.open = false)}>
				{m.ledger_close()}
			</HeaderTextAction>
		</div>
	</div>
{/snippet}

<ResponsiveModal bind:open={logFood.open} title={sheetTitle} openFull {header}>
	{#if view === 'quick'}
		{#key logFood.seq}
			<QuickFoodEntry
				onSubmit={planning ? planQuick : logQuick}
				initialName={quickName}
				submitLabel={planning ? m.mealplan_add_to_plan() : undefined}
				withTime={!planning}
				disabled={planSaving}
			/>
		{/key}
	{:else if view === 'note'}
		<div class="flex flex-col gap-4">
			<Input
				class="h-12"
				aria-label={m.mealplan_note_label()}
				placeholder={m.mealplan_note_hint()}
				maxlength={200}
				bind:value={note}
				onkeydown={(event: KeyboardEvent) => event.key === 'Enter' && planNote()}
			/>
			<Button size="lg" class="w-full" disabled={!note.trim() || planSaving} onclick={planNote}>
				{m.mealplan_add_to_plan()}
			</Button>
		</div>
	{:else}
		<div class="flex flex-col gap-[18px]">
			{#if dayPickerOpen}
				<div class="flex justify-center rounded-xl border border-hairline">
					<Calendar
						type="single"
						value={dayValue}
						onValueChange={(value: DateValue | undefined) => {
							if (value) pickDay(value.toString());
						}}
					/>
				</div>
			{/if}
			<div class="flex gap-2.5">
				<OutlinedField
					class="flex-1"
					icon={Search}
					type="search"
					placeholder={m.add_food_search_placeholder()}
					label={m.add_food_search_placeholder()}
					bind:value={query}
					bind:ref={searchField}
					oninput={onSearchInput}
				></OutlinedField>
				{#if !planning}
					<button
						type="button"
						class="flex size-12 shrink-0 items-center justify-center rounded-[10px] bg-ink text-on-ink transition-colors hover:bg-ink/88"
						aria-label={m.ledger_scan()}
						onclick={() => startScan()}
					>
						<ScanBarcode class="size-[22px]" strokeWidth={2} />
					</button>
				{/if}
			</div>

			<UnderlineTabs
				{tabs}
				value={tab}
				onChange={setTab}
				label={m.ledger_log_food()}
				idPrefix="log-food"
			/>

			<div
				class="-mt-[18px] flex flex-col"
				role="tabpanel"
				id="log-food-panel-{tab}"
				aria-labelledby="log-food-tab-{tab}"
			>
				{#if leftovers.length > 0}
					<LedgerSection
						id="log-food-leftovers"
						title={m.mealplan_leftovers_title()}
						level={3}
						class="pt-3 pb-[22px]"
					>
						{#each leftovers as { cook, rest } (cook.id)}
							<PickRow
								name={cook.name}
								meta={(rest === 1
									? m.mealplan_leftovers_caption_one
									: m.mealplan_leftovers_caption)({
									value: formatServings(rest),
									day: shortWeekday(cook.date)
								})}
								calories={cook.calories === null ? null : cook.calories * Math.min(1, rest)}
								onAdd={() => planLeftover(cook, rest)}
								busy={planSaving}
								addLabel={m.mealplan_plan_item({ name: cook.name })}
							/>
						{/each}
					</LedgerSection>
				{/if}
				{#if fits.length > 0}
					<LedgerSection
						id="log-food-fits"
						title={m.ledger_fits_title()}
						status={remainingKcal === null
							? undefined
							: m.ledger_fits_left({ value: formatKcal(remainingKcal) })}
						level={3}
						class="pt-3"
					>
						{#each fits as fit (fit.item.key)}
							{@render fitRow(fit)}
						{/each}
					</LedgerSection>
					{#if visible(listItems).length > 0}
						<SectionHeader title={m.add_food_tab_recent()} level={3} class="mt-[22px]" />
					{/if}
				{/if}
				{#if pinned}
					<div class="pt-3 pb-1">{@render row(pinned)}</div>
				{/if}
				{#each visible(listItems) as item (item.key)}
					{@render row(item)}
				{/each}

				{#if visible(listItems).length === 0 && !pinned}
					{#if tab === 'recent' && !recentLoaded}
						<p class="type-label py-6 text-ink-secondary">{m.add_food_loading()}</p>
					{:else if nothingFound}
						<EmptyState
							title={m.ledger_no_matches({ query: query.trim() })}
							message={offAnswer.unavailable
								? m.add_food_off_unavailable()
								: m.ledger_no_matches_hint()}
						>
							{#snippet actions()}
								{#if !planning}
									<Button variant="outline" size="sm" onclick={() => startScan()}
										>{m.ledger_scan()}</Button
									>
								{/if}
								<Button variant="outline" size="sm" onclick={createFood}>
									{m.ledger_create_food()}
								</Button>
							{/snippet}
						</EmptyState>
					{:else if tab !== 'all' && fits.length === 0}
						<p class="type-label py-6 text-ink-secondary">
							{tab === 'recent'
								? m.add_food_no_recent()
								: tab === 'favorites'
									? m.add_food_no_favorites()
									: m.add_food_no_recipes()}
						</p>
					{/if}
				{/if}

				{#if recipeMatches.length > 0}
					<SectionHeader title={m.add_food_tab_recipes()} level={3} class="mt-6" />
					{#each visible(recipeMatches) as item (item.key)}
						{@render row(item)}
					{/each}
				{/if}

				{#if tab === 'all' && query.trim().length >= 2}
					{#if swissItems.length > 0}
						<SectionHeader title={m.add_food_swiss_section()} level={3} class="mt-6" />
						{#each visible(swissItems) as item (item.key)}
							{@render row(item)}
						{/each}
						<p class="type-label pt-2 text-ink-secondary">
							<NumText text={m.add_food_swiss_source({ source: swissItems[0]?.source ?? '' })} />
							<a
								href={swissSourceUrl}
								target="_blank"
								rel="noopener noreferrer"
								class="font-medium text-ledger-accent hover:underline">naehrwertdaten.ch</a
							>
						</p>
					{/if}
					{#if swissLoading}
						<p class="type-label py-4 text-ink-secondary" aria-live="polite">
							{m.add_food_swiss_searching()}
						</p>
					{/if}
					{#if onlineItems.length > 0}
						<SectionHeader title={m.add_food_catalog_section()} level={3} class="mt-6" />
						{#each visible(onlineItems) as item (item.key)}
							{@render row(item)}
						{/each}
					{/if}
					{#if onlineLoading}
						<p class="type-label py-4 text-ink-secondary" aria-live="polite">
							{m.add_food_catalog_searching()}
						</p>
					{:else if offAnswer.unavailable && !nothingFound}
						<p class="type-label py-4 text-ink-secondary" aria-live="polite">
							{m.add_food_off_unavailable()}
						</p>
					{/if}
				{/if}

				{#if planning}
					<LedgerSection
						id="log-food-without"
						title={m.mealplan_without_food()}
						level={3}
						class="pt-[22px]"
					>
						<LedgerRow
							label={m.mealplan_eating_out()}
							labelSize="body"
							class="min-h-12"
							value={m.mealplan_estimate()}
							valueFont="text"
							chevron
							onclick={() => {
								quickName = m.mealplan_eating_out();
								view = 'quick';
							}}
						/>
						<LedgerRow
							label={m.mealplan_note()}
							labelSize="body"
							class="min-h-12"
							value={m.mealplan_note_hint()}
							valueFont="text"
							chevron
							onclick={() => (view = 'note')}
						/>
					</LedgerSection>
				{/if}
			</div>
		</div>
	{/if}
</ResponsiveModal>

<BarcodeScanModal
	bind:open={scanOpen}
	onClose={() => (scanOpen = false)}
	onBarcode={(code) => (scannedBarcode = code)}
	onClosed={afterScan}
/>
<AiTaskCaptureModal bind:open={aiCaptureOpen} />
<FoodEditDialog
	foodId={editFoodId}
	onClose={() => (editFoodId = null)}
	onSaved={(id) => void onFoodEdited(id)}
/>
