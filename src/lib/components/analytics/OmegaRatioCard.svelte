<script lang="ts">
	import InsightCard from './InsightCard.svelte';
	import InsightBarRow from '$lib/components/insights/InsightBarRow.svelte';
	import { cardEstimate } from '$lib/insights/estimate';
	import { referenceDependsOnSex } from '$lib/insights/adequacy';
	import { computeOmegaRatio } from '$lib/analytics/food-quality';
	import { aggregateEntriesByDay } from '$lib/analytics/daily-coverage';
	import type { AdequacyAssessment } from '$lib/analytics/nutrient-reference';
	import { MIN_NUTRIENT_COVERAGE } from '$lib/analytics/constants.generated';
	import {
		nutrientReferenceSet,
		nutrientReferenceTable
	} from '$lib/analytics/nutrient-reference-sets';
	import { NUTRIENT_BY_KEY } from '$lib/nutrients';
	import { nutrientName } from '$lib/nutrients-i18n';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import { preferencesService } from '$lib/services/preferences-service.svelte';
	import { formatGrams, formatNumber } from '$lib/utils/number';
	import * as m from '$lib/paraglide/messages';

	type NutrientEntry = {
		date: string;
		calories: number;
		omega3: number | null;
		omega6: number | null;
	};

	let {
		nutrientEntries,
		loading
	}: {
		nutrientEntries: NutrientEntry[];
		loading: boolean;
	} = $props();

	const prefs = useLiveQuery(() => preferencesService.preferences(), undefined);
	const sex = $derived(prefs.value?.biologicalSex ?? null);
	const referenceSet = $derived(nutrientReferenceSet(prefs.value?.nutrientReferenceSet));
	const references = $derived(
		nutrientReferenceTable(referenceSet, prefs.value?.customNutrientReferences)
	);
	const sourceOf = (key: string) => references.find((r) => r.nutrientKey === key)?.source ?? 'us';

	const dailyAggregates = $derived.by(() =>
		aggregateEntriesByDay(nutrientEntries, ['omega3', 'omega6'] as const).map((day) => ({
			date: day.date,
			omega3: day.values.omega3 ?? 0,
			omega6: day.values.omega6 ?? 0,
			coverage: Math.min(day.coverage.omega3, day.coverage.omega6),
			calories: day.calories
		}))
	);

	// The ratio is reported without a verdict; each fatty acid is judged on its own
	// adequate intake (see OmegaResult in food-quality.ts), as on Android and iOS.
	const result = $derived.by(() => {
		if (dailyAggregates.length === 0) return null;
		return computeOmegaRatio(dailyAggregates, sex, MIN_NUTRIENT_COVERAGE, references);
	});

	// Below the normal threshold but above the rough floor: a rough estimate.
	const estimate = $derived(
		cardEstimate('omega-ratio', result?.confidence ?? 'insufficient', result?.sampleSize ?? 0)
	);

	const ratioText = $derived(
		result?.ratio != null ? `${formatNumber(Math.round(result.ratio * 10) / 10)}:1` : ''
	);

	const rows = $derived(
		result
			? [
					{ key: 'omega3', intake: result.avgOmega3, adequacy: result.omega3Adequacy },
					{ key: 'omega6', intake: result.avgOmega6, adequacy: result.omega6Adequacy }
				]
			: []
	);

	// Only while the biological sex is unset do the two references differ.
	const sexUnknown = $derived(
		referenceDependsOnSex(result?.omega3Adequacy, result?.omega6Adequacy)
	);

	const label = (key: string) => {
		const def = NUTRIENT_BY_KEY.get(key);
		return def ? nutrientName(def) : key;
	};

	const reference = (key: string, a: AdequacyAssessment) => {
		const amount =
			a.targetLow !== a.targetHigh
				? `${formatGrams(a.targetLow)}–${formatGrams(a.targetHigh)} g`
				: `${formatGrams(a.target)} g`;
		return sourceOf(key) === 'custom'
			? m.ledger_insights_reference_custom({ amount })
			: m.ledger_insights_omega_reference({ amount });
	};

	// An adequate intake only yields these three; the wording and tones are the
	// nutrient adequacy card's, so below the AI stays secondary, not a warning.
	const verdictLabel = (key: string, a: AdequacyAssessment) => {
		if (sourceOf(key) === 'custom') {
			return a.verdict === 'likely_adequate'
				? m.ledger_insights_adequacy_meets_custom()
				: m.ledger_insights_adequacy_below_custom();
		}
		if (a.verdict === 'likely_adequate') return m.analytics_adequacy_likely_adequate();
		if (a.verdict === 'depends_on_sex') return m.analytics_adequacy_depends_on_sex();
		return m.analytics_adequacy_no_conclusion();
	};

	const verdictTone = (a: AdequacyAssessment) => {
		if (a.verdict === 'likely_adequate') return 'ink' as const;
		if (a.verdict === 'depends_on_sex') return 'warning' as const;
		return 'secondary' as const;
	};
</script>

<InsightCard
	{loading}
	title={m.analytics_omega()}
	headline={result?.ratio != null
		? m.analytics_omega_headline({ ratio: formatNumber(Math.round(result.ratio * 10) / 10) })
		: m.analytics_omega_no_data()}
	figure={result?.ratio != null ? ratioText : undefined}
	figureLabel={m.ledger_insights_omega_ratio_label()}
	{...estimate}
	sampleSize={result?.sampleSize ?? 0}
>
	{#snippet children()}
		{#if result?.ratio != null}
			<div class="flex flex-col">
				{#each rows as row (row.key)}
					{#if row.adequacy}
						{@const value = m.ledger_per_day({ value: formatGrams(row.intake) })}
						<InsightBarRow
							label={label(row.key)}
							suffix={reference(row.key, row.adequacy)}
							{value}
							valueTone={verdictTone(row.adequacy)}
							progress={Math.min(row.adequacy.pct, 100) / 100}
							fillClass={row.adequacy.verdict === 'no_conclusion' ? 'bg-ink-tertiary' : 'bg-ink'}
							barText="{value}, {reference(row.key, row.adequacy)}"
							caption={verdictLabel(row.key, row.adequacy)}
							captionStyle="label"
						/>
					{/if}
				{/each}
			</div>
			{#if sexUnknown}
				<p class="type-label text-ink-secondary">{m.analytics_adequacy_set_sex()}</p>
			{/if}
			<p class="type-label text-ink-secondary">{m.ledger_insights_omega_note()}</p>
			<p class="type-label text-ink-secondary">{m.ledger_insights_omega_limitation()}</p>
			<p class="type-label text-ink-secondary">
				{referenceSet === 'ch'
					? m.ledger_insights_omega_sources_ch()
					: referenceSet === 'custom'
						? m.ledger_insights_omega_sources_custom()
						: m.ledger_insights_omega_sources()}
			</p>
		{/if}
	{/snippet}
</InsightCard>
