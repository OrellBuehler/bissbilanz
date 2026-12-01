<script lang="ts">
	import { onMount } from 'svelte';
	import { today, daysAgo } from '$lib/utils/dates';
	import { rangeLabel, shortDayLabel } from '$lib/utils/ledger-dates';
	import ScreenHeader from '$lib/components/ledger/ScreenHeader.svelte';
	import SectionHeader from '$lib/components/ledger/SectionHeader.svelte';
	import HeroNumber from '$lib/components/ledger/HeroNumber.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import EmptyState from '$lib/components/ledger/EmptyState.svelte';
	import NumText from '$lib/components/ledger/NumText.svelte';
	import { cn } from '$lib/utils';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import Check from '@lucide/svelte/icons/check';
	import X from '@lucide/svelte/icons/x';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import { isSupplementDue } from '$lib/utils/supplements';
	import type { ScheduleType } from '$lib/supplement-units';
	import { api } from '$lib/api/client';
	import { supplementService } from '$lib/services/supplement-service.svelte';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import type { DexieSupplement } from '$lib/db/types';
	import * as m from '$lib/paraglide/messages';
	import { browser } from '$app/env';
	import * as Sentry from '@sentry/sveltekit';

	type IngredientInfo = {
		name: string;
		detail: string;
	};

	type HistoryEntry = {
		supplementId: string;
		supplementName: string;
		date: string;
		takenAt: string;
	};

	type DayItem = {
		name: string;
		ingredients: IngredientInfo[];
	};

	type DayAdherence = {
		date: string;
		taken: DayItem[];
		missed: DayItem[];
	};

	let from = $state(daysAgo(30));
	let to = $state(today());
	let history: HistoryEntry[] = $state([]);
	let expandedItems = $state(new Set<string>());

	const allSupplementsQuery = useLiveQuery(
		() => supplementService.supplements(true),
		[] as DexieSupplement[]
	);
	let allSupplements = $derived(allSupplementsQuery.value);

	const toggleExpand = (key: string) => {
		const next = new Set(expandedItems);
		if (next.has(key)) next.delete(key);
		else next.add(key);
		expandedItems = next;
	};

	const loadHistory = async () => {
		try {
			const { data } = await api.GET('/api/supplements/history', {
				params: { query: { from, to } }
			});
			if (data) {
				history = data.history;
			}
		} catch (err) {
			// History data may be unavailable offline -- only report unexpected failures
			if (!(browser && !navigator.onLine)) {
				Sentry.captureException(err, { extra: { from, to } });
			}
		}
	};

	const adherenceByDay = $derived.by(() => {
		const activeSupplements = allSupplements.filter((s: DexieSupplement) => s.isActive);
		if (activeSupplements.length === 0) return [];

		const logsByDate = new Map<string, Set<string>>();
		for (const entry of history) {
			const date = entry.date;
			if (!logsByDate.has(date)) logsByDate.set(date, new Set());
			logsByDate.get(date)!.add(entry.supplementId);
		}

		const days: DayAdherence[] = [];
		// Walk the days in UTC so no time zone turns a date into the day before.
		const fromDate = new Date(from + 'T00:00:00Z');
		const toDate = new Date(to + 'T00:00:00Z');

		for (let d = new Date(toDate); d >= fromDate; d.setUTCDate(d.getUTCDate() - 1)) {
			const dateStr = d.toISOString().slice(0, 10);
			const due = activeSupplements.filter((s: DexieSupplement) =>
				isSupplementDue(
					s.scheduleType as ScheduleType,
					s.scheduleDays,
					s.scheduleStartDate,
					new Date(dateStr + 'T00:00:00')
				)
			);
			if (due.length === 0) continue;

			const takenIds = logsByDate.get(dateStr) ?? new Set();
			const toItem = (s: DexieSupplement): DayItem => ({
				name: s.name,
				ingredients: (s.ingredients ?? []).map((ing) => ({
					name: ing.food?.name ?? '',
					detail: ing.food?.ingredientsText ?? ''
				}))
			});
			days.push({
				date: dateStr,
				taken: due.filter((s: DexieSupplement) => takenIds.has(s.id)).map(toItem),
				missed: due.filter((s: DexieSupplement) => !takenIds.has(s.id)).map(toItem)
			});
		}

		return days;
	});

	const totals = $derived.by(() => {
		let taken = 0;
		let total = 0;
		for (const day of adherenceByDay) {
			taken += day.taken.length;
			total += day.taken.length + day.missed.length;
		}
		return { taken, total, share: total > 0 ? Math.round((taken / total) * 100) : 0 };
	});

	onMount(() => {
		supplementService.refresh();
		loadHistory();
	});
</script>

<svelte:head>
	<title>{m.supplements_history_title()} — {m.app_title()}</title>
</svelte:head>

