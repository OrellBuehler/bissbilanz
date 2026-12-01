<script lang="ts">
	import Calendar, { dayStatusFor, type DayStatus } from '$lib/components/history/Calendar.svelte';
	import CalorieTrendChart from '$lib/components/charts/CalorieTrendChart.svelte';
	import MacroBreakdownChart from '$lib/components/charts/MacroBreakdownChart.svelte';
	import ScreenHeader from '$lib/components/ledger/ScreenHeader.svelte';
	import HeaderAction from '$lib/components/ledger/HeaderAction.svelte';
	import SectionHeader from '$lib/components/ledger/SectionHeader.svelte';
	import LedgerSection from '$lib/components/ledger/LedgerSection.svelte';
	import HeroNumber from '$lib/components/ledger/HeroNumber.svelte';
	import MacroColumns, { type MacroColumn } from '$lib/components/ledger/MacroColumns.svelte';
	import SegmentedRange from '$lib/components/ledger/SegmentedRange.svelte';
	import NumText from '$lib/components/ledger/NumText.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import type { MacroTotals } from '$lib/utils/nutrition';
	import { MACRO_BAR_CLASS } from '$lib/utils/colors';
	import { formatGrams, formatKcal } from '$lib/utils/number';
	import { today as todayIso, daysAgo } from '$lib/utils/dates';
	import { getLocale } from '$lib/paraglide/runtime';
	import { goto } from '$app/navigation';
	import { api } from '$lib/api/client';
	import * as m from '$lib/paraglide/messages';
	import { browser } from '$app/env';
	import * as Sentry from '@sentry/sveltekit';
	import HintCard from '$lib/components/help/HintCard.svelte';
	import { isDismissed } from '$lib/stores/hints.svelte';
	import { cn } from '$lib/utils';

	type MacroKey = 'protein' | 'carbs' | 'fat' | 'fiber';
	type Range = '7d' | '30d' | '90d' | 'custom';

	let { data } = $props();

	const now = new Date();
	const initialYear = now.getFullYear();
	const initialMonth = now.getMonth();
	let year = $state(initialYear);
	let month = $state(initialMonth);
	// svelte-ignore state_referenced_locally
	let weeklyStats: MacroTotals | null = $state(data.weeklyStats);
	// svelte-ignore state_referenced_locally
	let monthlyStats: MacroTotals | null = $state(data.monthlyStats);
	// svelte-ignore state_referenced_locally
	let chartData: Array<{ date: string } & MacroTotals> = $state(data.chartData);
	// svelte-ignore state_referenced_locally
	let calorieGoal: number | undefined = $state(data.calorieGoal ?? undefined);
	let chartLoading = $state(false);
	// svelte-ignore state_referenced_locally
	let calendarDays: Record<string, { calories: number; hasEntries: boolean }> = $state(
		data.calendarDays
	);
	// svelte-ignore state_referenced_locally
	let goalsCalorieGoal: number | null = $state(data.calorieGoal);
	// svelte-ignore state_referenced_locally
	let notedDates: string[] = $state(data.notedDates ?? []);
	let macroVisibility = $state<Record<MacroKey, boolean>>({
		protein: true,
		carbs: true,
		fat: true,
		fiber: true
	});
	let range = $state<Range>('7d');
	let customStart = $state('');
	let customEnd = $state('');

	const todayDate = todayIso();
	const monthPrefix = $derived(`${year}-${String(month + 1).padStart(2, '0')}`);

	const macroLegendItems = [
		{ key: 'protein', label: () => m.macro_protein() },
		{ key: 'carbs', label: () => m.macro_carbs() },
		{ key: 'fat', label: () => m.macro_fat() },
		{ key: 'fiber', label: () => m.macro_fiber() }
	] as const satisfies Array<{ key: MacroKey; label: () => string }>;

	const dayStatus: Record<string, DayStatus> = $derived.by(() => {
		const status: Record<string, DayStatus> = {};
		for (const [date, day] of Object.entries(calendarDays)) {
			if (!day.hasEntries) continue;
			status[date] = dayStatusFor(day.calories, goalsCalorieGoal);
		}
		return status;
	});

	// The shown month's figures, as on mobile: days logged, goals met, average calories.
	const monthFigures = $derived.by(() => {
		const logged = Object.entries(calendarDays).filter(
			([date, day]) => date.startsWith(monthPrefix) && day.hasEntries
		);
		const goalsMet = logged.filter(([date]) => dayStatus[date] === 'on-target').length;
		const average =
			logged.length > 0
				? logged.reduce((sum, [, day]) => sum + day.calories, 0) / logged.length
				: 0;
		return { logged: logged.length, goalsMet, average };
	});

	const monthTitle = $derived(
		new Intl.DateTimeFormat(getLocale() === 'de' ? 'de-DE' : 'en-GB', {
			month: 'long',
			year: 'numeric',
			timeZone: 'UTC'
		}).format(new Date(Date.UTC(year, month, 1)))
	);

	const visibleMacroKeys = $derived(
		(Object.keys(macroVisibility) as MacroKey[]).filter((key) => macroVisibility[key])
	);

	const toggleMacro = (key: MacroKey) => {
		macroVisibility[key] = !macroVisibility[key];
	};

	const averageColumns = (stats: MacroTotals): MacroColumn[] =>
		macroLegendItems.map(({ key, label }) => ({
			key,
			label: label(),
			value: formatGrams(stats[key]),
			suffix: ' g'
		}));

	const loadChartData = async (startDate: string, endDate: string) => {
		chartLoading = true;
		try {
			const { data: result } = await api.GET('/api/stats/daily', {
				params: { query: { startDate, endDate } }
			});
			if (!result) return;
			chartData = result.data ?? [];
			calorieGoal = result.goals?.calorieGoal ?? undefined;
		} catch (err) {
			// Chart data is unavailable offline — only report unexpected failures
			if (!(browser && !navigator.onLine)) {
				Sentry.captureException(err, { extra: { startDate, endDate } });
			}
		} finally {
			chartLoading = false;
		}
	};

	const loadCalendarData = async (y: number, mo: number) => {
		const monthStr = `${y}-${String(mo + 1).padStart(2, '0')}`;
		try {
			const { data: result } = await api.GET('/api/stats/calendar', {
				params: { query: { month: monthStr } }
			});
			if (!result) return;
			calendarDays = result.days ?? {};
			notedDates = result.notedDates ?? [];
		} catch (err) {
			// Calendar data is unavailable offline — only report unexpected failures
			if (!(browser && !navigator.onLine)) {
				Sentry.captureException(err, { extra: { month: monthStr } });
			}
		}
	};

	const selectRange = (value: string) => {
		range = value as Range;
		if (range === '7d') void loadChartData(daysAgo(7), todayDate);
		else if (range === '30d') void loadChartData(daysAgo(30), todayDate);
		else if (range === '90d') void loadChartData(daysAgo(90), todayDate);
	};

	const applyCustomRange = () => {
		if (customStart && customEnd && customStart <= customEnd) {
			void loadChartData(customStart, customEnd);
		}
	};

	const prevMonth = () => {
		if (month === 0) {
			month = 11;
			year--;
		} else {
			month--;
		}
	};

	const nextMonth = () => {
		if (month === 11) {
			month = 0;
			year++;
		} else {
			month++;
		}
	};

	const goToDay = (date: string) => {
		void goto(`/history/${date}`);
	};

	$effect(() => {
		if (year !== initialYear || month !== initialMonth) {
			void loadCalendarData(year, month);
		}
	});
