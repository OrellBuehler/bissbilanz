<script lang="ts">
	import InsightCard from './InsightCard.svelte';
	import { cardEstimate } from '$lib/insights/estimate';
	import ScaleBar from '$lib/components/ledger/ScaleBar.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import NumText from '$lib/components/ledger/NumText.svelte';
	import { computeProteinPerDay } from '$lib/analytics/protein-per-day';
	import {
		PROTEIN_PER_DAY_BAND_HIGH_G_PER_KG,
		PROTEIN_PER_DAY_BAND_LOW_G_PER_KG,
		PROTEIN_PER_DAY_SCALE_MAX_G_PER_KG
	} from '$lib/analytics/constants.generated';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import { preferencesService } from '$lib/services/preferences-service.svelte';
	import { weightService } from '$lib/services/weight-service.svelte';
	import { formatGrams, formatNumber } from '$lib/utils/number';
	import { mealLabel } from '$lib/utils/meal-label';
	import * as m from '$lib/paraglide/messages';

	type NutrientEntry = {
		date: string;
		mealType: string;
		protein: number;
	};

	let {
		nutrientEntries,
		loading
	}: {
		nutrientEntries: NutrientEntry[];
		loading: boolean;
	} = $props();

	const latestWeight = useLiveQuery(() => weightService.latest(), undefined);
	const preferences = useLiveQuery(() => preferencesService.preferences(), undefined);

	const result = $derived(
		computeProteinPerDay(
			nutrientEntries,
			latestWeight.value?.weightKg ?? null,
			preferences.value?.mealOrder
		)
	);
	const perKg = $derived(result.perKg === null ? null : formatNumber(result.perKg, 1));
	const grams = $derived(formatNumber(Math.round(result.avgPerDay)));

	// Below the normal threshold but above the rough floor: a rough estimate.
	const estimate = $derived(
		cardEstimate('protein-distribution', result.confidence, result.sampleSize)
	);

	const onScale = (gPerKg: number) => gPerKg / PROTEIN_PER_DAY_SCALE_MAX_G_PER_KG;
	const low = formatNumber(PROTEIN_PER_DAY_BAND_LOW_G_PER_KG);
	const high = formatNumber(PROTEIN_PER_DAY_BAND_HIGH_G_PER_KG);
</script>

<InsightCard
	loading={loading || latestWeight.loading}
	title={m.ledger_insights_protein_per_day()}
	headline={m.ledger_insights_protein_average()}
	figure={perKg ?? grams}
	figureLabel={perKg === null
		? m.ledger_insights_protein_grams_per_day()
		: m.ledger_insights_protein_per_kg()}
	{...estimate}
	sampleSize={result.sampleSize}
>
	{#snippet children()}
		{#if result.perKg !== null && perKg !== null}
			<ScaleBar
				marker={onScale(result.perKg)}
				band={[
					onScale(PROTEIN_PER_DAY_BAND_LOW_G_PER_KG),
					onScale(PROTEIN_PER_DAY_BAND_HIGH_G_PER_KG)
				]}
				ticks={[
					{ at: 0, label: '0' },
					{ at: onScale(PROTEIN_PER_DAY_BAND_LOW_G_PER_KG), label: low },
					{ at: onScale(PROTEIN_PER_DAY_BAND_HIGH_G_PER_KG), label: high }
				]}
				label={m.ledger_insights_protein_scale({
					value: perKg,
					max: formatNumber(PROTEIN_PER_DAY_SCALE_MAX_G_PER_KG),
					low,
					high
				})}
			/>
		{:else}
			<p class="type-body-dense text-ink-secondary">
				{m.ledger_insights_protein_weight_needed()}
			</p>
		{/if}
		{#if perKg !== null || result.lowestMeal}
			<div class="flex flex-col">
				{#if perKg !== null}
					<LedgerRow
						label={m.ledger_insights_protein_average()}
						value="{grams} g"
						density="dense"
					/>
				{/if}
				{#if result.lowestMeal}
					<LedgerRow
						label={m.ledger_insights_protein_lowest_meal({
							meal: mealLabel(result.lowestMeal.mealType)
						})}
						value="{formatGrams(result.lowestMeal.avgProtein)} g"
						density="dense"
					/>
				{/if}
			</div>
		{/if}
		<p class="type-label text-ink-secondary">
			<NumText text={m.ledger_insights_protein_guide()} />
		</p>
	{/snippet}
</InsightCard>
