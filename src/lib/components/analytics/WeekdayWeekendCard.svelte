<script lang="ts">
	import InsightCard from './InsightCard.svelte';
	import { cardEstimate } from '$lib/insights/estimate';
	import InsightBarRow from '$lib/components/insights/InsightBarRow.svelte';
	import { signed } from '$lib/components/insights/ledger-insights';
	import { computeWeekdayWeekendSplit } from '$lib/analytics/weekday-weekend';
	import { formatKcal, formatNumber } from '$lib/utils/number';
	import * as m from '$lib/paraglide/messages';

	type NutrientEntry = {
		date: string;
		calories: number;
		protein: number;
		carbs: number;
		fat: number;
		fiber: number;
	};

	let {
		nutrientEntries,
		loading
	}: {
		nutrientEntries: NutrientEntry[];
		loading: boolean;
	} = $props();

	const dailyAggregates = $derived.by(() => {
		const byDate = new Map<string, NutrientEntry>();
		for (const entry of nutrientEntries) {
			if (!byDate.has(entry.date)) {
				byDate.set(entry.date, {
					date: entry.date,
					calories: 0,
					protein: 0,
					carbs: 0,
					fat: 0,
					fiber: 0
				});
			}
			const day = byDate.get(entry.date)!;
			day.calories += entry.calories;
			day.protein += entry.protein;
			day.carbs += entry.carbs;
			day.fat += entry.fat;
			day.fiber += entry.fiber;
		}
		return [...byDate.values()];
	});

	const result = $derived.by(() => {
		if (dailyAggregates.length === 0) return null;
		return computeWeekdayWeekendSplit(dailyAggregates);
	});

	// Past 10% apart the two kinds of day are called uneven (the old red/green split).
	const uneven = $derived(Math.abs(result?.calorieDeltaPct ?? 0) > 10);

	const top = $derived(
		result ? Math.max(result.weekday.avgCalories, result.weekend.avgCalories) : 0
	);
	const share = (avgCalories: number) => (top > 0 ? avgCalories / top : 0);

	const statLine = $derived.by(() => {
		if (!result) return '';
		const parts = [
			`${signed(result.calorieDeltaPct, 0)}%`,
			m.analytics_weekend_days({ n: result.weekend.days.toString() })
		];
		if (result.pValue !== null)
			parts.push(m.analytics_p_value({ p: formatNumber(result.pValue, 3) }));
		return parts.join(' · ');
	});

	// Below the normal threshold but above the rough floor: a rough estimate.
	const estimate = $derived(
		cardEstimate(
			'weekday-weekend',
			result?.confidence ?? 'insufficient',
			result ? Math.min(result.weekday.days, result.weekend.days) : 0,
			() =>
				m.ledger_insights_rough_weekday_weekend({
					weekdays: result?.weekday.days ?? 0,
					weekend: result?.weekend.days ?? 0
				})
		)
	);
</script>

<InsightCard
	{loading}
	title={m.analytics_weekday_weekend()}
	headline={m.analytics_weekday_weekend_headline({
		delta: formatKcal(Math.abs(result?.calorieDelta ?? 0))
	})}
	figure={result ? signed(result.calorieDelta, 0) : undefined}
	figureLabel={m.ledger_insights_weekend_label()}
	status={result
		? uneven
			? m.ledger_insights_weekend_uneven()
			: m.ledger_insights_weekend_even()
		: undefined}
	statusTone={uneven ? 'warning' : 'positive'}
	{...estimate}
	sampleSize={result?.sampleSize ?? 0}
>
	{#snippet children()}
		{#if result}
			<div class="flex flex-col">
				<InsightBarRow
					label={m.analytics_weekday_label()}
					suffix=" {m.analytics_adequacy_days({ days: result.weekday.days.toString() })}"
					value="{formatKcal(result.weekday.avgCalories)} {m.ledger_kcal()}"
					progress={share(result.weekday.avgCalories)}
					fillClass="bg-calories"
				/>
				<InsightBarRow
					label={m.analytics_weekend_label()}
					suffix=" {m.analytics_adequacy_days({ days: result.weekend.days.toString() })}"
					value="{formatKcal(result.weekend.avgCalories)} {m.ledger_kcal()}"
					progress={share(result.weekend.avgCalories)}
					fillClass="bg-calories"
				/>
			</div>
			<p class="type-meta text-ink-secondary">{statLine}</p>
		{/if}
	{/snippet}
</InsightCard>
