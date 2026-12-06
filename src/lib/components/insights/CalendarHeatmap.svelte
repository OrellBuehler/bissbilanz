<script lang="ts">
	import * as Sentry from '@sentry/sveltekit';
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import HeaderAction from '$lib/components/ledger/HeaderAction.svelte';
	import { goto } from '$lib/i18n';
	import { statsService } from '$lib/services/stats-service.svelte';
	import { goalsService } from '$lib/services/goals-service.svelte';
	import { getMonthName, today } from '$lib/utils/dates';
	import { shortDayLabel } from '$lib/utils/ledger-dates';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import { heatmapStatus, type HeatmapStatus } from '$lib/utils/insights';
	import {
		adjustCalorieGoalForActivity,
		type ActivityAdjustmentOptions
	} from '$lib/utils/activity-goals';
	import { inkShade } from '$lib/colors';
	import * as m from '$lib/paraglide/messages';
	import { cn } from '$lib/utils';

	type CalendarDay = {
		calories: number;
		hasEntries: boolean;
		hasFast?: boolean;
		activityCalories?: number;
	};

	let {
		initialDays,
		fallbackGoal = null,
		activity = { enabled: false, creditPercent: 100 }
	}: {
		initialDays?: Record<string, CalendarDay>;
		/** The page's calorie goal, used until the cached goals have loaded. */
		fallbackGoal?: number | null;
		/** The user's activity goal adjustment: each day is judged against its raised goal. */
		activity?: ActivityAdjustmentOptions;
	} = $props();

	let currentYear = $state(new Date().getFullYear());
	let currentMonth = $state(new Date().getMonth());
	// svelte-ignore state_referenced_locally
	let days: Record<string, CalendarDay> = $state(initialDays ?? {});
	// svelte-ignore state_referenced_locally
	let loading = $state(!initialDays);
	let refreshing = $state(false);

	const goalsQuery = useLiveQuery(() => goalsService.goals(), undefined);
	const calorieGoal = $derived(goalsQuery.value?.calorieGoal ?? fallbackGoal ?? 0);
	const todayStr = today();

	const monthStr = $derived(`${currentYear}-${String(currentMonth + 1).padStart(2, '0')}`);

	const fetchData = async (ms: string) => {
		refreshing = true;
		try {
			const result = await statsService.getCalendarStats(ms);
			days = result ? result.days : {};
		} catch (e) {
			if (navigator.onLine)
				Sentry.captureException(e, { extra: { context: 'CalendarHeatmap.load' } });
			days = {};
		} finally {
			loading = false;
			refreshing = false;
		}
	};

	// svelte-ignore state_referenced_locally
	let initialized = !!initialDays;
	$effect(() => {
		const ms = monthStr;
		const now = new Date();
		const currentMonthStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
		if (initialized && ms === currentMonthStr) {
			initialized = false;
			return;
		}
		initialized = false;
		fetchData(ms);
	});

	function prevMonth() {
		if (currentMonth === 0) {
			currentMonth = 11;
			currentYear--;
		} else {
			currentMonth--;
		}
	}

	function nextMonth() {
		if (currentMonth === 11) {
			currentMonth = 0;
			currentYear++;
		} else {
			currentMonth++;
		}
	}

	const daysInMonth = $derived(new Date(currentYear, currentMonth + 1, 0).getDate());
	const startDow = $derived.by(() => {
		const dow = new Date(currentYear, currentMonth, 1).getDay();
		return dow === 0 ? 6 : dow - 1;
	});

	const calendarCells = $derived.by(() => {
		const cells: Array<{ date: string | null; day: number | null }> = [];
		for (let i = 0; i < startDow; i++) cells.push({ date: null, day: null });
		for (let d = 1; d <= daysInMonth; d++) {
			const date = `${monthStr}-${String(d).padStart(2, '0')}`;
			cells.push({ date, day: d });
		}
		return cells;
	});

	// Steps of ink instead of colours: lighter under the goal, mid on target, darker over it.
	const STEP: Record<HeatmapStatus, number | null> = {
		'under-high': 3,
		under: 2,
		'on-target': 1,
		over: -1,
		'over-high': 0,
		'no-goal': 2,
		none: null
	};
	const fill = (step: number | null) =>
		step === null
			? undefined
			: step === -1
				? 'color-mix(in oklab, var(--ink) 82%, transparent)'
				: inkShade(step);

	// The day's goal raised by its activity, the budget Today showed that day.
	const dayGoal = (date: string) =>
		adjustCalorieGoalForActivity(calorieGoal, days[date]?.activityCalories, activity) ?? 0;

	const statusOf = (date: string): HeatmapStatus => {
		const entry = days[date];
		if (!entry) return 'none';
		return heatmapStatus(entry.calories, entry.hasEntries, dayGoal(date));
	};
	const isDark = (status: HeatmapStatus) =>
		status === 'on-target' || status === 'over' || status === 'over-high';

	const statusLabel: Record<HeatmapStatus, () => string> = {
		'under-high': () => m.insights_under(),
		under: () => m.insights_under(),
		'on-target': () => m.insights_on_target(),
		over: () => m.insights_over(),
		'over-high': () => m.insights_over(),
		'no-goal': () => m.insights_no_goals(),
		none: () => m.insights_no_entries()
	};

	function cellLabel(date: string): string {
		const day = days[date];
		const parts = [shortDayLabel(date)];
		if (day?.hasEntries) {
			parts.push(`${Math.round(day.calories)} kcal`, statusLabel[statusOf(date)]());
			const bonus = calorieGoal > 0 ? dayGoal(date) - calorieGoal : 0;
			if (bonus > 0) parts.push(m.ledger_activity({ value: bonus }));
		} else {
			parts.push(m.insights_no_entries());
		}
		if (day?.hasFast) parts.push(m.insights_fast_logged());
		return parts.join(' · ');
	}

	const dayHeaders = [
		() => m.calendar_mon(),
		() => m.calendar_tue(),
		() => m.calendar_wed(),
		() => m.calendar_thu(),
		() => m.calendar_fri(),
		() => m.calendar_sat(),
		() => m.calendar_sun()
	];
