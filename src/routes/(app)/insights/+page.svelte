<script lang="ts">
	import HeroNumber from '$lib/components/ledger/HeroNumber.svelte';
	import { browser } from '$app/env';
	import { toast } from 'svelte-sonner';
	import * as Sentry from '@sentry/sveltekit';
	import Plus from '@lucide/svelte/icons/plus';
	import TrendsChart from '$lib/components/insights/TrendsChart.svelte';
	import GoalAdherence from '$lib/components/insights/GoalAdherence.svelte';
	import CalendarHeatmap from '$lib/components/insights/CalendarHeatmap.svelte';
	import MacroRadar from '$lib/components/insights/MacroRadar.svelte';
	import StreakInsight from '$lib/components/insights/StreakInsight.svelte';
	import DayOfWeekChart from '$lib/components/insights/DayOfWeekChart.svelte';
	import OverviewSection from '$lib/components/insights/OverviewSection.svelte';
	import WeightLogForm from '$lib/components/weight/WeightLogForm.svelte';
	import WeightChart from '$lib/components/weight/WeightChart.svelte';
	import WeightHeadline from '$lib/components/weight/WeightHeadline.svelte';
	import WeightHistoryList from '$lib/components/weight/WeightHistoryList.svelte';
	import SleepTabContent from '$lib/components/sleep/SleepTabContent.svelte';
	import AnalyticsGroupSection from '$lib/components/insights/AnalyticsGroupSection.svelte';
	import InsightsSummary from '$lib/components/insights/InsightsSummary.svelte';
	import type { SummaryTile } from '$lib/insights/summary';
	import { filterDaysWithEntries } from '$lib/utils/insights';
	import { summarizeGoalAdherence } from '$lib/analytics/goal-adherence';
	import { today, shiftDate } from '$lib/utils/dates';
	import { rangeLabel as formatRange } from '$lib/utils/ledger-dates';
	import { mealLabel } from '$lib/utils/meal-label';
	import ScreenHeader from '$lib/components/ledger/ScreenHeader.svelte';
	import SegmentedRange from '$lib/components/ledger/SegmentedRange.svelte';
	import UnderlineTabs from '$lib/components/ledger/UnderlineTabs.svelte';
	import LedgerSection from '$lib/components/ledger/LedgerSection.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import SectionAction from '$lib/components/ledger/SectionAction.svelte';
	import MacroSplitBar from '$lib/components/ledger/MacroSplitBar.svelte';
	import { macroLine } from '$lib/components/ledger/MacroLine.svelte';
	import { inkShade } from '$lib/colors';
	import { statsService } from '$lib/services/stats-service.svelte';
	import { weightService } from '$lib/services/weight-service.svelte';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import { formatKcal } from '$lib/utils/number';
	import * as m from '$lib/paraglide/messages';
	import RecapSection from '$lib/components/recap/RecapSection.svelte';
	import HintCard from '$lib/components/help/HintCard.svelte';
	import { isDismissed } from '$lib/stores/hints.svelte';
	import type { DexieWeightEntry } from '$lib/db/types';
	import type { PageData } from './$types';
	import { page } from '$app/state';
	import { goto } from '$lib/i18n';
	import { api } from '$lib/api/client';

	let { data: pageData }: { data: PageData } = $props();

	type Tab = 'overview' | 'nutrition' | 'weight' | 'sleep';
	const TABS: Tab[] = ['overview', 'nutrition', 'weight', 'sleep'];
	const activeTab = $derived.by<Tab>(() => {
		const tab = page.url.searchParams.get('tab') as Tab | null;
		return tab && TABS.includes(tab) ? tab : 'overview';
	});

	// One range for the whole screen (7/30/90 days), as on mobile; in the URL so
	// a reload or a shared link keeps it.
	const RANGES = [7, 30, 90] as const;
	const rangeDays = $derived.by(() => {
		const value = Number(page.url.searchParams.get('range'));
		return (RANGES as readonly number[]).includes(value) ? value : 30;
	});
	const hrefWith = (params: Record<string, string>) => {
		const url = new URL(page.url.href);
		for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
		return `${url.pathname}${url.search}`;
	};
	const setRange = (value: string) =>
		goto(hrefWith({ range: value }), { replace: true, reset: false });

	const tabs = $derived([
		{ id: 'overview', label: m.ledger_tab_overview(), href: hrefWith({ tab: 'overview' }) },
		{ id: 'nutrition', label: m.insights_tab_nutrition(), href: hrefWith({ tab: 'nutrition' }) },
		{ id: 'weight', label: m.insights_tab_weight(), href: hrefWith({ tab: 'weight' }) },
		{ id: 'sleep', label: m.insights_tab_sleep(), href: hrefWith({ tab: 'sleep' }) }
	]);
	const rangeOptions = $derived([
		{ value: '7', label: m.ledger_range_7_short(), description: m.ledger_range_7() },
		{ value: '30', label: m.ledger_range_30_short(), description: m.ledger_range_30() },
		{ value: '90', label: m.ledger_range_90_short(), description: m.ledger_range_90() }
	]);

	// The loader's "today" is the user's time zone; the client's is the fallback.
	const endDate = $derived(pageData.endDate ?? today());
	const rangeStart = $derived(shiftDate(endDate, -(rangeDays - 1)));
	const rangeEyebrow = $derived(formatRange(rangeStart, endDate));

	// --- Overview: the loader brings 90 days of daily rows; the range slices them ---

	const goals = $derived(pageData.dailyStatus.goals);
	const allRows = $derived(pageData.dailyStatus.data);
	const rangeRows = $derived(allRows.filter((d) => d.date >= rangeStart && d.date <= endDate));
	// The headline uses completed days only, so today's partial log never drags
	// down an average or adherence rate.
	const completedStart = $derived(shiftDate(endDate, -rangeDays));
	const completedEnd = $derived(shiftDate(endDate, -1));
	const completedRows = $derived(
		allRows.filter((d) => d.date >= completedStart && d.date <= completedEnd)
	);
	const daysWithEntries = $derived(filterDaysWithEntries(completedRows));
	const rangeDaysWithEntries = $derived(filterDaysWithEntries(rangeRows).length);
	const avgCalories = $derived(
		daysWithEntries.length > 0
			? daysWithEntries.reduce((sum, d) => sum + d.calories, 0) / daysWithEntries.length
			: null
	);
	const calorieGoal = $derived(goals?.calorieGoal ?? null);
	// Same rule and activity-adjusted daily goals as the adherence section.
	const calorieAdherence = $derived.by(() => {
		if (!goals) return null;
		return (
			summarizeGoalAdherence(completedRows, goals, {
				enabled: pageData.dailyStatus.activityGoalAdjustment,
				creditPercent: pageData.dailyStatus.activityCreditPercent
			}).macros.find((row) => row.key === 'calories') ?? null
		);
	});

	const nutritionCaption = $derived(
		m.ledger_insights_completed_period({
			count: rangeDays,
			period: formatRange(completedStart, completedEnd)
		})
	);

	const nutritionTiles = $derived<SummaryTile[]>([
		{
			label: m.insights_summary_avg_calories(),
			value: avgCalories === null ? '—' : formatKcal(avgCalories),
			hint: calorieGoal ? m.ledger_kcal_goal({ value: `${formatKcal(calorieGoal)} kcal` }) : null,
			accent: 'calories'
		},
		{
			label: m.insights_summary_calories_in_range(),
			value:
				calorieAdherence && calorieAdherence.eligible > 0
					? `${calorieAdherence.met}/${calorieAdherence.eligible}`
					: '—',
			hint: calorieAdherence ? m.insights_summary_calories_in_range_hint() : null
		},
		{
			label: m.insights_summary_days_with_entries(),
			value: `${daysWithEntries.length}/${completedRows.length}`
		},
		{
			label: m.insights_summary_streak(),
			value: m.insights_days_unit({ count: pageData.streaks.currentStreak.toString() })
		}
	]);

	const isPersonalBest = $derived(
		pageData.streaks.currentStreak > 0 &&
			pageData.streaks.currentStreak === pageData.streaks.longestStreak
	);

	// --- Meal distribution and top foods follow the range (30 days come with the page) ---

	type MealData = {
		mealType: string;
		calories: number;
		protein: number;
		carbs: number;
		fat: number;
		fiber: number;
	};

	type TopFood = {
		foodId: string | null;
		recipeId: string | null;
		foodName: string;
		count: number;
		calories: number;
		protein: number;
		carbs: number;
		fat: number;
		fiber: number;
	};

	// svelte-ignore state_referenced_locally
	let meals: MealData[] = $state(pageData.mealBreakdown);
	// svelte-ignore state_referenced_locally
	let foods: TopFood[] = $state(pageData.topFoods);
	let loadedRange = $state(30);
	let rangeLoading = $state(false);

	const loadRangeData = async (days: number) => {
		rangeLoading = true;
		try {
			const end = endDate;
			const [mealResult, foodResult] = await Promise.all([
				statsService.getMealBreakdown({ startDate: shiftDate(end, -(days - 1)), endDate: end }),
				statsService.getTopFoods(days, 10)
			]);
			if (mealResult) meals = mealResult.data;
			if (foodResult) foods = foodResult.data;
			loadedRange = days;
		} catch (err) {
			if (browser && navigator.onLine) {
				Sentry.captureException(err, { extra: { rangeDays: days } });
				toast.error(m.error_generic());
			}
		} finally {
			rangeLoading = false;
		}
	};

	$effect(() => {
		const days = rangeDays;
		if (days !== loadedRange) loadRangeData(days);
	});

	const mealRows = $derived(meals.filter((d) => d.calories > 0));
	const mealTotal = $derived(mealRows.reduce((sum, d) => sum + Math.round(d.calories), 0));
	// Meals are told apart by ink shades, in their order of the day.
	const MEAL_ORDER = ['Breakfast', 'Lunch', 'Dinner', 'Snacks'];
	const mealShade = (mealType: string) => {
		const index = MEAL_ORDER.indexOf(mealType);
		return inkShade(index === -1 ? MEAL_ORDER.length : index);
	};

	const foodHref = (food: TopFood) =>
		food.foodId ? `/foods/${food.foodId}` : food.recipeId ? `/recipes/${food.recipeId}` : undefined;

	// --- Weight tab ---

	type ChartPoint = {
		entry_date: string;
		weight_kg: number;
		moving_avg: number | null;
	};

	const live = useLiveQuery(() => weightService.entries(), [] as DexieWeightEntry[]);
	const entries = $derived(live.value);

	// svelte-ignore state_referenced_locally
	let weightChartData = $state<ChartPoint[]>(pageData.initialChartData as ChartPoint[]);
	let weightChartDays = $state(30);
	let weightLogOpen = $state(false);

	const loadWeightChart = async (days = rangeDays) => {
		const { data: apiData } = await api.GET('/api/weight', {
			params: { query: { from: shiftDate(endDate, -(days - 1)), to: endDate } }
		});
		if (apiData && 'data' in apiData) {
			weightChartData = apiData.data;
			weightChartDays = days;
		}
	};

	$effect(() => {
		const days = rangeDays;
		if (activeTab === 'weight' && days !== weightChartDays) loadWeightChart(days);
	});

	$effect(() => {
		weightService.refresh();
	});
