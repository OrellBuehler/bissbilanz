<script lang="ts">
	import InsightCard from './InsightCard.svelte';
	import { cardEstimate } from '$lib/insights/estimate';
	import { computeDIIScore, type DIINutrient } from '$lib/analytics/food-quality';
	import { aggregateEntriesByDay } from '$lib/analytics/daily-coverage';
	import { formatNumber, round2 } from '$lib/utils/number';
	import ScaleBar from '$lib/components/ledger/ScaleBar.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import { NUTRIENT_BY_KEY } from '$lib/nutrients';
	import { nutrientName } from '$lib/nutrients-i18n';
	import type { SectionStatusTone } from '$lib/components/ledger/SectionHeader.svelte';
	import * as m from '$lib/paraglide/messages';

	type NutrientEntry = {
		date: string;
		calories: number;
		fiber?: number | null;
		omega3?: number | null;
		vitaminC?: number | null;
		vitaminD?: number | null;
		vitaminE?: number | null;
		saturatedFat?: number | null;
		transFat?: number | null;
		alcohol?: number | null;
		caffeine?: number | null;
	};

	let {
		nutrientEntries,
		loading
	}: {
		nutrientEntries: NutrientEntry[];
		loading: boolean;
	} = $props();

	const DII_KEYS = [
		'fiber',
		'omega3',
		'vitaminC',
		'vitaminD',
		'vitaminE',
		'saturatedFat',
		'transFat',
		'alcohol',
		'caffeine'
	] as const satisfies readonly DIINutrient[];

	// Days keep null where no food carried the nutrient, plus the calorie share
	// that did — the analytic gates each nutrient on that coverage.
	const dailyInputs = $derived.by(() =>
		aggregateEntriesByDay(nutrientEntries, DII_KEYS).map((day) => ({
			...day.values,
			coverage: day.coverage
		}))
	);

	const result = $derived.by(() => {
		if (dailyInputs.length === 0) return null;
		return computeDIIScore(dailyInputs);
	});

	const contributorLabel = (key: string) => {
		if (key === 'fiber') return m.macro_fiber();
		const def = NUTRIENT_BY_KEY.get(key);
		return def ? nutrientName(def) : key;
	};

	const classLabel = $derived.by(() => {
		const c = result?.classification;
		if (c === 'anti-inflammatory') return m.analytics_dii_anti();
		if (c === 'neutral') return m.analytics_dii_neutral();
		return m.analytics_dii_pro();
	});

	const classTone = $derived.by((): SectionStatusTone => {
		const c = result?.classification;
		if (c === 'anti-inflammatory') return 'positive';
		if (c === 'neutral') return 'secondary';
		return 'destructive';
	});

	// Same scale as the mobile apps: −5 to +5, the anti-inflammatory half marked good.
	const LIMIT = 5;
	const signed = (value: number) =>
		value < 0
			? `−${formatNumber(Math.abs(value), 2)}`
			: `${value > 0 ? '+' : ''}${formatNumber(value, 2)}`;
	const scoreText = $derived(result ? signed(Math.round(result.score * 100) / 100) : '');

	// Below the normal threshold but above the rough floor: a rough estimate.
	const estimate = $derived(
		cardEstimate('dii-score', result?.confidence ?? 'insufficient', result?.sampleSize ?? 0)
	);
</script>

<InsightCard
	{loading}
	title={m.analytics_dii()}
	headline={m.analytics_dii_headline({
		score: formatNumber(Math.round((result?.score ?? 0) * 100) / 100, 2)
	})}
	figure={result ? scoreText : undefined}
	figureLabel={m.ledger_dii_label()}
	status={result ? classLabel : undefined}
	statusTone={classTone}
	{...estimate}
	sampleSize={result?.sampleSize ?? 0}
>
	{#snippet children()}
		{#if result}
			<ScaleBar
				marker={(Math.max(-LIMIT, Math.min(LIMIT, result.score)) + LIMIT) / (2 * LIMIT)}
				band={[0, 0.5]}
				ticks={[
					{ at: 0, label: '−5' },
					{ at: 0.5, label: '0' },
					{ at: 1, label: '+5' }
				]}
				label={m.ledger_dii_scale({ value: scoreText })}
			/>
			{#if result.contributors.length > 0}
				<div class="flex flex-col">
					{#each result.contributors.slice(0, 3) as c (c.nutrient)}
						<LedgerRow
							label={contributorLabel(c.nutrient)}
							value={signed(round2(c.impact))}
							density="dense"
						/>
					{/each}
				</div>
			{/if}
			<p class="type-label text-ink-secondary">
				{m.analytics_dii_coverage({
					pct: Math.round(result.coverageFraction * 100).toString(),
					band: formatNumber(result.neutralBand, 2)
				})} · {m.analytics_dii_source()}
			</p>
		{/if}
	{/snippet}
</InsightCard>
