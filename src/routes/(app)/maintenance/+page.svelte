<script lang="ts">
	import { today, shiftDate } from '$lib/utils/dates';
	import { DEFAULT_MUSCLE_RATIO } from '$lib/utils/maintenance';
	import { api } from '$lib/api/client';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Slider } from '$lib/components/ui/slider/index.js';
	import ScreenHeader from '$lib/components/ledger/ScreenHeader.svelte';
	import LedgerSection from '$lib/components/ledger/LedgerSection.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import SegmentedRange from '$lib/components/ledger/SegmentedRange.svelte';
	import MacroSplitBar from '$lib/components/ledger/MacroSplitBar.svelte';
	import NumText from '$lib/components/ledger/NumText.svelte';
	import { signed } from '$lib/components/insights/ledger-insights';
	import { rangeLabel } from '$lib/utils/ledger-dates';
	import { formatNumber } from '$lib/utils/number';
	import * as m from '$lib/paraglide/messages';
	import type { PageData } from './$types';
	import * as Sentry from '@sentry/sveltekit';
	import HintCard from '$lib/components/help/HintCard.svelte';
	import { isDismissed } from '$lib/stores/hints.svelte';

	type MaintenanceResult = {
		maintenanceCalories: number;
		rangeLow?: number | null;
		rangeHigh?: number | null;
		dailyDeficit: number;
		totalEnergyBalance: number;
		fatMassKg: number;
		muscleMassKg: number;
		fatCalories: number;
		muscleCalories: number;
		avgDailyCalories: number;
		weightChangeKg: number;
		days: number;
		muscleRatio: number;
	};

	type Meta = {
		weightEntries: number;
		foodEntryDays: number;
		totalDays: number;
		coverage: number;
		firstWeight: number;
		lastWeight: number;
		startDate: string;
		endDate: string;
	};

	let { data }: { data: PageData } = $props();

	let endDate = $state(today());
	// svelte-ignore state_referenced_locally
	let startDate = $state(shiftDate(endDate, -27));
	let muscleRatio = $state(DEFAULT_MUSCLE_RATIO * 100);

	let result = $state<MaintenanceResult | null>(data.initialResult);
	let meta = $state<Meta | null>(data.initialMeta);
	let loading = $state(false);
	let error: string | null = $state(null);

	const fatRatio = $derived(100 - muscleRatio);
	const dailyDeficit = $derived(result?.dailyDeficit ?? 0);
	const isDeficit = $derived(dailyDeficit > 0);
	const lowCoverage = $derived(meta != null && meta.coverage < 0.7);

	const presets = [
		{ label: () => m.maintenance_2_weeks(), weeks: 2, days: 13 },
		{ label: () => m.maintenance_4_weeks(), weeks: 4, days: 27 },
		{ label: () => m.maintenance_8_weeks(), weeks: 8, days: 55 },
		{ label: () => m.maintenance_12_weeks(), weeks: 12, days: 83 }
	];
	// The segment that matches the dates, or none once they are edited by hand.
	const activePreset = $derived(
		String(
			presets.find((p) => endDate === today() && startDate === shiftDate(endDate, -p.days))?.days ??
				''
		)
	);

	let initialized = !!data.initialResult;

	function selectPreset(days: number) {
		endDate = today();
		startDate = shiftDate(endDate, -days);
	}

	$effect(() => {
		void startDate;
		void endDate;
		void muscleRatio;
		if (initialized) {
			initialized = false;
			return;
		}
		calculate();
	});

	async function calculate() {
		loading = true;
		error = null;
		result = null;
		meta = null;

		try {
			const ratio = muscleRatio / 100;
			const { data, error: apiError } = await api.GET('/api/maintenance', {
				params: { query: { startDate, endDate, muscleRatio: ratio } }
			});

			if (apiError) {
				error = apiError.error;
				return;
			}

			result = data.result;
			meta = data.meta;
		} catch (err) {
			Sentry.captureException(err, { extra: { startDate, endDate } });
			error = m.maintenance_calculate_error();
		} finally {
			loading = false;
		}
	}

	function formatKcal(value: number): string {
		return String(Math.round(Math.abs(value)));
	}

	function formatKg(value: number): string {
		return formatNumber(Math.abs(value), 2);
	}
