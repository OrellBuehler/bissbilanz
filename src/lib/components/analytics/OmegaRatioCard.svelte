<script lang="ts">
	import InsightCard from './InsightCard.svelte';
	import { computeOmegaRatio } from '$lib/analytics/food-quality';
	import { aggregateEntriesByDay } from '$lib/analytics/daily-coverage';
	import type { AdequacyAssessment } from '$lib/analytics/nutrient-reference';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import { preferencesService } from '$lib/services/preferences-service.svelte';
	import { formatNutrient, formatGrams } from '$lib/utils/number';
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

	const dailyAggregates = $derived.by(() =>
		aggregateEntriesByDay(nutrientEntries, ['omega3', 'omega6'] as const).map((day) => ({
			date: day.date,
			omega3: day.values.omega3 ?? 0,
			omega6: day.values.omega6 ?? 0,
			coverage: Math.min(day.coverage.omega3, day.coverage.omega6)
		}))
	);

	// The ratio is shown without a verdict; each fatty acid is judged on its own
	// adequate intake (see OmegaResult in food-quality.ts).
	const result = $derived.by(() => {
		if (dailyAggregates.length === 0) return null;
		return computeOmegaRatio(dailyAggregates, sex);
	});

	const verdictLabel = (a: AdequacyAssessment) => {
		if (a.verdict === 'likely_adequate') return m.analytics_adequacy_likely_adequate();
		if (a.verdict === 'depends_on_sex') return m.analytics_adequacy_depends_on_sex();
		return m.analytics_adequacy_no_conclusion();
	};

	const verdictClass = (a: AdequacyAssessment) => {
		if (a.verdict === 'likely_adequate') return 'text-green-600 dark:text-green-400';
		if (a.verdict === 'depends_on_sex') return 'text-amber-600 dark:text-amber-400';
		return 'text-muted-foreground';
	};

	const reference = (a: AdequacyAssessment) =>
		m.analytics_omega_reference({
			amount:
				a.targetLow !== a.targetHigh
					? `${formatGrams(a.targetLow)}–${formatGrams(a.targetHigh)} g`
					: `${formatGrams(a.target)} g`
		});
</script>

<InsightCard
	{loading}
	title={m.analytics_omega()}
	headline={result?.ratio != null
		? m.analytics_omega_headline({ ratio: (Math.round(result.ratio * 10) / 10).toString() })
		: m.analytics_omega_no_data()}
	confidence={result?.confidence ?? 'insufficient'}
	sampleSize={result?.sampleSize ?? 0}
	borderColor="border-green-500"
>
	{#snippet children()}
		{#if result?.ratio != null}
			<div class="space-y-3">
				<div class="grid grid-cols-2 gap-3">
					{#each [{ label: 'Omega-3', avg: result.avgOmega3, adequacy: result.omega3Adequacy }, { label: 'Omega-6', avg: result.avgOmega6, adequacy: result.omega6Adequacy }] as item (item.label)}
						<div>
							<p class="text-[11px] text-muted-foreground uppercase tracking-wide">{item.label}</p>
							<p class="text-sm font-semibold tabular-nums">
								{formatNutrient(item.avg, 'g')}
							</p>
							{#if item.adequacy}
								<p class="text-[11px] text-muted-foreground tabular-nums">
									{reference(item.adequacy)}
								</p>
								<p class="text-[11px] {verdictClass(item.adequacy)}">
									{verdictLabel(item.adequacy)}
								</p>
							{/if}
						</div>
					{/each}
				</div>
				{#if sex === null}
					<p class="text-[11px] text-muted-foreground">{m.analytics_adequacy_set_sex()}</p>
				{/if}
				<p class="text-xs text-muted-foreground">{m.analytics_omega_note()}</p>
				<p class="text-xs text-muted-foreground">{m.analytics_omega_limitation()}</p>
				<p class="text-[11px] text-muted-foreground">{m.analytics_omega_sources()}</p>
			</div>
		{/if}
	{/snippet}
</InsightCard>
