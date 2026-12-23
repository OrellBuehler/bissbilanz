<script lang="ts">
	import { Button } from '$lib/components/ui/button/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import NumText from '$lib/components/ledger/NumText.svelte';
	import SegmentedRange from '$lib/components/ledger/SegmentedRange.svelte';
	import Stepper from '$lib/components/ledger/Stepper.svelte';
	import { today } from '$lib/utils/dates';
	import { dayLabel } from '$lib/utils/ledger-dates';
	import { parseDecimalInput } from '$lib/utils/number';
	import {
		SCHEDULE_LAST_DAY,
		SCHEDULE_MAX_INTERVAL,
		type ScheduleFrequency
	} from '$lib/utils/supplement-schedule';
	import { scheduleRuleLabel } from './schedule-label';
	import {
		MONTH_DAYS,
		nextScheduleDue,
		ruleFromScheduleState,
		setScheduleFrequency,
		setScheduleInterval,
		skipsShortMonths,
		toggleScheduleMonthDay,
		toggleScheduleWeekday,
		usesStartDate,
		type ScheduleEditorState
	} from './schedule-editor';
	import * as m from '$lib/paraglide/messages';

	let { value = $bindable(), id }: { value: ScheduleEditorState; id: string } = $props();

	const frequencies = [
		{ value: 'daily', label: () => m.ledger_day_schedule_freq_daily() },
		{ value: 'weekly', label: () => m.ledger_day_schedule_freq_weekly() },
		{ value: 'monthly', label: () => m.ledger_day_schedule_freq_monthly() }
	];

	const dayLabels = [
		m.supplements_day_sun,
		m.supplements_day_mon,
		m.supplements_day_tue,
		m.supplements_day_wed,
		m.supplements_day_thu,
		m.supplements_day_fri,
		m.supplements_day_sat
	];
	// Shown Monday first; stored as 0 = Sunday.
	const weekOrder = [1, 2, 3, 4, 5, 6, 0];

	const unit = $derived(
		{
			daily:
				value.interval === 1 ? m.ledger_day_schedule_unit_day() : m.ledger_day_schedule_unit_days(),
			weekly:
				value.interval === 1
					? m.ledger_day_schedule_unit_week()
					: m.ledger_day_schedule_unit_weeks(),
			monthly:
				value.interval === 1
					? m.ledger_day_schedule_unit_month()
					: m.ledger_day_schedule_unit_months()
		}[value.freq]
	);

	const rule = $derived(ruleFromScheduleState(value));
	const summary = $derived.by(() => {
		if (!rule) return '';
		const label = scheduleRuleLabel(rule);
		const next = nextScheduleDue(value, today());
		return next ? `${label} · ${m.ledger_day_schedule_next({ day: dayLabel(next) })}` : label;
	});
</script>

<div class="flex flex-col">
	<div class="flex flex-col gap-2 border-b border-hairline py-3">
		<span id="{id}-repeats" class="type-body text-ink">{m.ledger_day_schedule_repeats()}</span>
		<SegmentedRange
			fill
			mono={false}
			class="h-11"
			label={m.ledger_day_schedule_repeats()}
			options={frequencies.map((f) => ({ value: f.value, label: f.label() }))}
			value={value.freq}
			onChange={(freq) => (value = setScheduleFrequency(value, freq as ScheduleFrequency))}
		/>
	</div>

	<div class="flex min-h-14 items-center justify-between gap-3 border-b border-hairline py-1.5">
		<span class="type-body text-ink">{m.ledger_day_schedule_every()}</span>
		<div class="flex items-center gap-2">
			<Stepper
				value={value.interval}
				onChange={(interval) => (value = setScheduleInterval(value, interval))}
				step={1}
				min={1}
				max={SCHEDULE_MAX_INTERVAL[value.freq]}
				format={(v) => String(Math.round(v))}
				parse={(text) => Math.floor(parseDecimalInput(text))}
				label={m.ledger_day_schedule_interval()}
				decrementLabel={m.ledger_less()}
				incrementLabel={m.ledger_more()}
				valueText="{value.interval} {unit}"
			/>
			<span class="type-body min-w-16 text-ink-secondary">{unit}</span>
		</div>
	</div>

	{#if value.freq === 'weekly'}
		<div class="flex flex-col gap-2 border-b border-hairline py-3">
			<span id="{id}-days" class="type-body text-ink">{m.supplements_days()}</span>
			<div class="grid grid-cols-7 gap-1" role="group" aria-labelledby="{id}-days">
				{#each weekOrder as day (day)}
					<Button
						type="button"
						size="sm"
						variant={value.weekdays.includes(day) ? 'default' : 'outline'}
						class="h-11 w-full min-w-0 px-0 text-xs"
						aria-pressed={value.weekdays.includes(day)}
						onclick={() => (value = toggleScheduleWeekday(value, day))}
					>
						{dayLabels[day]()}
					</Button>
				{/each}
			</div>
		</div>
	{/if}

	{#if value.freq === 'monthly'}
		<div class="flex flex-col gap-2 border-b border-hairline py-3">
			<span id="{id}-month-days" class="type-body text-ink"
				>{m.ledger_day_schedule_month_days()}</span
			>
			<div class="grid grid-cols-7 gap-1" role="group" aria-labelledby="{id}-month-days">
				{#each MONTH_DAYS as day (day)}
					<Button
						type="button"
						size="sm"
						variant={value.monthDays.includes(day) ? 'default' : 'outline'}
						class="h-11 w-full min-w-0 px-0 font-mono text-sm"
						aria-pressed={value.monthDays.includes(day)}
						onclick={() => (value = toggleScheduleMonthDay(value, day))}
					>
						{day}
					</Button>
				{/each}
				<Button
					type="button"
					size="sm"
					variant={value.monthDays.includes(SCHEDULE_LAST_DAY) ? 'default' : 'outline'}
					class="col-span-4 h-11 min-w-0 px-0 text-xs"
					aria-pressed={value.monthDays.includes(SCHEDULE_LAST_DAY)}
					onclick={() => (value = toggleScheduleMonthDay(value, SCHEDULE_LAST_DAY))}
				>
					{m.ledger_day_schedule_last_day()}
				</Button>
			</div>
			{#if skipsShortMonths(value)}
				<p class="type-label text-ink-secondary">{m.ledger_day_schedule_month_note()}</p>
			{/if}
		</div>
	{/if}

	{#if usesStartDate(value)}
		<LedgerRow labelSize="body" class="min-h-14" wrap caption={m.ledger_day_schedule_start_hint()}>
			{#snippet labelContent()}
				<Label for="{id}-start" class="type-body text-base leading-[1.4] font-normal text-ink">
					{m.ledger_day_schedule_starting()}
				</Label>
			{/snippet}
			{#snippet valueContent()}
				<Input
					id="{id}-start"
					type="date"
					class="num h-10 w-44"
					value={value.startDate}
					oninput={(e) => (value = { ...value, startDate: e.currentTarget.value })}
				/>
			{/snippet}
		</LedgerRow>
	{/if}

	<p class="type-label py-3 text-ink-secondary" aria-live="polite">
		{#if rule}
			<NumText text={summary} />
		{:else}
			<span class="text-destructive">
				{value.freq === 'weekly'
					? m.ledger_day_schedule_need_weekday()
					: m.ledger_day_schedule_need_month_day()}
			</span>
		{/if}
	</p>
</div>