</script>

<svelte:head>
	<title>{m.maintenance_title()}</title>
</svelte:head>

<div class="flex flex-col gap-6 pb-8">
	<ScreenHeader
		title={m.maintenance_title()}
		eyebrow={startDate && endDate && startDate <= endDate
			? rangeLabel(startDate, endDate)
			: undefined}
	/>

	{#if !isDismissed('goals-maintenance')}
		<HintCard
			id="goals-maintenance"
			title={m.hint_goals_maintenance_title()}
			text={m.hint_goals_maintenance_body()}
			href="/help/goals-maintenance"
		/>
	{/if}

	<p class="type-label max-w-prose text-ink-secondary">{m.maintenance_description()}</p>

	<!-- The calculator's inputs as ledgers on the left, its result as a figure on the right. -->
	<div class="grid grid-cols-1 gap-x-14 gap-y-10 lg:grid-cols-2 lg:items-start">
		<div class="flex min-w-0 flex-col gap-8">
			<LedgerSection title={m.ledger_insights_period_weeks()} gap="loose" id="maintenance-period">
				<SegmentedRange
					options={presets.map((preset) => ({
						value: String(preset.days),
						label: String(preset.weeks),
						description: preset.label()
					}))}
					value={activePreset}
					onChange={(v) => selectPreset(Number(v))}
					label={m.maintenance_date_range()}
					fill
				/>
				<div class="flex flex-col">
					<LedgerRow density="picker" labelSize="body">
						{#snippet labelContent()}
							<label for="start-date" class="type-body text-ink">{m.maintenance_start()}</label>
						{/snippet}
						{#snippet valueContent()}
							<Input id="start-date" type="date" bind:value={startDate} class="num w-44" />
						{/snippet}
					</LedgerRow>
					<LedgerRow density="picker" labelSize="body">
						{#snippet labelContent()}
							<label for="end-date" class="type-body text-ink">{m.maintenance_end()}</label>
						{/snippet}
						{#snippet valueContent()}
							<Input id="end-date" type="date" bind:value={endDate} class="num w-44" />
						{/snippet}
					</LedgerRow>
				</div>
			</LedgerSection>

			<LedgerSection title={m.maintenance_body_composition()} id="maintenance-composition">
				<div class="flex touch-none flex-col gap-3 border-b border-hairline py-3">
					<div class="flex items-baseline justify-between gap-3">
						<label for="muscle-ratio" class="type-body text-ink"
							>{m.maintenance_muscle()} / {m.maintenance_fat()}</label
						>
						<span class="type-row-value-large text-ink">{muscleRatio}% / {fatRatio}%</span>
					</div>
					<Slider
						id="muscle-ratio"
						type="single"
						bind:value={muscleRatio}
						min={0}
						max={100}
						step={5}
						class="w-full"
					/>
				</div>
				<p class="type-label pt-2.5 text-ink-secondary">{m.maintenance_ratio_hint()}</p>
			</LedgerSection>
		</div>

		<div class="flex min-w-0 flex-col gap-8" aria-live="polite">
			{#if error}
				<p
					class="type-body-dense rounded-[10px] border-[1.5px] border-destructive px-4 py-3 text-destructive"
					role="alert"
				>
					{error}
				</p>
			{/if}

			{#if loading}
				<div class="h-72 rounded-lg bg-raised motion-safe:animate-pulse"></div>
			{:else if result && meta}
				<LedgerSection title={m.maintenance_estimated()} gap="loose" id="maintenance-result">
					<div class="flex flex-wrap items-baseline gap-x-2.5">
						<span class="type-display text-ledger-accent"
							>{Math.round(Math.abs(result.maintenanceCalories))}</span
						>
						<span class="type-unit text-ink">{m.maintenance_kcal_day()}</span>
					</div>
					{#if result.rangeLow != null && result.rangeHigh != null}
						<p class="type-body-dense text-ink-secondary">
							<NumText
								text={m.ledger_insights_likely_range({
									low: formatKcal(result.rangeLow),
									high: formatKcal(result.rangeHigh)
								})}
							/>
						</p>
					{/if}
					{#if lowCoverage}
						<p class="type-label text-warning">
							{m.maintenance_low_coverage_warning({
								days: meta.foodEntryDays,
								total: meta.totalDays
							})}
						</p>
					{/if}
					<div class="flex flex-col">
						<LedgerRow
							label={m.maintenance_avg_intake()}
							value="{formatKcal(result.avgDailyCalories)} kcal"
							density="dense"
						/>
						<LedgerRow
							label={isDeficit ? m.maintenance_deficit() : m.maintenance_surplus()}
							value="{formatKcal(result.dailyDeficit)} {m.ledger_insights_kcal_per_day()}"
							density="dense"
						/>
						<LedgerRow
							label={m.maintenance_weight_change()}
							value="{signed(result.weightChangeKg, 1)} kg"
							density="dense"
						/>
					</div>
				</LedgerSection>

				<LedgerSection title={m.maintenance_breakdown()} gap="tight" id="maintenance-breakdown">
					{#if result.fatCalories + result.muscleCalories > 0}
						<MacroSplitBar
							label={m.ledger_insights_energy_split({
								fat: formatKcal(result.fatCalories),
								muscle: formatKcal(result.muscleCalories)
							})}
							segments={[
								{ share: Math.abs(result.fatCalories), color: 'var(--ink)' },
								{ share: Math.abs(result.muscleCalories), color: 'var(--ink-tertiary)' }
							]}
						/>
					{/if}
					<div class="flex flex-col">
						<LedgerRow
							label={m.maintenance_fat_component()}
							suffix="{formatKg(result.fatMassKg)} kg"
							value="{formatKcal(result.fatCalories)} kcal"
							density="dense"
						>
							{#snippet leading()}
								<span class="size-2.5 shrink-0 rounded-[2px] bg-ink" aria-hidden="true"></span>
							{/snippet}
						</LedgerRow>
						<LedgerRow
							label={m.maintenance_muscle_component()}
							suffix="{formatKg(result.muscleMassKg)} kg"
							value="{formatKcal(result.muscleCalories)} kcal"
							density="dense"
						>
							{#snippet leading()}
								<span class="size-2.5 shrink-0 rounded-[2px] bg-ink-tertiary" aria-hidden="true"
								></span>
							{/snippet}
						</LedgerRow>
						<LedgerRow
							label={m.maintenance_total_energy()}
							value={result.totalEnergyBalance > 0
								? m.maintenance_energy_balance_deficit({
										value: formatKcal(result.totalEnergyBalance)
									})
								: result.totalEnergyBalance < 0
									? m.maintenance_energy_balance_surplus({
											value: formatKcal(result.totalEnergyBalance)
										})
									: `${formatKcal(result.totalEnergyBalance)} kcal`}
							strong
							density="dense"
						/>
					</div>
					<p class="type-label pt-1 text-ink-secondary">
						{m.maintenance_data_note({
							weightEntries: meta.weightEntries,
							foodDays: meta.foodEntryDays,
							days: meta.totalDays
						})}
					</p>
					<p class="type-label text-ink-secondary">
						{m.maintenance_weight_range({
							first: formatNumber(meta.firstWeight, 1),
							last: formatNumber(meta.lastWeight, 1)
						})}
					</p>
				</LedgerSection>
			{/if}
		</div>
	</div>
</div>
