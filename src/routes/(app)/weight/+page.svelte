<script lang="ts">
	import Plus from '@lucide/svelte/icons/plus';
	import ChartLine from '@lucide/svelte/icons/chart-line';
	import ScreenHeader from '$lib/components/ledger/ScreenHeader.svelte';
	import HeaderAction from '$lib/components/ledger/HeaderAction.svelte';
	import LedgerSection from '$lib/components/ledger/LedgerSection.svelte';
	import WeightChart from '$lib/components/weight/WeightChart.svelte';
	import WeightHeadline from '$lib/components/weight/WeightHeadline.svelte';
	import WeightHistoryList from '$lib/components/weight/WeightHistoryList.svelte';
	import WeightLogForm from '$lib/components/weight/WeightLogForm.svelte';
	import WeightGoalCard from '$lib/components/weight/WeightGoalCard.svelte';
	import { weightService } from '$lib/services/weight-service.svelte';
	import { goalsService } from '$lib/services/goals-service.svelte';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import { api } from '$lib/api/client';
	import { computeWeightStats, computeGoalProjection } from '$lib/analytics/weight-goal';
	import { today, daysAgo } from '$lib/utils/dates';
	import { headerDayLabel } from '$lib/utils/ledger-dates';
	import * as m from '$lib/paraglide/messages';
	import type { DexieWeightEntry } from '$lib/db/types';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	type ChartPoint = { entry_date: string; weight_kg: number; moving_avg: number | null };

	const live = useLiveQuery(() => weightService.entries(), [] as DexieWeightEntry[]);
	const entries = $derived(live.value);
	const cachedGoals = useLiveQuery(() => goalsService.goals(), undefined);

	// svelte-ignore state_referenced_locally
	let chartData = $state<ChartPoint[]>(data.initialChartData as ChartPoint[]);
	let chartFrom = $state(daysAgo(30));
	let chartTo = $state(today());
	let logOpen = $state(false);

	$effect(() => {
		weightService.refresh();
		goalsService.refresh();
	});

	const loadChart = async () => {
		const { data: apiData } = await api.GET('/api/weight', {
			params: { query: { from: chartFrom, to: chartTo } }
		});
		if (apiData && 'data' in apiData) chartData = apiData.data;
	};

	const handleRangeChange = (from: string, to: string) => {
		chartFrom = from;
		chartTo = to;
		loadChart();
	};

	const stats = $derived(computeWeightStats(entries));

	const target = $derived({
		targetWeightKg: cachedGoals.value?.targetWeightKg ?? data.target.targetWeightKg ?? null,
		targetDate: cachedGoals.value?.targetDate ?? data.target.targetDate ?? null
	});

	const projection = $derived(
		computeGoalProjection({
			currentWeightKg: stats.average7Kg ?? stats.latestKg,
			targetWeightKg: target.targetWeightKg,
			targetDate: target.targetDate,
			ratePerWeekKg: stats.ratePerWeekKg,
			asOf: today()
		})
	);
</script>

<svelte:head>
	<title>{m.weight_page_title()}</title>
</svelte:head>

<div class="flex flex-col gap-6 pb-8">
	<ScreenHeader
		title={m.nav_weight()}
		eyebrow={stats.latestDate ? headerDayLabel(stats.latestDate) : undefined}
	>
		{#snippet actions()}
			<HeaderAction
				label={m.weight_log()}
				icon={Plus}
				tone="accent"
				onclick={() => (logOpen = true)}
			/>
			<HeaderAction label={m.insights_tab_weight()} icon={ChartLine} href="/insights?tab=weight" />
		{/snippet}
	</ScreenHeader>

	<!-- The figure and chart on the left; target and entries as ledgers on the right. -->
	<div class="grid grid-cols-1 gap-x-14 gap-y-10 xl:grid-cols-[minmax(0,1fr)_30rem] xl:items-start">
		<div class="flex min-w-0 flex-col gap-8">
			<WeightHeadline {entries} />
			<WeightChart data={chartData} onRangeChange={handleRangeChange} />
		</div>
		<div class="flex min-w-0 flex-col gap-10">
			<WeightGoalCard {projection} />
			<LedgerSection title={m.weight_history()} total={entries.length} id="weight-history">
				<WeightHistoryList {entries} onChanged={() => loadChart()} />
			</LedgerSection>
		</div>
	</div>
</div>

<WeightLogForm bind:open={logOpen} onLogged={() => loadChart()} />
