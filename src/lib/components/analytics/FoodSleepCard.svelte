<script lang="ts">
	import InsightCard from './InsightCard.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import { signed } from '$lib/components/insights/ledger-insights';
	import { detectFoodSleepPatterns } from '$lib/analytics/food-sleep';
	import { getConfidenceLevel } from '$lib/analytics/correlation';
	import { localMinutesOfDay, deviceTimeZone } from '$lib/analytics/local-time';
	import * as m from '$lib/paraglide/messages';

	type SleepFoodPoint = {
		date: string;
		eveningCalories: number | null;
		sleepDurationMinutes: number | null;
		sleepQuality: number | null;
	};

	type MealEntry = {
		date: string;
		mealType: string;
		eatenAt: string | null;
		foodId: string | null;
		recipeId: string | null;
		calories: number;
		foodName: string;
	};

	let {
		sleepFoodData = [],
		mealEntries = [],
		loading = false
	}: {
		sleepFoodData: SleepFoodPoint[];
		mealEntries: MealEntry[];
		loading?: boolean;
	} = $props();

	const patterns = $derived.by(() => {
		if (sleepFoodData.length === 0 || mealEntries.length === 0) return null;

		const sleepData = sleepFoodData
			.filter((d) => d.sleepQuality !== null)
			.map((d) => ({ date: d.date, quality: d.sleepQuality as number }));

		if (sleepData.length === 0) return null;

		const timeZone = deviceTimeZone();
		const eveningFoods = mealEntries
			.filter((e) => {
				if (!e.eatenAt) return false;
				const minutes = localMinutesOfDay(e.eatenAt, timeZone);
				return minutes !== null && minutes >= 17 * 60;
			})
			.map((e) => ({
				date: e.date,
				foodId: e.foodId ?? e.recipeId ?? e.foodName,
				foodName: e.foodName,
				nutrients: {}
			}));

		return detectFoodSleepPatterns(eveningFoods, sleepData);
	});

	const sampleSize = $derived.by(() => sleepFoodData.filter((d) => d.sleepQuality !== null).length);
	const confidence = $derived.by(() => getConfidenceLevel(sampleSize));

	// The analytic already applies FDR control and a minimum effect; the card
	// only splits what survived by direction.
	const betterSleep = $derived.by(() =>
		(patterns?.foodImpacts ?? []).filter((f) => f.delta > 0).slice(0, 5)
	);
	const worseSleep = $derived.by(() =>
		(patterns?.foodImpacts ?? []).filter((f) => f.delta < 0).slice(0, 5)
	);

	// The largest effect among the foods listed below leads the card.
	const topImpact = $derived.by(() => {
		let top: (typeof betterSleep)[number] | null = null;
		for (const f of [...betterSleep, ...worseSleep]) {
			if (top === null || Math.abs(f.delta) > Math.abs(top.delta)) top = f;
		}
		return top;
	});
</script>

<InsightCard
	{loading}
	title={m.analytics_food_sleep()}
	headline={m.analytics_food_sleep_headline()}
	figure={topImpact ? signed(topImpact.delta, 1) : undefined}
	figureLabel={topImpact
		? m.ledger_insights_food_sleep_figure({ food: topImpact.foodName })
		: undefined}
	{confidence}
	{sampleSize}
	sampleUnit="nights"
>
	{#snippet children()}
		{@const better = betterSleep}
		{@const worse = worseSleep}
		{#if better.length > 0 || worse.length > 0}
			{#if better.length > 0}
				<div class="flex flex-col gap-1">
					<p class="type-eyebrow text-ink-secondary">{m.analytics_food_sleep_helps()}</p>
					<div class="flex flex-col">
						{#each better as food (food.foodId)}
							<LedgerRow
								label={food.foodName}
								value={signed(food.delta, 1)}
								valueTone="positive"
								density="dense"
							/>
						{/each}
					</div>
				</div>
			{/if}
			{#if worse.length > 0}
				<div class="flex flex-col gap-1">
					<p class="type-eyebrow text-ink-secondary">{m.analytics_food_sleep_hurts()}</p>
					<div class="flex flex-col">
						{#each worse as food (food.foodId)}
							<LedgerRow
								label={food.foodName}
								value={signed(food.delta, 1)}
								valueTone="warning"
								density="dense"
							/>
						{/each}
					</div>
				</div>
			{/if}
			<p class="type-label text-ink-secondary">
				{m.analytics_food_sleep_screened({ n: (patterns?.comparisons ?? 0).toString() })}
			</p>
			<p class="type-label text-ink-secondary">{m.analytics_correlation_disclaimer()}</p>
		{:else if patterns && patterns.comparisons > 0}
			<p class="type-body-dense text-ink-secondary">{m.analytics_food_sleep_none()}</p>
			<p class="type-label text-ink-secondary">
				{m.analytics_food_sleep_screened({ n: patterns.comparisons.toString() })}
			</p>
		{:else}
			<p class="type-body-dense text-ink-secondary">{m.insights_no_data()}</p>
		{/if}
	{/snippet}
</InsightCard>