</script>

<svelte:head>
	<title>{m.history_title()} — {m.app_title()}</title>
</svelte:head>

{#snippet average(title: string, stats: MacroTotals | null)}
	<section class="flex flex-col gap-4" aria-label={title}>
		<SectionHeader {title} level={2} />
		{#if stats}
			<HeroNumber
				value={formatKcal(stats.calories)}
				unit={m.ledger_kcal()}
				size="figure"
				tone="ink"
			/>
			<MacroColumns columns={averageColumns(stats)} />
		{:else}
			<p class="type-label text-ink-secondary">{m.history_loading()}</p>
		{/if}
	</section>
{/snippet}

<div class="flex flex-col gap-[22px]">
	<ScreenHeader eyebrow={m.history_title()} title={monthTitle}>
		{#snippet actions()}
			<HeaderAction label={m.calendar_previous_month()} icon={ChevronLeft} onclick={prevMonth} />
			<HeaderAction label={m.calendar_next_month()} icon={ChevronRight} onclick={nextMonth} />
		{/snippet}
	</ScreenHeader>

	{#if !isDismissed('logging')}
		<HintCard
			id="logging"
			title={m.hint_logging_title()}
			text={m.hint_logging_body()}
			href="/help/logging"
		/>
	{/if}

	<div class="grid gap-x-14 gap-y-[30px] lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]">
		<div class="flex min-w-0 flex-col gap-[30px]">
			<Calendar
				{year}
				{month}
				days={calendarDays}
				{dayStatus}
				{notedDates}
				today={todayDate}
				onDayClick={goToDay}
			/>

			<section class="flex flex-col gap-3" aria-labelledby="month-figures">
				<SectionHeader id="month-figures" title={monthTitle} />
				<dl class="grid grid-cols-3 gap-x-3.5 gap-y-1.5">
					<div class="flex flex-col gap-1.5">
						<dt class="text-xs text-ink-secondary">{m.ledger_day_days_logged()}</dt>
						<dd class="type-value text-ink">{monthFigures.logged}</dd>
					</div>
					<div class="flex flex-col gap-1.5">
						<dt class="text-xs text-ink-secondary">{m.ledger_day_goals_met()}</dt>
						<dd class="type-value text-ink">{monthFigures.goalsMet}</dd>
					</div>
					<div class="flex flex-col gap-1.5">
						<dt class="text-xs text-ink-secondary">{m.ledger_day_avg_kcal()}</dt>
						<dd class="type-value text-ink">
							{formatKcal(monthFigures.average)}<span class="text-xs font-normal text-ink-secondary"
								>{` ${m.ledger_kcal()}`}</span
							>
						</dd>
					</div>
				</dl>
			</section>
		</div>

		<div class="flex min-w-0 flex-col gap-[30px]">
			{@render average(m.history_weekly(), weeklyStats)}
			{@render average(m.history_monthly(), monthlyStats)}
		</div>
	</div>

	<div class="flex flex-col gap-3 pt-2">
		<div class="flex flex-wrap items-center gap-2.5">
			<SegmentedRange
				label={m.ledger_insights_range()}
				value={range === 'custom' ? '' : range}
				options={[
					{ value: '7d', label: m.ledger_range_7_short(), description: m.ledger_range_7() },
					{ value: '30d', label: m.ledger_range_30_short(), description: m.ledger_range_30() },
					{ value: '90d', label: m.ledger_range_90_short(), description: m.ledger_range_90() }
				]}
				onChange={selectRange}
			/>
			<Button
				variant={range === 'custom' ? 'default' : 'outline'}
				size="sm"
				aria-pressed={range === 'custom'}
				onclick={() => (range = 'custom')}
			>
				{m.ledger_day_custom_range()}
			</Button>
		</div>
		{#if range === 'custom'}
			<div class="grid max-w-md grid-cols-2 gap-3">
				<div class="grid gap-1.5">
					<Label for="history-range-start">{m.charts_start_date()}</Label>
					<Input
						id="history-range-start"
						type="date"
						max={customEnd || todayDate}
						bind:value={customStart}
						onchange={applyCustomRange}
					/>
				</div>
				<div class="grid gap-1.5">
					<Label for="history-range-end">{m.charts_end_date()}</Label>
					<Input
						id="history-range-end"
						type="date"
						min={customStart}
						max={todayDate}
						bind:value={customEnd}
						onchange={applyCustomRange}
					/>
				</div>
			</div>
		{/if}
	</div>

	<div class="grid gap-x-14 gap-y-[30px] xl:grid-cols-2" aria-busy={chartLoading}>
		<LedgerSection title={m.charts_calories_trend()} gap="loose">
			{#snippet trailing()}
				{#if calorieGoal}
					<span class="type-label flex h-9 items-center text-ink-secondary">
						<span
							><NumText
								format={(v) => m.ledger_kcal_goal({ value: v })}
								value={formatKcal(calorieGoal)}
							/></span
						>
					</span>
				{/if}
			{/snippet}
			<div class="h-[236px]">
				{#if chartLoading}
					<p class="type-label py-6 text-ink-secondary" aria-live="polite">{m.history_loading()}</p>
				{:else if chartData.length > 0}
					<CalorieTrendChart data={chartData} {calorieGoal} />
				{:else}
					<p class="type-label py-6 text-ink-secondary">{m.charts_no_data()}</p>
				{/if}
			</div>
		</LedgerSection>

		<LedgerSection title={m.charts_macro_breakdown()} gap="loose">
			<div class="-mt-2 -ml-1.5 flex flex-wrap gap-x-1">
				{#each macroLegendItems as item (item.key)}
					<button
						type="button"
						aria-pressed={macroVisibility[item.key]}
						class={cn(
							'type-label flex h-8 items-center gap-1.5 rounded-md px-1.5 transition-colors hover:bg-raised',
							macroVisibility[item.key] ? 'text-ink' : 'text-ink-tertiary'
						)}
						onclick={() => toggleMacro(item.key)}
					>
						<span
							class={cn(
								'h-[3px] w-3 rounded-[2px]',
								macroVisibility[item.key] ? MACRO_BAR_CLASS[item.key] : 'bg-hairline'
							)}
						></span>
						{item.label()}
					</button>
				{/each}
			</div>
			<div class="h-[236px]">
				{#if chartLoading}
					<p class="type-label py-6 text-ink-secondary" aria-live="polite">{m.history_loading()}</p>
				{:else if chartData.length > 0}
					<MacroBreakdownChart data={chartData} visibleKeys={visibleMacroKeys} />
				{:else}
					<p class="type-label py-6 text-ink-secondary">{m.charts_no_data()}</p>
				{/if}
			</div>
		</LedgerSection>
	</div>
</div>
