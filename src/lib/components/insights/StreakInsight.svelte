<script lang="ts">
	import { statsService } from '$lib/services/stats-service.svelte';
	import { today, shiftDate } from '$lib/utils/dates';
	import { shortDateTick } from '$lib/components/charts/ledger-chart';
	import * as Sentry from '@sentry/sveltekit';
	import * as m from '$lib/paraglide/messages';
	import type { CalendarDay } from '$lib/utils/insights';
	import { cn } from '$lib/utils';

	type Streaks = {
		currentStreak: number;
		longestStreak: number;
	};

	let {
		initialStreaks,
		initialDays
	}: { initialStreaks?: Streaks; initialDays?: Record<string, CalendarDay> } = $props();

	// svelte-ignore state_referenced_locally
	let streaks = $state<Streaks>(initialStreaks ?? { currentStreak: 0, longestStreak: 0 });
	// svelte-ignore state_referenced_locally
	let days: Record<string, CalendarDay> = $state(initialDays ?? {});
	// svelte-ignore state_referenced_locally
	let loading = $state(!initialStreaks);

	const todayStr = today();
	const recentDates = Array.from({ length: 28 }, (_, i) => shiftDate(todayStr, i - 27));
	const loggedCount = $derived(recentDates.filter((d) => days[d]?.hasEntries).length);

	const fetchData = async () => {
		loading = true;
		try {
			const [streakResult, calResult] = await Promise.all([
				statsService.getStreaks(),
				statsService.getDailyStatus(shiftDate(today(), -27), today())
			]);
			if (streakResult) streaks = streakResult;
			if (calResult) {
				const map: Record<string, CalendarDay> = {};
				for (const d of calResult.data) {
					map[d.date] = { calories: d.calories, hasEntries: d.calories > 0 };
				}
				days = map;
			}
		} catch (err) {
			Sentry.captureException(err, { extra: { context: 'load streak insight' } });
		} finally {
			loading = false;
		}
	};

	$effect(() => {
		if (!initialStreaks) fetchData();
	});
</script>

{#if loading}
	<div class="h-28 rounded-lg bg-raised motion-safe:animate-pulse"></div>
{:else}
	<div class="flex items-baseline justify-between gap-4">
		<div class="flex min-w-0 flex-wrap items-baseline gap-x-2.5">
			<span class="type-figure text-ink">{streaks.currentStreak}</span>
			<span class="type-body-dense text-ink"
				>{streaks.currentStreak === 1
					? m.ledger_insights_streak_day()
					: m.ledger_insights_streak_days()}</span
			>
		</div>
		<p class="type-row-value shrink-0 text-right text-ink-secondary">
			{m.ledger_insights_streak_best({ count: streaks.longestStreak })}
		</p>
	</div>
	{#if streaks.currentStreak === 0}
		<p class="type-label text-ink-secondary">{m.streaks_no_streak()}</p>
	{/if}

	<div class="flex flex-col gap-2">
		<div class="flex items-baseline justify-between gap-3">
			<p class="type-label text-ink-secondary">{m.insights_streak_last_28_days()}</p>
			<p class="type-meta text-ink-secondary">{loggedCount}/28</p>
		</div>
		<div
			class="grid gap-[3px]"
			style="grid-template-columns: repeat(14, minmax(0, 1fr))"
			role="img"
			aria-label={m.ledger_insights_streak_grid({ count: loggedCount })}
		>
			{#each recentDates as date (date)}
				{@const logged = days[date]?.hasEntries ?? false}
				<div
					class={cn(
						'aspect-square rounded-[2px]',
						logged ? 'bg-ink' : 'bg-hairline',
						date === todayStr && 'outline-[1.5px] outline-offset-1 outline-ink outline-solid'
					)}
					title="{shortDateTick(date, true)} · {logged
						? m.insights_streak_logged()
						: m.insights_streak_missed()}"
				></div>
			{/each}
		</div>
		<div class="type-label flex items-center gap-4 text-ink-secondary" aria-hidden="true">
			<span class="flex items-center gap-1.5"
				><span class="size-2.5 rounded-[2px] bg-ink"></span>{m.insights_streak_logged()}</span
			>
			<span class="flex items-center gap-1.5"
				><span class="size-2.5 rounded-[2px] bg-hairline"></span>{m.insights_streak_missed()}</span
			>
		</div>
	</div>
{/if}
