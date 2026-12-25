<script lang="ts">
	import InsightCard from './InsightCard.svelte';
	import { cardEstimate } from '$lib/insights/estimate';
	import InsightBarRow from '$lib/components/insights/InsightBarRow.svelte';
	import NumText from '$lib/components/ledger/NumText.svelte';
	import { getConfidenceLevel } from '$lib/analytics/correlation';
	import type { AdequacyVerdict } from '$lib/analytics/nutrient-reference';
	import { NIACIN_EQUIVALENTS_BASIS } from '$lib/analytics/niacin-equivalents';
	import { nutrientReferenceSet } from '$lib/analytics/nutrient-reference-sets';
	import { adequacyRowLabel } from '$lib/insights/adequacy';
	import { NUTRIENT_BY_KEY } from '$lib/nutrients';
	import { nutrientName } from '$lib/nutrients-i18n';
	import type { components } from '$lib/api/generated/schema';
	import * as m from '$lib/paraglide/messages';
	import { formatNumber } from '$lib/utils/number';

	type NutrientGapsReport = components['schemas']['NutrientGapsResponse'];
	type NutrientGap = components['schemas']['NutrientGap'];

	type Props = {
		report: NutrientGapsReport | null;
		loading: boolean;
	};

	let { report, loading }: Props = $props();

	// The whole assessment — coverage gating, sex-specific references, goal overrides —
	// happens server-side in /api/analytics/nutrient-gaps, so this card only renders it.
	const nutrients = $derived(report?.nutrients ?? []);
	const unmeasured = $derived(report?.unmeasured ?? []);
	const sex = $derived(report?.biologicalSex ?? null);
	const referenceSet = $derived(nutrientReferenceSet(report?.referenceSet));
	const sampleSize = $derived(report?.days ?? 0);
	const confidence = $derived(getConfidenceLevel(sampleSize));
	// Below the normal threshold but above the rough floor: a rough estimate.
	const estimate = $derived(cardEstimate('nutrient-adequacy', confidence, sampleSize));

	const adequate = $derived(nutrients.filter((n) => n.verdict === 'likely_adequate').length);

	const round = (value: number) => formatNumber(Math.round(value * 10) / 10);

	const niacinEstimated = $derived(
		nutrients.some((n) => n.intakeBasis === NIACIN_EQUIVALENTS_BASIS)
	);

	const lowerBounds = $derived(nutrients.some((n) => n.lowerBound));

	// The verdict of a niacin row rests on its estimated niacin equivalents, so that is the figure shown.
	const intakeText = (n: NutrientGap) => {
		const amount =
			n.intakeBasis === NIACIN_EQUIVALENTS_BASIS
				? `${round(n.assessedIntake ?? n.avgIntake)} ${n.unit} NE`
				: `${round(n.avgIntake)} ${n.unit}`;
		return n.lowerBound ? m.ledger_insights_adequacy_at_least({ amount }) : amount;
	};

	// The server labels are English-only; the app's own nutrient names follow the locale.
	const displayName = (n: { key: string; label: string }) => {
		if (n.key === 'fiber') return m.macro_fiber();
		const def = NUTRIENT_BY_KEY.get(n.key);
		return def ? nutrientName(def) : n.label;
	};

	const verdictTone = (v: AdequacyVerdict) => {
		switch (v) {
			case 'likely_adequate':
				return 'ink' as const;
			case 'uncertain':
			case 'depends_on_sex':
			case 'above_limit':
				return 'warning' as const;
			case 'likely_inadequate':
				return 'destructive' as const;
			case 'no_conclusion':
				return 'secondary' as const;
		}
	};

	const pctText = (n: NutrientGap) => {
		if (n.lowerBound) return `≥ ${Math.round(n.pctLow)}%`;
		return Math.round(n.pctLow) !== Math.round(n.pctHigh)
			? `${Math.round(n.pctLow)}–${Math.round(n.pctHigh)}%`
			: `${Math.round(n.pct)}%`;
	};

	const sexLabel = $derived.by(() => {
		if (sex === 'male') return m.analytics_sex_male();
		if (sex === 'female') return m.analytics_sex_female();
		return m.analytics_sex_unset();
	});

	const basis = $derived.by(() => {
		if (referenceSet === 'ch') return m.ledger_insights_reference_basis_ch({ sex: sexLabel });
		if (referenceSet === 'custom')
			return m.ledger_insights_reference_basis_custom({ sex: sexLabel });
		return m.analytics_rda_basis({ sex: sexLabel });
	});
</script>

<InsightCard
	{loading}
	title={m.analytics_nutrient_adequacy()}
	headline={m.analytics_nutrient_adequacy_headline()}
	figure={nutrients.length > 0 ? `${adequate}/${nutrients.length}` : undefined}
	figureLabel={m.ledger_insights_adequacy_label()}
	{...estimate}
	{sampleSize}
	skeletonClass="h-48"
>
	{#snippet children()}
		{#if nutrients.length > 0 || unmeasured.length > 0}
			{#if nutrients.length > 0}
				<div class="flex flex-col">
					{#each nutrients as nutrient (nutrient.key)}
						{@const text = pctText(nutrient)}
						<InsightBarRow
							label={displayName(nutrient)}
							value={text}
							valueTone={verdictTone(nutrient.verdict)}
							progress={Math.min(nutrient.pct, 100) / 100}
							fillClass={nutrient.verdict === 'no_conclusion' ? 'bg-ink-tertiary' : 'bg-ink'}
							barText={text}
							captionStyle="label"
							caption="{adequacyRowLabel(nutrient, referenceSet)} · {intakeText(
								nutrient
							)} · {m.analytics_adequacy_days({
								days: nutrient.daysMeasured.toString()
							})}"
						/>
					{/each}
				</div>
			{/if}

			{#if unmeasured.length > 0}
				<!-- Shown rather than filtered away: a nutrient nothing measured is unknown,
				     not adequate, and hiding it reads as a clean bill of health. -->
				<div class="flex flex-col gap-1.5 pt-1">
					<p class="type-eyebrow text-ink-secondary">
						{m.analytics_adequacy_unmeasured({ count: unmeasured.length.toString() })}
					</p>
					<p class="type-label text-ink-secondary">
						{unmeasured.map((n) => displayName(n)).join(', ')}
					</p>
					<p class="type-label text-ink-secondary">
						{m.analytics_adequacy_unmeasured_hint()}
					</p>
				</div>
			{/if}

			<p class="type-label text-ink-secondary">{basis}</p>
			{#if lowerBounds}
				<p class="type-label text-ink-secondary">{m.ledger_insights_adequacy_lower_bound_note()}</p>
			{/if}
			{#if niacinEstimated}
				<p class="type-label text-ink-secondary">
					<NumText text={m.ledger_insights_adequacy_niacin_note()} />
				</p>
			{/if}
			{#if sex === null}
				<p class="type-label text-ink-secondary">{m.analytics_adequacy_set_sex()}</p>
			{/if}
		{:else}
			<p class="type-body-dense text-ink-secondary">{m.insights_no_data()}</p>
		{/if}
	{/snippet}
</InsightCard>
