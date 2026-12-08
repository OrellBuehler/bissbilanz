<script lang="ts">
	import InsightCard from './InsightCard.svelte';
	import { cardEstimate } from '$lib/insights/estimate';
	import InsightBarRow from '$lib/components/insights/InsightBarRow.svelte';
	import { getConfidenceLevel } from '$lib/analytics/correlation';
	import type { AdequacyVerdict } from '$lib/analytics/nutrient-reference';
	import { nutrientReferenceSet } from '$lib/analytics/nutrient-reference-sets';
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

	// The server labels are English-only; the app's own nutrient names follow the locale.
	const displayName = (n: { key: string; label: string }) => {
		if (n.key === 'fiber') return m.macro_fiber();
		const def = NUTRIENT_BY_KEY.get(n.key);
		return def ? nutrientName(def) : n.label;
	};

	const verdictLabel = (v: AdequacyVerdict) => {
		switch (v) {
			case 'likely_adequate':
				return m.analytics_adequacy_likely_adequate();
			case 'uncertain':
				return m.analytics_adequacy_uncertain();
			case 'likely_inadequate':
				return m.analytics_adequacy_likely_inadequate();
			case 'no_conclusion':
				return m.analytics_adequacy_no_conclusion();
			case 'above_limit':
				return m.analytics_adequacy_above_limit();
			case 'depends_on_sex':
				return m.analytics_adequacy_depends_on_sex();
		}
	};

	const rowLabel = (n: NutrientGap) => {
		const set = n.referenceSet == null ? null : nutrientReferenceSet(n.referenceSet);
		if (set === 'custom') {
			if (n.verdict === 'likely_adequate')
				return n.referenceType === 'cdrr'
					? m.ledger_insights_adequacy_within_custom()
					: m.ledger_insights_adequacy_meets_custom();
			if (n.verdict === 'no_conclusion') return m.ledger_insights_adequacy_below_custom();
			if (n.verdict === 'above_limit') return m.ledger_insights_adequacy_above_custom();
		}
		const label =
			set === 'ch' && n.verdict === 'uncertain' && n.referenceType === 'rda'
				? m.ledger_insights_adequacy_below_recommended()
				: verdictLabel(n.verdict);
		return referenceSet !== 'us' && set === 'us'
			? `${label} · ${m.ledger_insights_reference_from_us()}`
			: label;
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

	const pctText = (n: { pct: number; pctLow: number; pctHigh: number }) =>
		Math.round(n.pctLow) !== Math.round(n.pctHigh)
			? `${Math.round(n.pctLow)}–${Math.round(n.pctHigh)}%`
			: `${Math.round(n.pct)}%`;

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
							caption="{rowLabel(nutrient)} · {round(
								nutrient.avgIntake
							)} {nutrient.unit} · {m.analytics_adequacy_days({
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
			{#if sex === null}
				<p class="type-label text-ink-secondary">{m.analytics_adequacy_set_sex()}</p>
			{/if}
		{:else}
			<p class="type-body-dense text-ink-secondary">{m.insights_no_data()}</p>
		{/if}
	{/snippet}
</InsightCard>
