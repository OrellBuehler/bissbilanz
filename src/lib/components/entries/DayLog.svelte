<script lang="ts">
	import MealSection from '$lib/components/entries/MealSection.svelte';
	import EditEntryModal from '$lib/components/entries/EditEntryModal.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import { sumEntries, type MacroTotals } from '$lib/utils/nutrition';
	import { orderMealTypes } from '$lib/utils/meals';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import { entryService } from '$lib/services/entry-service.svelte';
	import { foodService } from '$lib/services/food-service.svelte';
	import { recipeService } from '$lib/services/recipe-service.svelte';
	import { dayPropertiesService } from '$lib/services/day-properties-service.svelte';
	import DayPropertiesCard from '$lib/components/entries/DayPropertiesCard.svelte';
	import { preferencesService } from '$lib/services/preferences-service.svelte';
	import { openLogFood } from '$lib/stores/log-food.svelte';
	import { Switch } from '$lib/components/ui/switch/index.js';
	import { fastingService } from '$lib/services/fasting-service.svelte';
	import { deviceTimeZone } from '$lib/analytics/local-time';
	import { toast } from 'svelte-sonner';
	import { dayLabel, timeLabel } from '$lib/utils/ledger-dates';
	import { fastsOnDate, formatDuration } from '$lib/utils/fasting';
	import * as Sentry from '@sentry/sveltekit';
	import PlannedMealSheet from '$lib/components/meal-plan/PlannedMealSheet.svelte';
	import { logPlannedMeal } from '$lib/components/meal-plan/log-planned';
	import { mealPlanService } from '$lib/services/meal-plan-service.svelte';
	import { LEFTOVER_DAYS, openPlannedMeals } from '$lib/meal-plan/plan';
	import { shiftDate, today } from '$lib/utils/dates';
	import type { DexiePlannedMeal } from '$lib/db/types';
	import * as m from '$lib/paraglide/messages';

	type Props = {
		date: string;
		dashboardStyle?: boolean;
		highlightEntryId?: string | null;
		onTotalsChange?: (totals: MacroTotals) => void;
		/** Setting this opens the barcode scanner (through the app-wide Log food sheet). */
		scanModalOpen?: boolean;
		/** Setting this opens Log food for this day, with `initialFoodId`/`initialRecipeId` expanded. */
		addModalOpen?: boolean;
		initialFoodId?: string | null;
		initialRecipeId?: string | null;
		showFasting?: boolean;
		showDayProperties?: boolean;
	};

	let {
		date,
		dashboardStyle = false,
		highlightEntryId = null,
		onTotalsChange,
		scanModalOpen = $bindable(false),
		addModalOpen = $bindable(false),
		initialFoodId = $bindable(null),
		initialRecipeId = $bindable(null),
		showFasting = true,
		showDayProperties = true
	}: Props = $props();

	const entriesQuery = useLiveQuery(() => entryService.entriesByDate(date), []);
	const fastsQuery = useLiveQuery(() => fastingService.sessions(), []);

	let entries = $derived(entriesQuery.value);

	const planQuery = useLiveQuery(
		() => mealPlanService.planned(shiftDate(date, -LEFTOVER_DAYS), shiftDate(date, 7)),
		[] as DexiePlannedMeal[]
	);
	// Planned meals show from yesterday on; older days are what was eaten.
	const planned = $derived(
		date >= shiftDate(today(), -1)
			? (openPlannedMeals(planQuery.value, date, []) as DexiePlannedMeal[])
			: []
	);
	let plannedOpen = $state(false);
	let plannedId = $state<string | null>(null);
	const plannedMeal = $derived(planQuery.value.find((meal) => meal.id === plannedId) ?? null);

	const openPlanned = (meal: DexiePlannedMeal) => {
		plannedId = meal.id;
		plannedOpen = true;
		void mealPlanService.refresh(shiftDate(meal.date, -LEFTOVER_DAYS), shiftDate(meal.date, 7));
	};

	let editModalOpen = $state(false);
	let editingEntry: {
		id: string;
		servings: number;
		mealType: string;
		foodName?: string;
		recipeId?: string | null;
		servingSize?: number | null;
		servingUnit?: string | null;
		calories?: number | null;
		eatenAt?: string | null;
		quickCalories?: number | null;
		quickProtein?: number | null;
		quickCarbs?: number | null;
		quickFat?: number | null;
		quickFiber?: number | null;
		quickNutrients?: Record<string, number> | null;
		quickName?: string | null;
		imageUrl?: string | null;
	} | null = $state(null);

	let isFastingDay = $state(false);
	let fastingLoading = $state(false);

	// Coming from a "where it's logged" list: scroll to the entry once it is on
	// screen and drop the highlight after a moment.
	let highlighted = $state<string | null>(null);
	let handledHighlight: string | null = null;
	$effect(() => {
		const target = highlightEntryId;
		if (!target || target === handledHighlight || !entries.some((entry) => entry.id === target)) {
			return;
		}
		handledHighlight = target;
		highlighted = target;
		requestAnimationFrame(() =>
			document.getElementById(`entry-${target}`)?.scrollIntoView({ block: 'center' })
		);
		setTimeout(() => (highlighted = null), 4000);
	});

	// Fire background refreshes
	$effect(() => {
		entryService.refresh(date);
		loadFastingDay(date);
		void mealPlanService.refresh(shiftDate(date, -LEFTOVER_DAYS), date);
	});
	$effect(() => {
		foodService.refresh();
		recipeService.refresh();
		fastingService.refresh();
	});

	const fastsToday = $derived(fastsOnDate(fastsQuery.value, date, deviceTimeZone()));

	async function loadFastingDay(d: string) {
		const cached = await dayPropertiesService.get(d);
		if (d !== date) return;
		isFastingDay = cached?.isFastingDay ?? false;
		const refreshed = await dayPropertiesService.refresh(d);
		if (d !== date) return;
		isFastingDay = refreshed?.isFastingDay ?? false;
	}

	async function toggleFastingDay() {
		fastingLoading = true;
		const newValue = !isFastingDay;
		isFastingDay = newValue;
		const success = await dayPropertiesService.setFastingDay(date, newValue);
		if (!success) isFastingDay = !newValue;
		fastingLoading = false;
	}

	// Adding and scanning go through the app-wide Log food sheet; the bindable
	// flags stay so pages can still ask for them.
	$effect(() => {
		if (!addModalOpen) return;
		openLogFood({ date, foodId: initialFoodId, recipeId: initialRecipeId });
		addModalOpen = false;
		initialFoodId = null;
		initialRecipeId = null;
	});
	$effect(() => {
		if (!scanModalOpen) return;
		openLogFood({ date, scan: true });
		scanModalOpen = false;
	});

	const updateEntry = async (payload: {
		id: string;
		servings: number;
		mealType: string;
		date: string;
		eatenAt?: string;
		quickName?: string | null;
		quickCalories?: number | null;
		quickProtein?: number | null;
		quickCarbs?: number | null;
		quickFat?: number | null;
		quickFiber?: number | null;
		quickNutrients?: Record<string, number> | null;
	}) => {
		const { id, ...body } = payload;
		const previousDate = date;
		const previousTime = editingEntry?.eatenAt;
		await entryService.update(id, body);
		if (body.date !== previousDate) {
			toast.success(m.entry_moved_to({ day: dayLabel(body.date) }), {
				action: {
					label: m.favorites_undo(),
					onClick: async () => {
						try {
							await entryService.update(id, {
								date: previousDate,
								...(previousTime ? { eatenAt: previousTime } : {})
							});
						} catch (err) {
							Sentry.captureException(err, { extra: { entryId: id, previousDate } });
							toast.error(m.detail_save_failed());
						}
					}
				}
			});
		}
		editModalOpen = false;
		editingEntry = null;
	};

	const deleteEntry = async (id: string) => {
		await entryService.delete(id);
		editModalOpen = false;
		editingEntry = null;
	};

	const openEditModal = (entry: {
		id: string;
		servings: number;
		mealType: string;
		foodName?: string;
		recipeId?: string | null;
		servingSize?: number | null;
		servingUnit?: string | null;
		calories?: number | null;
		eatenAt?: string | null;
		quickCalories?: number | null;
		quickProtein?: number | null;
		quickCarbs?: number | null;
		quickFat?: number | null;
		quickFiber?: number | null;
		quickNutrients?: Record<string, number> | null;
		quickName?: string | null;
		imageUrl?: string | null;
	}) => {
		editingEntry = entry;
		editModalOpen = true;
	};

	const prefsQuery = useLiveQuery(() => preferencesService.preferences(), undefined);
	const userPrefs = $derived(prefsQuery.value);

	const totals = $derived(sumEntries(entries));

	const mealTypes = $derived(
		orderMealTypes(
			[...entries, ...planned].map((e: { mealType: string }) => e.mealType),
			userPrefs?.mealOrder
		)
	);

	$effect(() => {
		onTotalsChange?.(totals);
	});
