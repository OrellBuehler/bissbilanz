<script lang="ts">
	import { browser } from '$app/env';
	import { toast } from 'svelte-sonner';
	import * as Sentry from '@sentry/sveltekit';
	import { Button } from '$lib/components/ui/button/index.js';
	import CollapsibleCard from '$lib/components/ui/collapsible-card/CollapsibleCard.svelte';
	import TrendsChart from '$lib/components/insights/TrendsChart.svelte';
	import GoalAdherence from '$lib/components/insights/GoalAdherence.svelte';
	import CalendarHeatmap from '$lib/components/insights/CalendarHeatmap.svelte';
	import MacroRadar from '$lib/components/insights/MacroRadar.svelte';
	import StreakInsight from '$lib/components/insights/StreakInsight.svelte';
	import DayOfWeekChart from '$lib/components/insights/DayOfWeekChart.svelte';
	import WeightLogForm from '$lib/components/weight/WeightLogForm.svelte';
	import WeightChart from '$lib/components/weight/WeightChart.svelte';
	import WeightHistoryList from '$lib/components/weight/WeightHistoryList.svelte';
	import SleepTabContent from '$lib/components/sleep/SleepTabContent.svelte';
	import AnalyticsGroupSection from '$lib/components/insights/AnalyticsGroupSection.svelte';
	import InsightsSummary from '$lib/components/insights/InsightsSummary.svelte';
	import { formatPeriod, type SummaryTile } from '$lib/insights/summary';
	import { filterDaysWithEntries } from '$lib/utils/insights';
	import { summarizeGoalAdherence } from '$lib/analytics/goal-adherence';
	import { weeklyWeightChange } from '$lib/analytics/tdee';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import { today, shiftDate, daysAgo, formatDateLabel } from '$lib/utils/dates';
	import { rangeLabel as formatRange } from '$lib/utils/ledger-dates';
	import ScreenHeader from '$lib/components/ledger/ScreenHeader.svelte';
	import SegmentedRange from '$lib/components/ledger/SegmentedRange.svelte';
	import UnderlineTabs from '$lib/components/ledger/UnderlineTabs.svelte';
	import LedgerSection from '$lib/components/ledger/LedgerSection.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import MacroSplitBar from '$lib/components/ledger/MacroSplitBar.svelte';
	import { macroLine } from '$lib/components/ledger/MacroLine.svelte';
	import { statsService } from '$lib/services/stats-service.svelte';
	import { weightService } from '$lib/services/weight-service.svelte';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import { MEAL_COLORS, DEFAULT_MEAL_COLOR } from '$lib/colors';
	import MacroValue from '$lib/components/shared/MacroValue.svelte';
	import { formatKcal, formatKg as formatKgValue } from '$lib/utils/number';
	import * as m from '$lib/paraglide/messages';
	import HintCard from '$lib/components/help/HintCard.svelte';
	import { isDismissed } from '$lib/stores/hints.svelte';
	import type { DexieWeightEntry } from '$lib/db/types';
	import type { PageData } from './$types';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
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
	const rangeEyebrow = $derived(formatRange(shiftDate(today(), -(rangeDays - 1)), today()));

	// --- Nutrition tab state ---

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

	type Range = 'today' | '7d' | '30d';
	let range: Range = $state('today');
	let data: MealData[] = $state(pageData.mealBreakdown);
	let mealLoading = $state(false);

	let topFoodsDays = $state(7);
	let foods: TopFood[] = $state(pageData.topFoods);
	let topFoodsLoading = $state(false);

	const getMealColor = (mealType: string) => MEAL_COLORS[mealType] ?? DEFAULT_MEAL_COLOR;

	const fetchData = async (r: Range) => {
		mealLoading = true;
		try {
			const todayStr = today();
			const query: { date?: string; startDate?: string; endDate?: string } = {};
			if (r === 'today') {
				query.date = todayStr;
			} else {
				const days = r === '7d' ? 6 : 29;
				query.startDate = shiftDate(todayStr, -days);
				query.endDate = todayStr;
			}
			const result = await statsService.getMealBreakdown(query);
			if (result) {
				data = result.data;
			}
		} catch (err) {
			data = [];
			if (browser && navigator.onLine) {
				Sentry.captureException(err, { extra: { range: r } });
				toast.error(m.error_generic());
			}
		} finally {
			mealLoading = false;
		}
	};

	const loadTopFoods = async () => {
		topFoodsLoading = true;
		try {
			const result = await statsService.getTopFoods(topFoodsDays, 10);
			if (result) {
				foods = result.data;
			}
		} catch (err) {
			if (browser && navigator.onLine) {
				Sentry.captureException(err, { extra: { topFoodsDays } });
				toast.error(m.error_generic());
			}
		} finally {
			topFoodsLoading = false;
		}
	};

	let mealInitialized = true;
	$effect(() => {
		const r = range;
		if (mealInitialized && r === 'today') {
			mealInitialized = false;
			return;
		}
		mealInitialized = false;
		fetchData(r);
	});

	let topFoodsInitialized = true;
	$effect(() => {
		const d = topFoodsDays;
		if (topFoodsInitialized && d === 7) {
			topFoodsInitialized = false;
			return;
		}
		topFoodsInitialized = false;
		loadTopFoods();
	});

	const chartData = $derived(
		data
			.filter((d) => d.calories > 0)
			.map((d) => ({
				key: d.mealType,
				label: d.mealType,
				value: Math.round(d.calories)
			}))
	);

	const totalCalories = $derived(chartData.reduce((sum, d) => sum + d.value, 0));
	const hasData = $derived(chartData.length > 0);

	const rangeLabel = (r: Range) => {
		if (r === 'today') return m.insights_today();
		if (r === '7d') return m.insights_7d();
		return m.insights_30d();
	};

	// --- Weight tab state ---

	type ChartPoint = {
		entry_date: string;
		weight_kg: number;
		moving_avg: number | null;
	};

	const live = useLiveQuery(() => weightService.entries(), [] as DexieWeightEntry[]);
	const entries = $derived(live.value);

	let weightChartData = $state<ChartPoint[]>(pageData.initialChartData as ChartPoint[]);
	let weightLoading = $state(false);

	let chartFrom = $state(daysAgo(30));
	let chartTo = $state(today());

	const latestEntry = $derived(entries[0] ?? null);
	const formatKg = (value: number | null) => (value == null ? '—' : `${formatKgValue(value)} kg`);

	const loadWeightChart = async () => {
		const { data: apiData } = await api.GET('/api/weight', {
			params: { query: { from: chartFrom, to: chartTo } }
		});
		if (apiData && 'data' in apiData) {
			weightChartData = apiData.data;
		}
	};

	const handleRangeChange = (from: string, to: string) => {
		chartFrom = from;
		chartTo = to;
		loadWeightChart();
	};

	$effect(() => {
		weightService.refresh();
	});

	// --- Headline tiles (derived from data the page already loaded) ---

	const headlineDays = $derived(pageData.headline.days);
	const daysWithEntries = $derived(filterDaysWithEntries(headlineDays));
	const avgCalories = $derived(
		daysWithEntries.length > 0
			? daysWithEntries.reduce((sum, d) => sum + d.calories, 0) / daysWithEntries.length
			: null
	);
	const calorieGoal = $derived(pageData.dailyStatus.goals?.calorieGoal ?? null);
	// Same rule and activity-adjusted daily goals as the adherence card.
	const calorieAdherence = $derived.by(() => {
		const goals = pageData.dailyStatus.goals;
		if (!goals) return null;
		return (
			summarizeGoalAdherence(headlineDays, goals, {
				enabled: pageData.dailyStatus.activityGoalAdjustment,
				creditPercent: pageData.dailyStatus.activityCreditPercent
			}).macros.find((row) => row.key === 'calories') ?? null
		);
	});

	const nutritionCaption = $derived(
		m.insights_summary_period_completed({
			period: formatPeriod(pageData.headline.start, pageData.headline.end)
		})
	);

	const nutritionTiles = $derived<SummaryTile[]>([
		{
			label: m.insights_summary_avg_calories(),
			value: avgCalories === null ? '—' : formatKcal(avgCalories),
			hint: calorieGoal ? `${m.goals_calories()}: ${formatKcal(calorieGoal)}` : null,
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
			value: `${daysWithEntries.length}/${headlineDays.length}`
		},
		{
			label: m.insights_summary_streak(),
			value: m.insights_days_unit({ count: pageData.streaks.currentStreak.toString() })
		}
	]);

	// The headline stays on the loader's fixed 30-day window; the chart below
	// has its own adjustable range.
	const headlineWeights = $derived(pageData.initialChartData as ChartPoint[]);
	const weeklyRate = $derived(
		weeklyWeightChange(headlineWeights.map((p) => ({ date: p.entry_date, weightKg: p.weight_kg })))
	);
	const headlineTrend = $derived(
		[...headlineWeights].reverse().find((point) => point.moving_avg != null)?.moving_avg ?? null
	);
	const lastWeighIn = $derived(headlineWeights.at(-1)?.entry_date ?? null);

	const weightTiles = $derived<SummaryTile[]>([
		{
			label: m.insights_summary_latest_weight(),
			value: formatKg(latestEntry?.weightKg ?? null),
			hint: latestEntry ? formatDateLabel(latestEntry.entryDate) : null
		},
		{ label: m.insights_summary_weight_trend(), value: formatKg(headlineTrend) },
		{
			label: m.insights_summary_weekly_rate(),
			value:
				weeklyRate === null ? '—' : `${weeklyRate > 0 ? '+' : ''}${formatKgValue(weeklyRate)} kg`,
			hint: m.insights_summary_weekly_rate_hint()
		},
		{
			label: m.insights_summary_weight_entries(),
			value: headlineWeights.length.toString(),
			hint: lastWeighIn
				? m.insights_summary_last_weigh_in({ date: formatDateLabel(lastWeighIn) })
				: null
		}
	]);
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
		<InsightsSummary tiles={nutritionTiles} caption={nutritionCaption} />

		<CollapsibleCard title={m.insights_trends()} sectionId="trends">
			<TrendsChart initialData={pageData.dailyStatus} />
		</CollapsibleCard>

		<CollapsibleCard title={m.insights_logging_streak()} sectionId="streak">
			<StreakInsight initialStreaks={pageData.streaks} initialDays={pageData.streakDays} />
		</CollapsibleCard>

		<CollapsibleCard title={m.insights_dow_title()} sectionId="dow">
			<DayOfWeekChart initialData={pageData.dailyStatus} />
		</CollapsibleCard>

		<CollapsibleCard title={m.insights_goal_adherence()} sectionId="adherence">
			<GoalAdherence initialData={pageData.dailyStatus} />
		</CollapsibleCard>

		<CollapsibleCard title={m.insights_calendar()} sectionId="calendar">
			<CalendarHeatmap initialDays={pageData.calendarDays} />
		</CollapsibleCard>

		<CollapsibleCard title={m.insights_macro_balance()} sectionId="radar">
			<MacroRadar initialData={pageData.dailyStatus} />
		</CollapsibleCard>

		<CollapsibleCard title={m.insights_meal_distribution()} sectionId="meals">
			<div class="space-y-3">
				<div class="flex justify-end">
					<div class="flex gap-1">
						{#each ['today', '7d', '30d'] as r (r)}
							<Button
								variant={range === r ? 'default' : 'outline'}
								size="sm"
								onclick={() => (range = r as Range)}
							>
								{rangeLabel(r as Range)}
							</Button>
						{/each}
					</div>
				</div>

				{#if mealLoading}
					<div
						class="text-muted-foreground flex h-[250px] items-center justify-center text-sm sm:h-[300px]"
					>
						{m.add_food_loading()}
					</div>
				{:else if hasData}
					<!-- Meals as a split bar in ink shades with a row per meal, as on mobile. -->
					<div class="flex flex-col gap-3">
						<div class="flex items-baseline gap-2.5">
							<span class="type-figure text-ink">{formatKcal(totalCalories)}</span>
							<span class="type-body-dense text-ink">{m.foods_kcal()}</span>
						</div>
						<MacroSplitBar
							label={m.insights_meal_distribution()}
							segments={chartData.map((d) => ({ share: d.value, color: getMealColor(d.key) }))}
						/>
						<div class="flex flex-col">
							{#each data.filter((d) => d.calories > 0) as row (row.mealType)}
								{@const pct =
									totalCalories > 0 ? Math.round((row.calories / totalCalories) * 100) : 0}
								<LedgerRow
									label={row.mealType}
									meta={macroLine(row, { withFiber: true })}
									value="{formatKcal(row.calories)} · {pct}%"
									density="picker"
									labelSize="dense"
								>
									{#snippet leading()}
										<span
											class="size-2.5 shrink-0 rounded-[2px]"
											style:background-color={getMealColor(row.mealType)}
											aria-hidden="true"
										></span>
									{/snippet}
								</LedgerRow>
							{/each}
						</div>
					</div>
				{:else}
					<div
						class="text-muted-foreground flex h-[250px] items-center justify-center text-sm sm:h-[300px]"
					>
						{m.insights_no_data()}
					</div>
				{/if}
			</div>
		</CollapsibleCard>

		<CollapsibleCard title={m.insights_top_foods()} sectionId="topfoods">
			<div class="space-y-3">
				<div class="flex justify-end">
					<div class="flex gap-1">
						<Button
							variant={topFoodsDays === 7 ? 'default' : 'outline'}
							size="sm"
							onclick={() => (topFoodsDays = 7)}
						>
							{m.insights_7d()}
						</Button>
						<Button
							variant={topFoodsDays === 30 ? 'default' : 'outline'}
							size="sm"
							onclick={() => (topFoodsDays = 30)}
						>
							{m.insights_30d()}
						</Button>
					</div>
				</div>

				{#if topFoodsLoading}
					<div class="flex justify-center py-8">
						<div
							class="border-muted-foreground/30 border-t-muted-foreground h-6 w-6 animate-spin rounded-full border-2"
						></div>
					</div>
				{:else if foods.length === 0}
					<p class="text-muted-foreground py-8 text-center text-sm">{m.insights_no_data()}</p>
				{:else}
					<div class="space-y-3">
						{#each foods as food, i}
							<div class="flex items-center gap-3 rounded-lg border p-3">
								<span
									class="bg-muted text-muted-foreground flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
								>
									{i + 1}
								</span>
								<div class="min-w-0 flex-1">
									<div class="flex items-baseline justify-between gap-2">
										<p class="truncate text-sm font-medium">{food.foodName}</p>
										<span class="shrink-0 text-sm font-semibold tabular-nums">
											<MacroValue macro="calories" value={food.calories} unit="kcal" />
										</span>
									</div>
									<div class="mt-0.5 text-xs text-muted-foreground">
										{m.insights_times_logged({ count: food.count.toString() })} &middot; {formatKcal(
											food.calories
										)}
										kcal {m.insights_per_serving()}
									</div>
									<div class="mt-1.5 flex gap-3 text-xs tabular-nums">
										<MacroValue macro="protein" value={food.protein} suffix="P" />
										<MacroValue macro="carbs" value={food.carbs} suffix="C" />
										<MacroValue macro="fat" value={food.fat} suffix="F" />
										<MacroValue macro="fiber" value={food.fiber} suffix="Fi" />
									</div>
								</div>
							</div>
						{/each}
					</div>
				{/if}
			</div>
		</CollapsibleCard>
	{:else if activeTab === 'nutrition'}
		<div class="flex flex-col gap-10 pb-4">
			<AnalyticsGroupSection group="nutrition-patterns" {rangeDays} />
			<AnalyticsGroupSection group="nutrition-correlations" {rangeDays} />
		</div>
	{:else if activeTab === 'weight'}
		<div class="flex flex-col gap-8 pb-4">
			<InsightsSummary tiles={weightTiles} caption={m.insights_summary_period_last_30()} />

			<LedgerSection title={m.weight_log()} gap="tight">
				<WeightLogForm onLogged={() => loadWeightChart()} />
			</LedgerSection>

			{#if weightLoading}
				<div class="h-[360px] rounded-xl bg-raised motion-safe:animate-pulse"></div>
			{:else}
				<LedgerSection title={m.weight_chart()} gap="tight">
					<WeightChart data={weightChartData} onRangeChange={handleRangeChange} />
				</LedgerSection>

				<LedgerSection title={m.weight_history()} total={entries.length} gap="tight">
					{@const previewLimit = 7}
					<WeightHistoryList {entries} onChanged={() => loadWeightChart()} limit={previewLimit} />
					{#if entries.length > previewLimit}
						<Button variant="link" href="/weight" class="self-start">
							{m.weight_view_all({ count: String(entries.length) })}
							<ArrowRight class="size-3.5" />
						</Button>
					{/if}
				</LedgerSection>
			{/if}

			<AnalyticsGroupSection group="weight-insights" {rangeDays} />
			<AnalyticsGroupSection group="weight-correlations" {rangeDays} />
		</div>
	{:else if activeTab === 'sleep'}
		<div class="flex justify-end">
			<Button variant="link" href="/sleep">
				{m.sleep_open_page()}
				<ArrowRight class="size-3.5" />
			</Button>
		</div>
		<SleepTabContent {rangeDays} />
	{/if}
</div>
