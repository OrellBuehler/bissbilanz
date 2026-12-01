<script lang="ts" module>
	/** How a logged day compared with the calorie goal: the thin bar under its number. */
	export type DayStatus = 'on-target' | 'over' | 'logged';

	/** Within 10 % of the goal either way is on target, above that is over (as on mobile). */
	export const dayStatusFor = (calories: number, goal: number | null | undefined): DayStatus => {
		if (!goal || goal <= 0) return 'logged';
		const ratio = calories / goal;
		if (Math.abs(1 - ratio) <= 0.1) return 'on-target';
		if (ratio > 1.1) return 'over';
		return 'logged';
	};

	export const STATUS_BAR_CLASS: Record<DayStatus, string> = {
		'on-target': 'bg-positive',
		over: 'bg-destructive',
		logged: 'bg-ledger-accent'
	};
</script>

<script lang="ts">
	import StickyNote from '@lucide/svelte/icons/sticky-note';
	import { formatKcal } from '$lib/utils/number';
	import { shortDayLabel } from '$lib/utils/ledger-dates';
	import { cn } from '$lib/utils';
	import * as m from '$lib/paraglide/messages';

	type Props = {
		year: number;
		/** 0-based. */
		month: number;
		/** Logged days and their calories. */
		days?: Record<string, { calories: number; hasEntries: boolean }>;
		dayStatus?: Record<string, DayStatus>;
		notedDates?: string[];
		/** ISO date of today, ringed in ink. */
		today?: string;
		onDayClick?: (date: string) => void;
	};

	let {
		year,
		month,
		days = {},
		dayStatus = {},
		notedDates = [],
		today,
		onDayClick
	}: Props = $props();

	const iso = (y: number, mo: number, d: number) =>
		`${y}-${String(mo + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

	// Monday first, as on mobile. Built in UTC so no time zone shifts a day.
	const weeks = $derived.by(() => {
		const count = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
		const offset = (new Date(Date.UTC(year, month, 1)).getUTCDay() + 6) % 7;
		const cells: (string | null)[] = [
			...Array.from({ length: offset }, () => null),
			...Array.from({ length: count }, (_, i) => iso(year, month, i + 1))
		];
		while (cells.length % 7 !== 0) cells.push(null);
		const rows: (string | null)[][] = [];
		for (let i = 0; i < cells.length; i += 7) rows.push(cells.slice(i, i + 7));
		return rows;
	});

	const weekdays = $derived([
		m.calendar_mon(),
		m.calendar_tue(),
		m.calendar_wed(),
		m.calendar_thu(),
		m.calendar_fri(),
		m.calendar_sat(),
		m.calendar_sun()
	]);

	const notedSet = $derived(new Set(notedDates));

	const statusLabel: Record<DayStatus, () => string> = {
		'on-target': () => m.ledger_day_goal_met(),
		over: () => m.ledger_day_over(),
		logged: () => m.ledger_day_has_entries()
	};

	const describe = (date: string) => {
		const day = days[date];
		const status = dayStatus[date];
		return [
			shortDayLabel(date),
			day?.hasEntries ? `${formatKcal(day.calories)} ${m.ledger_kcal()}` : null,
			status ? statusLabel[status]() : null,
			notedSet.has(date) ? m.calendar_has_note() : null
		]
			.filter(Boolean)
			.join(', ');
	};
</script>

<!-- The month as a table: mono day numbers on a hairline grid, each logged day with its
     calories and a thin bar saying how it went, today ringed in ink. -->
<div class="flex flex-col">
	<div class="grid grid-cols-7 border-b-[1.5px] border-ink pb-2" aria-hidden="true">
		{#each weekdays as day (day)}
			<span class="type-eyebrow truncate text-center text-ink-secondary">{day}</span>
		{/each}
	</div>
	{#each weeks as week, w (w)}
		<div class="grid grid-cols-7 border-b border-hairline">
			{#each week as date, i (date ?? `blank-${w}-${i}`)}
				{@const day = date ? days[date] : undefined}
				{@const status = date ? dayStatus[date] : undefined}
				{@const isToday = date === today}
				<div class={cn('min-w-0', i < 6 && 'border-r border-hairline')}>
					{#if date}
						<button
							type="button"
							class="relative flex h-16 w-full flex-col items-center gap-0.5 pt-1.5 pb-2 transition-colors hover:bg-raised sm:h-[4.5rem]"
							aria-label={describe(date)}
							aria-current={isToday ? 'date' : undefined}
							onclick={() => onDayClick?.(date)}
						>
							<span
								class={cn(
									'type-row-value flex size-7 items-center justify-center rounded-full',
									isToday && 'border-[1.5px] border-ink font-semibold',
									day?.hasEntries || isToday ? 'text-ink' : 'text-ink-tertiary'
								)}
							>
								{Number(date.slice(8))}
							</span>
							<span class="type-meta text-ink-secondary">
								{day?.hasEntries ? formatKcal(day.calories) : ''}
							</span>
							<span
								class={cn(
									'mt-auto h-[3px] w-3/5 rounded-[2px]',
									status ? STATUS_BAR_CLASS[status] : 'bg-transparent'
								)}
							></span>
							{#if notedSet.has(date)}
								<StickyNote class="absolute top-1.5 right-1 size-3 text-ink-tertiary" />
							{/if}
						</button>
					{/if}
				</div>
			{/each}
		</div>
	{/each}
	<ul class="flex flex-wrap gap-x-5 gap-y-1.5 pt-3.5" aria-label={m.ledger_day_legend()}>
		{#each ['on-target', 'over', 'logged'] as const as status (status)}
			<li class="type-label flex items-center gap-1.5 text-ink-secondary">
				<span class={cn('h-[3px] w-3.5 rounded-[2px]', STATUS_BAR_CLASS[status])}></span>
				{statusLabel[status]()}
			</li>
		{/each}
		{#if notedDates.length > 0}
			<li class="type-label flex items-center gap-1.5 text-ink-secondary">
				<StickyNote class="size-3 text-ink-tertiary" />
				{m.calendar_has_note()}
			</li>
		{/if}
	</ul>
</div>