</script>

<div class="flex flex-col gap-5">
	<ScreenHeader eyebrow={rangeEyebrow} title={m.nav_insights()}>
		{#snippet actions()}
			<SegmentedRange
				class="mr-3"
				options={rangeOptions}
				value={String(rangeDays)}
				onChange={setRange}
				label={m.ledger_insights_range()}
			/>
		{/snippet}
	</ScreenHeader>

	<UnderlineTabs {tabs} value={activeTab} label={m.ledger_insights_tabs()} />

	{#if !isDismissed('insights')}
		<HintCard
			id="insights"
			title={m.hint_insights_title()}
			text={m.hint_insights_body()}
			href="/help/insights"
		/>
	{/if}

	{#if activeTab === 'overview'}
		<RecapSection />

		<InsightsSummary tiles={nutritionTiles} caption={nutritionCaption} />

		<!-- Ledger groups in reading order; two balanced columns on a wide screen. -->
		<div class="pb-4 lg:columns-2 lg:gap-14">
			<OverviewSection
				class="mb-9 break-inside-avoid"
				title={m.insights_trends()}
				sectionId="trends"
				status={m.ledger_insights_range_days({ count: rangeDays })}
			>
				<TrendsChart rows={rangeRows} {goals} />
			</OverviewSection>

			<OverviewSection
				class="mb-9 break-inside-avoid"
				title={m.insights_goal_adherence()}
				sectionId="adherence"
				status={m.insights_days_with_entries({ count: rangeDaysWithEntries.toString() })}
			>
				<GoalAdherence
					rows={rangeRows}
					{goals}
					activityGoalAdjustment={pageData.dailyStatus.activityGoalAdjustment}
					activityCreditPercent={pageData.dailyStatus.activityCreditPercent}
				/>
			</OverviewSection>

			<OverviewSection
				class="mb-9 break-inside-avoid"
				title={m.insights_calendar()}
				sectionId="calendar"
			>
				<CalendarHeatmap
					initialDays={pageData.calendarDays}
					fallbackGoal={goals?.calorieGoal ?? null}
					activity={{
						enabled: pageData.dailyStatus.activityGoalAdjustment,
						creditPercent: pageData.dailyStatus.activityCreditPercent
					}}
				/>
			</OverviewSection>

			<OverviewSection
				class="mb-9 break-inside-avoid"
				title={m.insights_macro_balance()}
				sectionId="radar"
			>
				<MacroRadar rows={rangeRows} {goals} days={rangeDays} />
			</OverviewSection>

			<OverviewSection
				class="mb-9 break-inside-avoid"
				title={m.insights_logging_streak()}
				sectionId="streak"
				status={isPersonalBest ? m.streaks_personal_best() : null}
				statusTone="positive"
			>
				<StreakInsight initialStreaks={pageData.streaks} initialDays={pageData.streakDays} />
			</OverviewSection>

			<OverviewSection
				class="mb-9 break-inside-avoid"
				title={m.insights_dow_title()}
				sectionId="dow"
			>
				<DayOfWeekChart rows={rangeRows} {goals} />
			</OverviewSection>

			<OverviewSection
				class="mb-9 break-inside-avoid"
				title={m.insights_meal_distribution()}
				sectionId="meals"
			>
				{#if rangeLoading}
					<div class="h-56 rounded-lg bg-raised motion-safe:animate-pulse"></div>
				{:else if mealRows.length > 0}
					<!-- Meals as a split bar in ink shades with a row per meal, as on mobile. -->
					<HeroNumber
						value={formatKcal(mealTotal)}
						unit={m.ledger_insights_kcal_in_range()}
						size="figure"
						tone="ink"
					/>
					<MacroSplitBar
						label={m.ledger_insights_meal_split({
							values: mealRows
								.map(
									(row) =>
										`${mealLabel(row.mealType)} ${Math.round((row.calories / mealTotal) * 100)}%`
								)
								.join(', ')
						})}
						segments={mealRows.map((d) => ({ share: d.calories, color: mealShade(d.mealType) }))}
					/>
					<div class="flex flex-col">
						{#each mealRows as row (row.mealType)}
							{@const pct = mealTotal > 0 ? Math.round((row.calories / mealTotal) * 100) : 0}
							<LedgerRow
								label={mealLabel(row.mealType)}
								suffix="{pct}%"
								meta={macroLine(row, { withFiber: true })}
								value="{formatKcal(row.calories)} kcal"
								density="picker"
								labelSize="dense"
							>
								{#snippet leading()}
									<span
										class="size-2.5 shrink-0 rounded-[2px]"
										style:background-color={mealShade(row.mealType)}
										aria-hidden="true"
									></span>
								{/snippet}
							</LedgerRow>
						{/each}
					</div>
				{:else}
					<p class="type-body-dense text-ink-secondary">{m.insights_no_data()}</p>
				{/if}
			</OverviewSection>

			<OverviewSection
				class="mb-9 break-inside-avoid"
				title={m.insights_top_foods()}
				sectionId="topfoods"
			>
				{#if rangeLoading}
					<div class="h-56 rounded-lg bg-raised motion-safe:animate-pulse"></div>
				{:else if foods.length === 0}
					<p class="type-body-dense text-ink-secondary">{m.insights_no_data()}</p>
				{:else}
					<ol class="flex flex-col">
						{#each foods as food, i (food.foodId ?? food.recipeId ?? food.foodName)}
							<li>
								<LedgerRow
									label={food.foodName}
									caption="{formatKcal(food.calories)} kcal {m.insights_per_serving()}"
									meta={macroLine(food, { withFiber: true })}
									value={m.insights_times_logged({ count: food.count.toString() })}
									valueTone="ink"
									density="picker"
									labelSize="dense"
									href={foodHref(food)}
								>
									{#snippet leading()}
										<span class="type-meta w-5 shrink-0 text-ink-secondary">{i + 1}</span>
									{/snippet}
								</LedgerRow>
							</li>
						{/each}
					</ol>
				{/if}
			</OverviewSection>
		</div>
	{:else if activeTab === 'nutrition'}
		<div class="flex flex-col gap-10 pb-4">
			<AnalyticsGroupSection group="nutrition-patterns" {rangeDays} />
			<AnalyticsGroupSection group="nutrition-correlations" {rangeDays} />
		</div>
	{:else if activeTab === 'weight'}
		<div class="flex flex-col gap-10 pb-4">
			<div class="grid grid-cols-1 gap-x-14 gap-y-9 lg:grid-cols-2 lg:items-start">
				<LedgerSection title={m.nav_weight()} gap="loose" id="insights-weight">
					{#snippet trailing()}
						<SectionAction
							label={m.weight_log()}
							icon={Plus}
							onclick={() => (weightLogOpen = true)}
						/>
					{/snippet}
					<WeightHeadline {entries} size="figure" />
					<WeightChart data={weightChartData} showRange={false} />
				</LedgerSection>

				<LedgerSection
					title={m.weight_history()}
					total={entries.length}
					id="insights-weight-history"
				>
					{@const previewLimit = 7}
					<WeightHistoryList {entries} onChanged={() => loadWeightChart()} limit={previewLimit} />
					{#if entries.length > previewLimit}
						<LedgerRow
							label={m.weight_view_all({ count: String(entries.length) })}
							href="/weight"
							chevron
							divider={false}
						/>
					{/if}
				</LedgerSection>
			</div>

			<AnalyticsGroupSection group="weight-insights" {rangeDays} />
			<AnalyticsGroupSection group="weight-correlations" {rangeDays} />
		</div>
		<WeightLogForm bind:open={weightLogOpen} onLogged={() => loadWeightChart()} />
	{:else if activeTab === 'sleep'}
		<SleepTabContent {rangeDays} mode="tab" />
	{/if}
</div>
