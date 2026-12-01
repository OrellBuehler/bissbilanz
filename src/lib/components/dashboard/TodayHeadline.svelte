<script lang="ts">
	import HeroNumber from '$lib/components/ledger/HeroNumber.svelte';
	import NumText from '$lib/components/ledger/NumText.svelte';
	import MacroColumns, { type MacroColumn } from '$lib/components/ledger/MacroColumns.svelte';
	import { formatKcal, formatGrams } from '$lib/utils/number';
	import type { MacroTotals } from '$lib/utils/nutrition';
	import type { MacroKey } from '$lib/utils/colors';
	import * as m from '$lib/paraglide/messages';

	type Goals = {
		calorieGoal: number;
		proteinGoal: number;
		carbGoal: number;
		fatGoal: number;
		fiberGoal: number;
	};

	type Props = {
		totals: MacroTotals;
		/** Activity-adjusted goals; null when no goals are set. */
		goals: Goals | null;
		/** kcal the day's activity added to the calorie goal. */
		activityBonus?: number;
	};

	let { totals, goals, activityBonus = 0 }: Props = $props();

	const eaten = $derived(Math.round(totals.calories));
	const goal = $derived(goals && goals.calorieGoal > 0 ? Math.round(goals.calorieGoal) : null);
	const left = $derived(goal === null ? null : goal - eaten);
	const over = $derived(left !== null && left < 0);

	const columns = $derived.by((): MacroColumn[] => {
		const spec: { key: Exclude<MacroKey, 'calories'>; label: string; goal: number | null }[] = [
			{ key: 'protein', label: m.macro_protein(), goal: goals?.proteinGoal ?? null },
			{ key: 'carbs', label: m.macro_carbs(), goal: goals?.carbGoal ?? null },
			{ key: 'fat', label: m.macro_fat(), goal: goals?.fatGoal ?? null },
			{ key: 'fiber', label: m.macro_fiber(), goal: goals?.fiberGoal ?? null }
		];
		return spec.map(({ key, label, goal }) => {
			const value = totals[key];
			const shown = value >= 10 ? String(Math.round(value)) : formatGrams(value);
			return goal
				? {
						key,
						label,
						value: shown,
						suffix: `/${Math.round(goal)}`,
						progress: value / goal,
						valueText: m.ledger_macro_progress_text({ value: shown, goal: Math.round(goal) })
					}
				: { key, label, value: shown, suffix: ' g' };
		});
	});
</script>

<!-- The day's headline: calories left (or over), then the four macro columns. -->
<div class="flex flex-col gap-[22px]">
	{#if left !== null && goal !== null}
		<HeroNumber
			value={formatKcal(Math.abs(left))}
			unit={over ? m.ledger_kcal_over() : m.ledger_kcal_left()}
			tone={over ? 'destructive' : 'accent'}
			progress={eaten / goal}
			progressLabel={m.ledger_calories_progress()}
			progressText={m.ledger_calories_progress_text({ eaten, goal })}
		>
			{#snippet leftCaption()}
				<NumText format={(v) => m.ledger_kcal_eaten({ value: v })} value={formatKcal(eaten)} />
				{#if activityBonus > 0}
					<span class="ml-2"
						><NumText format={(v) => m.ledger_activity({ value: v })} value={activityBonus} /></span
					>
				{/if}
			{/snippet}
			{#snippet rightCaption()}
				<NumText format={(v) => m.ledger_kcal_goal({ value: v })} value={formatKcal(goal)} />
			{/snippet}
		</HeroNumber>
	{:else}
		<HeroNumber value={formatKcal(eaten)} unit={m.ledger_kcal()} tone="accent">
			{#snippet leftCaption()}
				{m.ledger_kcal_no_goal()}
			{/snippet}
			{#snippet rightCaption()}
				<a href="/goals" class="font-medium text-ledger-accent hover:underline">
					{m.ledger_set_goal()}
				</a>
			{/snippet}
		</HeroNumber>
	{/if}
	<MacroColumns {columns} />
</div>