</script>

<div class="flex flex-col gap-[22px]">
	{#if (showFasting && fastsToday.length > 0) || (showFasting && !totals.calories)}
		<div class="flex flex-col">
			{#each showFasting ? fastsToday : [] as fast (fast.id)}
				<LedgerRow
					href="/fasting"
					label={m.day_log_fasted({
						duration: formatDuration(Date.parse(fast.endedAt) - Date.parse(fast.startedAt))
					})}
					value="{timeLabel(fast.startedAt)} – {timeLabel(fast.endedAt)}"
					chevron
				/>
			{/each}
			{#if showFasting && !totals.calories}
				<LedgerRow
					label={m.fasting_day()}
					caption={m.fasting_day_description()}
					labelSize="body"
					class="min-h-15"
				>
					{#snippet valueContent()}
						<Switch
							checked={isFastingDay}
							onCheckedChange={toggleFastingDay}
							disabled={fastingLoading}
							aria-label={m.fasting_day()}
						/>
					{/snippet}
				</LedgerRow>
				<a
					href="/fasting"
					class="type-label self-start py-2 font-medium text-ledger-accent hover:underline"
				>
					{m.day_log_fasting_open()}
				</a>
			{/if}
		</div>
	{/if}

	{#if showDayProperties}
		<DayPropertiesCard {date} />
	{/if}

	{#each mealTypes as mealType (mealType)}
		<MealSection
			title={mealType}
			{dashboardStyle}
			highlightEntryId={highlighted}
			entries={entries.filter((e) => e.mealType === mealType)}
			onAdd={() => openLogFood({ date, mealType })}
			onEdit={openEditModal}
			onDelete={deleteEntry}
			planned={planned.filter((meal) => meal.mealType === mealType)}
			onPlannedLog={logPlannedMeal}
			onPlannedOpen={openPlanned}
		/>
	{/each}

	<PlannedMealSheet bind:open={plannedOpen} meal={plannedMeal} meals={planQuery.value} />

	<EditEntryModal
		bind:open={editModalOpen}
		{date}
		entry={editingEntry}
		onClose={() => {
			editModalOpen = false;
			editingEntry = null;
		}}
		onSave={updateEntry}
		onDelete={deleteEntry}
	/>
</div>