{#snippet dayItem(day: DayAdherence, item: DayItem, taken: boolean)}
	{@const itemKey = `${day.date}-${taken ? 'taken' : 'missed'}-${item.name}`}
	{@const expandable = item.ingredients.length > 1}
	{@const expanded = expandedItems.has(itemKey)}
	<li class="border-b border-hairline">
		<LedgerRow
			divider={false}
			labelSize="body"
			ariaLabel="{item.name}, {taken ? m.supplements_taken() : m.supplements_history_missed()}"
			onclick={expandable ? () => toggleExpand(itemKey) : undefined}
		>
			{#snippet leading()}
				{#if taken}
					<Check class="size-[18px] shrink-0 text-positive" strokeWidth={2.2} aria-hidden="true" />
				{:else}
					<X class="size-[18px] shrink-0 text-destructive" strokeWidth={2.2} aria-hidden="true" />
				{/if}
			{/snippet}
			{#snippet labelContent()}
				<span
					class={cn('type-body min-w-0 break-words', taken ? 'text-ink' : 'text-ink-secondary')}
				>
					{item.name}{#if item.ingredients.length === 1 && item.ingredients[0].detail}<span
							class="type-label num ml-1.5 text-ink-secondary">{item.ingredients[0].detail}</span
						>{:else if expandable}<span class="type-label ml-1.5 text-ink-secondary"
							>{m.supplements_ingredient_count({ count: String(item.ingredients.length) })}</span
						>{/if}
				</span>
			{/snippet}
			{#snippet valueContent()}
				{#if expandable}
					<ChevronDown
						class={cn('size-4 text-ink-tertiary transition-transform', expanded && 'rotate-180')}
						aria-hidden="true"
					/>
				{/if}
			{/snippet}
		</LedgerRow>
		{#if expandable && expanded}
			<ul class="flex flex-col gap-1 pb-3 pl-[30px]">
				{#each item.ingredients as ing, i (i)}
					<li class="type-label break-words text-ink-secondary">
						{ing.name}{#if ing.detail}<span class="num ml-1.5">{ing.detail}</span>{/if}
					</li>
				{/each}
			</ul>
		{/if}
	</li>
{/snippet}

<div class="flex flex-col gap-[22px]">
	<ScreenHeader
		title={m.supplements_history_title()}
		backHref="/supplements"
		backLabel={m.supplements_title()}
	/>

	<div class="grid gap-x-14 gap-y-[22px] lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
		<section class="flex min-w-0 flex-col gap-2" aria-label={m.supplements_history_title()}>
			{#if from && to && from <= to}
				<p class="type-eyebrow num text-ink-secondary">{rangeLabel(from, to)}</p>
			{/if}
			<HeroNumber
				value="{totals.share}%"
				size="figure"
				tone="ink"
				progress={totals.total > 0 ? totals.taken / totals.total : 0}
				barClass="bg-positive"
				progressLabel={m.supplements_history_title()}
				progressText={m.ledger_day_taken_of({ taken: totals.taken, total: totals.total })}
			>
				{#snippet aside()}
					<span class="type-unit text-ink">
						{m.ledger_day_taken()}<span class="num">{`, ${totals.taken}/${totals.total}`}</span>
					</span>
				{/snippet}
			</HeroNumber>
		</section>

		<section class="flex min-w-0 flex-col" aria-labelledby="supplement-history-period">
			<SectionHeader id="supplement-history-period" title={m.ledger_day_period()} />
			<LedgerRow labelSize="body" class="min-h-14">
				{#snippet labelContent()}
					<Label
						for="supplement-history-from"
						class="type-body text-base leading-[1.4] font-normal text-ink"
					>
						{m.supplements_history_from()}
					</Label>
				{/snippet}
				{#snippet valueContent()}
					<Input
						id="supplement-history-from"
						type="date"
						bind:value={from}
						class="h-10 w-44 font-mono"
					/>
				{/snippet}
			</LedgerRow>
			<LedgerRow labelSize="body" class="min-h-14">
				{#snippet labelContent()}
					<Label
						for="supplement-history-to"
						class="type-body text-base leading-[1.4] font-normal text-ink"
					>
						{m.supplements_history_to()}
					</Label>
				{/snippet}
				{#snippet valueContent()}
					<Input
						id="supplement-history-to"
						type="date"
						bind:value={to}
						class="h-10 w-44 font-mono"
					/>
				{/snippet}
			</LedgerRow>
			<div class="pt-4">
				<Button class="w-full" onclick={loadHistory}>{m.supplements_history_filter()}</Button>
			</div>
		</section>
	</div>

	{#if adherenceByDay.length === 0}
		<EmptyState title={m.supplements_history_empty()} />
	{:else}
		<div class="grid gap-x-14 gap-y-[22px] xl:grid-cols-2">
			{#each adherenceByDay as day (day.date)}
				<section class="flex min-w-0 flex-col" aria-labelledby="supplement-day-{day.date}">
					<SectionHeader id="supplement-day-{day.date}" title={shortDayLabel(day.date)}>
						{#snippet trailing()}
							<span
								class={cn(
									'type-label flex h-9 items-center',
									day.missed.length === 0 ? 'font-semibold text-positive' : 'text-ink-secondary'
								)}
							>
								<span
									><NumText
										format={(v) => m.ledger_day_taken_count({ count: v })}
										value="{day.taken.length}/{day.taken.length + day.missed.length}"
									/></span
								>
							</span>
						{/snippet}
					</SectionHeader>
					<ul class="flex flex-col">
						{#each day.taken as item (item.name)}
							{@render dayItem(day, item, true)}
						{/each}
						{#each day.missed as item (item.name)}
							{@render dayItem(day, item, false)}
						{/each}
					</ul>
				</section>
			{/each}
		</div>
	{/if}
</div>
