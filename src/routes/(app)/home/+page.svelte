<script lang="ts">
	import DayLog from '$lib/components/entries/DayLog.svelte';
	import { type MacroTotals } from '$lib/utils/nutrition';
	import { today, shiftDate } from '$lib/utils/dates';
	import { headerDayLabel, shortDate } from '$lib/utils/ledger-dates';
	import { goto } from '$lib/i18n';
	import { onMount, onDestroy } from 'svelte';
	import { parseDate, type DateValue } from '@internationalized/date';
	import SupplementChecklist from '$lib/components/supplements/SupplementChecklist.svelte';
	import FavoritesWidget from '$lib/components/favorites/FavoritesWidget.svelte';
	import RecipeSuggestionsWidget from '$lib/components/dashboard/RecipeSuggestionsWidget.svelte';
	import WeightWidget from '$lib/components/weight/WeightWidget.svelte';
	import StreakWidget from '$lib/components/dashboard/StreakWidget.svelte';
	import MealBreakdownWidget from '$lib/components/dashboard/MealBreakdownWidget.svelte';
	import TopFoodsWidget from '$lib/components/dashboard/TopFoodsWidget.svelte';
	import SleepWidget from '$lib/components/dashboard/SleepWidget.svelte';
	import TrainingWidget from '$lib/components/training/TrainingWidget.svelte';
	import DayWaterCard from '$lib/components/entries/DayWaterCard.svelte';
	import DayActivityCard from '$lib/components/entries/DayActivityCard.svelte';
	import DayNotesCard from '$lib/components/entries/DayNotesCard.svelte';
	import PinnedInsights from '$lib/components/dashboard/PinnedInsights.svelte';
	import TodayHeadline from '$lib/components/dashboard/TodayHeadline.svelte';
	import ScreenHeader from '$lib/components/ledger/ScreenHeader.svelte';
	import HeaderAction from '$lib/components/ledger/HeaderAction.svelte';
	import HeaderTextAction from '$lib/components/ledger/HeaderTextAction.svelte';
	import * as Popover from '$lib/components/ui/popover/index.js';
	import { Calendar } from '$lib/components/ui/calendar/index.js';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import { consumeQuickAction } from '$lib/stores/command-palette.svelte';
	import { openLogFood } from '$lib/stores/log-food.svelte';
	import { goalsService } from '$lib/services/goals-service.svelte';
	import { preferencesService } from '$lib/services/preferences-service.svelte';
	import { dayPropertiesService } from '$lib/services/day-properties-service.svelte';
	import { useTrainingPreferences } from '$lib/training/access.svelte';
	import { aiUnlock } from '$lib/utils/ai-unlock';
	import { todaySectionOrder, withTrainingSection } from '$lib/utils/widget-order';
	import { adjustGoalsForActivity } from '$lib/utils/activity-goals';
	import { weightService } from '$lib/services/weight-service.svelte';
	import { supplementService } from '$lib/services/supplement-service.svelte';
	import { statsService } from '$lib/services/stats-service.svelte';
	import { entryService } from '$lib/services/entry-service.svelte';
	import { sleepService } from '$lib/services/sleep-service.svelte';
	import * as m from '$lib/paraglide/messages';
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import CalendarDays from '@lucide/svelte/icons/calendar-days';
	import RatingPrompt from '$lib/components/ratings/RatingPrompt.svelte';
	import RecapBanner from '$lib/components/recap/RecapBanner.svelte';
	import HintCard from '$lib/components/help/HintCard.svelte';
	import { isDismissed } from '$lib/stores/hints.svelte';
	import { mealPlanService } from '$lib/services/meal-plan-service.svelte';
	import { openPlannedMeals, plannedCalories } from '$lib/meal-plan/plan';
	import type { DexiePlannedMeal } from '$lib/db/types';

	let { data } = $props();
	const activeDate = $derived(data.date);

	const goalsQuery = useLiveQuery(() => goalsService.goals(), undefined);
	const prefsQuery = useLiveQuery(() => preferencesService.preferences(), undefined);
	const latestWeightQuery = useLiveQuery(() => weightService.latest(), undefined);
	const checklistQuery = useLiveQuery(() => supplementService.checklist(activeDate), []);

	let userGoals = $derived(goalsQuery.value ?? null);
	let userPrefs = $derived(prefsQuery.value ?? null);
	const training = useTrainingPreferences();
	let latestWeight = $derived(latestWeightQuery.value ?? null);
	let supplementChecklist = $derived(checklistQuery.value);

	let streaks: { currentStreak: number; longestStreak: number } | null = $state(null);
	let ready = $state(false);
	let isLg = $state(false);
	let mqlCleanup: (() => void) | undefined;
	let daylogTotals: MacroTotals = $state({ calories: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 });
	const dayPropsQuery = useLiveQuery(() => dayPropertiesService.watch(activeDate), undefined);
	const daylogActivityCalories = $derived(dayPropsQuery.value?.activityCalories ?? null);
	const effectiveGoals = $derived(
		adjustGoalsForActivity(userGoals, daylogActivityCalories, {
			enabled: userPrefs?.activityGoalAdjustment ?? false,
			creditPercent: userPrefs?.activityCreditPercent ?? 100
		})
	);
	let calendarOpen = $state(false);
	const planQuery = useLiveQuery(
		() => mealPlanService.planned(activeDate, activeDate),
		[] as DexiePlannedMeal[]
	);
	const stillPlanned = $derived.by(() => {
		if (activeDate < today()) return null;
		const open = openPlannedMeals(planQuery.value, activeDate, []);
		return open.length > 0
			? { calories: plannedCalories(open), href: `/meal-plan?week=${activeDate}` }
			: null;
	});

	const isToday = $derived(activeDate === today());
	const aiUnlocked = $derived(
		aiUnlock(userPrefs?.aiUnlockPending ?? false, userPrefs?.claude?.chat).visible
	);
	const dayTitle = $derived.by(() => {
		const t = today();
		if (activeDate === t) return m.dashboard_today();
		if (activeDate === shiftDate(t, -1)) return m.dashboard_yesterday();
		if (activeDate === shiftDate(t, 1)) return m.dashboard_tomorrow();
		return shortDate(activeDate);
	});

	const sections = $derived(
		todaySectionOrder(
			userPrefs?.widgetOrder ?? [
				'fasting',
				'water',
				'activity',
				'notes',
				'chart',
				'streaks',
				'favorites',
				'recipe-suggestions',
				'supplements',
				'weight',
				'daylog'
			]
		)
	);
	const order = $derived(training.onToday ? withTrainingSection(sections) : sections);

	// On a wide screen the day's log stays in the main column and the
	// secondary widgets form a second column of ledger groups.
	const SIDEBAR_WIDGETS = new Set([
		'streaks',
		'favorites',
		'sleep',
		'supplements',
		'weight',
		'water',
		'activity',
		'notes',
		'training',
		'recipe-suggestions',
		'top-foods',
		'meal-breakdown'
	]);
	const mainOrder = $derived(order.filter((k) => !SIDEBAR_WIDGETS.has(k)));
	const sidebarOrder = $derived(order.filter((k) => SIDEBAR_WIDGETS.has(k)));

	const navigate = (isoDate: string) => goto(`/home?date=${isoDate}`, { replace: true });
	const goToday = () => goto('/home', { replace: true });

	const onCalendarChange = (value: DateValue | undefined) => {
		if (!value) return;
		calendarOpen = false;
		void navigate(value.toString());
	};

	const toggleSupplement = async (supplementId: string, taken: boolean) => {
		if (taken) {
			await supplementService.log(supplementId, activeDate);
		} else {
			await supplementService.unlog(supplementId, activeDate);
		}
	};

	const loadStreaks = async () => {
		const data = await statsService.getStreaks();
		if (data) streaks = data;
	};

	onMount(async () => {
		// Check start page preference from cache
		const prefs = prefsQuery.value;
		if (prefs?.startPage === 'favorites') {
			void goto('/favorites', { replace: true });
			return;
		}
		ready = true;

		const mql = window.matchMedia('(min-width: 1280px)');
		isLg = mql.matches;
		const mqlHandler = (e: MediaQueryListEvent) => {
			isLg = e.matches;
		};
		mql.addEventListener('change', mqlHandler);
		mqlCleanup = () => mql.removeEventListener('change', mqlHandler);

		// Fire background refreshes
		void goalsService.refresh();
		void preferencesService.refresh();
		void weightService.refresh();
		supplementService.refreshChecklist(activeDate);
		void loadStreaks();
		void sleepService.refresh();

		// PWA shortcuts
		const params = new URLSearchParams(window.location.search);
		if (params.get('scan') === 'true') {
			openLogFood({ scan: true });
			void goto('/home', { replace: true });
		} else if (params.get('add') === 'true') {
			openLogFood();
			void goto('/home', { replace: true });
		}
	});

	onDestroy(() => mqlCleanup?.());

	// Re-check startPage once preferences load from network
	$effect(() => {
		const prefs = prefsQuery.value;
		if (prefs?.startPage === 'favorites' && !ready) {
			void goto('/favorites', { replace: true });
		}
		if (prefs && !ready) ready = true;
	});

	// Requests from the command palette (it navigates here first).
	$effect(() => {
		const action = consumeQuickAction(['add-food', 'scan']);
		if (!action) return;
		if (action.type === 'scan') {
			openLogFood({ date: activeDate, scan: true });
			return;
		}
		openLogFood({ date: activeDate, foodId: action.foodId, recipeId: action.recipeId });
	});

	// Refresh supplement checklist when date changes
	$effect(() => {
		supplementService.refreshChecklist(activeDate);
	});