</script>

<div class="flex items-center justify-between gap-2">
	<p class="type-unit text-ink">
		{getMonthName(currentMonth)} <span class="num">{currentYear}</span>
	</p>
	<div class="-mr-3 flex items-center">
		<HeaderAction label={m.calendar_previous_month()} icon={ChevronLeft} onclick={prevMonth} />
		<HeaderAction label={m.calendar_next_month()} icon={ChevronRight} onclick={nextMonth} />
	</div>
</div>

{#if loading}
	<div class="h-64 rounded-lg bg-raised motion-safe:animate-pulse"></div>
{:else}
	<div class="grid grid-cols-7 gap-1 transition-opacity" class:opacity-60={refreshing}>
		{#each dayHeaders as header, i (i)}
			<div class="type-label pb-1 text-center text-ink-secondary" aria-hidden="true">
				{header()}
			</div>
		{/each}

		{#each calendarCells as cell, i (cell.date ?? `pad-${i}`)}
			{#if cell.date}
				{@const status = statusOf(cell.date)}
				{@const dark = isDark(status)}
				<button
					type="button"
					class={cn(
						'relative flex aspect-square min-h-9 items-center justify-center rounded-[3px] font-mono text-[0.8125rem] transition-opacity hover:opacity-80',
						dark ? 'text-on-ink' : status === 'none' ? 'text-ink-secondary' : 'text-ink',
						cell.date === todayStr && 'outline-[1.5px] outline-offset-1 outline-ink outline-solid'
					)}
					style:background-color={fill(STEP[status])}
					aria-label={cellLabel(cell.date)}
					title={cellLabel(cell.date)}
					onclick={() => goto(`/?date=${cell.date}`)}
				>
					{cell.day}
					{#if days[cell.date]?.hasFast}
						<span
							class={cn(
								'absolute bottom-1 left-1/2 size-1 -translate-x-1/2 rounded-full',
								dark ? 'bg-on-ink' : 'bg-ink'
							)}
							aria-hidden="true"
						></span>
					{/if}
				</button>
			{:else}
				<div aria-hidden="true"></div>
			{/if}
		{/each}
	</div>

	<div class="type-label flex flex-wrap items-center gap-x-4 gap-y-2 text-ink-secondary">
		<span class="flex items-center gap-1.5">
			<span class="size-2.5 rounded-[2px]" style:background-color={inkShade(3)}></span>
			<span class="size-2.5 rounded-[2px]" style:background-color={inkShade(2)}></span>
			{m.insights_under()}
		</span>
		<span class="flex items-center gap-1.5">
			<span class="size-2.5 rounded-[2px]" style:background-color={inkShade(1)}></span>
			{m.insights_on_target()}
		</span>
		<span class="flex items-center gap-1.5">
			<span class="size-2.5 rounded-[2px]" style:background-color={fill(-1)}></span>
			<span class="size-2.5 rounded-[2px] bg-ink"></span>
			{m.insights_over()}
		</span>
		<span class="flex items-center gap-1.5">
			<span class="size-2.5 rounded-[2px] border border-ink-tertiary"></span>
			{m.insights_no_entries()}
		</span>
		<span class="flex items-center gap-1.5">
			<span class="size-1.5 rounded-full bg-ink"></span>
			{m.insights_fast_logged()}
		</span>
	</div>
{/if}