</script>

{#snippet widget(sectionKey: string)}
	{#if sectionKey === 'streaks' && streaks}
		<StreakWidget currentStreak={streaks.currentStreak} longestStreak={streaks.longestStreak} />
	{:else if sectionKey === 'weight' && isToday && userPrefs?.showWeightWidget}
		<WeightWidget
			weightKg={latestWeight?.weightKg ?? null}
			entryDate={latestWeight?.entryDate ?? null}
		/>
	{:else if sectionKey === 'supplements' && userPrefs?.showSupplementsWidget}
		<SupplementChecklist checklist={supplementChecklist} onToggle={toggleSupplement} />
	{:else if sectionKey === 'favorites' && isToday && userPrefs?.showFavoritesWidget}
		<FavoritesWidget
			onEntryLogged={() => entryService.refresh(activeDate)}
			favoriteTapAction={(userPrefs?.favoriteTapAction ?? 'instant') as 'instant' | 'picker'}
			favoriteMealAssignmentMode={(userPrefs?.favoriteMealAssignmentMode ?? 'time_based') as
				'time_based' | 'ask_meal'}
			favoriteMealTimeframes={userPrefs?.favoriteMealTimeframes ?? []}
		/>
	{:else if sectionKey === 'recipe-suggestions' && isToday && (userPrefs?.showRecipeSuggestionsWidget ?? true)}
		<RecipeSuggestionsWidget
			totals={daylogTotals}
			goals={effectiveGoals}
			onEntryLogged={() => entryService.refresh(activeDate)}
			favoriteMealAssignmentMode={(userPrefs?.favoriteMealAssignmentMode ?? 'time_based') as
				'time_based' | 'ask_meal'}
			favoriteMealTimeframes={userPrefs?.favoriteMealTimeframes ?? []}
		/>
	{:else if sectionKey === 'meal-breakdown' && userPrefs?.showMealBreakdownWidget}
		<MealBreakdownWidget date={activeDate} />
	{:else if sectionKey === 'top-foods' && isToday && userPrefs?.showTopFoodsWidget}
		<TopFoodsWidget />
	{:else if sectionKey === 'water' && (userPrefs?.showWaterWidget ?? true)}
		<DayWaterCard date={activeDate} />
	{:else if sectionKey === 'activity' && (userPrefs?.showActivityWidget ?? true)}
		<DayActivityCard date={activeDate} />
	{:else if sectionKey === 'notes' && (userPrefs?.showNotesWidget ?? true)}
		<DayNotesCard date={activeDate} />
	{:else if sectionKey === 'training' && training.onToday}
		<TrainingWidget date={activeDate} {isToday} />
	{:else if sectionKey === 'sleep' && (userPrefs?.showSleepWidget ?? true)}
		<SleepWidget date={activeDate} />
	{:else if sectionKey === 'daylog'}
		<DayLog
			date={activeDate}
			dashboardStyle={true}
			highlightEntryId={data.entry}
			onTotalsChange={(t) => (daylogTotals = t)}
			showFasting={userPrefs?.showFastingWidget ?? true}
			showDayProperties={false}
		/>
	{/if}
	<!-- 'chart' and 'summary' are the headline and macro columns at the top now. -->
{/snippet}

{#if ready}
	<div class="flex flex-col gap-[22px]">
		<ScreenHeader eyebrow={headerDayLabel(activeDate)} title={dayTitle}>
			{#snippet actions()}
				<HeaderAction
					label={m.dashboard_previous_day()}
					icon={ChevronLeft}
					onclick={() => navigate(shiftDate(activeDate, -1))}
				/>
				<HeaderAction
					label={m.dashboard_next_day()}
					icon={ChevronRight}
					tone={isToday ? 'secondary' : 'ink'}
					onclick={() => navigate(shiftDate(activeDate, 1))}
				/>
				<Popover.Root bind:open={calendarOpen}>
					<Popover.Trigger>
						{#snippet child({ props })}
							<HeaderAction {...props} label={m.ledger_choose_date()} icon={CalendarDays} />
						{/snippet}
					</Popover.Trigger>
					<Popover.Content class="w-auto p-0" align="end">
						<Calendar
							type="single"
							value={parseDate(activeDate)}
							onValueChange={onCalendarChange}
						/>
						{#if !isToday}
							<div class="flex justify-end border-t border-hairline px-2 py-1">
								<HeaderTextAction
									onclick={() => {
										calendarOpen = false;
										void goToday();
									}}>{m.dashboard_go_to_today()}</HeaderTextAction
								>
							</div>
						{/if}
					</Popover.Content>
				</Popover.Root>
			{/snippet}
		</ScreenHeader>

		{#if isToday}
			<RecapBanner />
		{/if}

		{#if aiUnlocked}
			<HintCard
				id="ai-unlocked"
				title={m.chat_web_unlocked_title()}
				text={m.chat_web_unlocked_body()}
				href="/chat"
				linkLabel={m.chat_web_start_chat()}
				onDismiss={() => void preferencesService.settleAiUnlock()}
			/>
		{:else if !isDismissed('getting-started')}
			<HintCard
				id="getting-started"
				title={m.hint_getting_started_title()}
				text={m.hint_getting_started_body()}
				href="/help/getting-started"
			/>
		{/if}

		<div class="grid gap-x-14 gap-y-[22px] xl:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
			<div class="flex min-w-0 flex-col gap-[22px]">
				{#if !goalsQuery.loading && !prefsQuery.loading}
					<TodayHeadline
						totals={daylogTotals}
						goals={effectiveGoals}
						activityBonus={effectiveGoals?.activityBonus ?? 0}
						figure={userPrefs?.todayHeroFigure}
						planned={stillPlanned}
					/>
				{/if}
				{#if isToday && userPrefs && (userPrefs.showRatingPromptWidget ?? true)}
					<RatingPrompt today={activeDate} />
				{/if}
				{#each isLg ? mainOrder : order as key (key)}
					{@render widget(key)}
				{/each}
				{#if !isLg}
					<PinnedInsights />
				{/if}
			</div>
			{#if isLg}
				<div class="flex min-w-0 flex-col gap-[22px]">
					{#each sidebarOrder as key (key)}
						{@render widget(key)}
					{/each}
					<PinnedInsights />
				</div>
			{/if}
		</div>
	</div>
{/if}
