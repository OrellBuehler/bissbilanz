<script lang="ts">
	import ScaleBar from '$lib/components/ledger/ScaleBar.svelte';
	import InsightBarRow from './InsightBarRow.svelte';
	import { MACRO_BAR_CLASS } from '$lib/utils/colors';
	import type { DayRow, Goals, MacroKey } from '$lib/utils/insights';
	import { summarizeGoalAdherence, type GoalRule } from '$lib/analytics/goal-adherence';
	import { formatKcal, formatGrams } from '$lib/utils/number';
	import * as m from '$lib/paraglide/messages';

	let {
		rows,
		goals,
		activityGoalAdjustment = false,
		activityCreditPercent = 100
	}: {
		rows: DayRow[];
		goals: Goals | null;
		activityGoalAdjustment?: boolean;
		activityCreditPercent?: number;
	} = $props();

	const macros: Record<MacroKey, { label: () => string; goalKey: keyof Goals }> = {
		calories: { label: () => m.macro_calories(), goalKey: 'calorieGoal' },
		protein: { label: () => m.macro_protein(), goalKey: 'proteinGoal' },
		carbs: { label: () => m.macro_carbs(), goalKey: 'carbGoal' },
		fat: { label: () => m.macro_fat(), goalKey: 'fatGoal' },
		fiber: { label: () => m.macro_fiber(), goalKey: 'fiberGoal' }
	};

	const formatGoal = (key: MacroKey, value: number) =>
		key === 'calories' ? `${formatKcal(value)} kcal` : `${formatGrams(value)} g`;

	const summary = $derived(
		goals
			? summarizeGoalAdherence(rows, goals, {
					enabled: activityGoalAdjustment,
					creditPercent: activityCreditPercent
				})
			: null
	);
	const pct = (n: number, total: number) => (total > 0 ? Math.round((n / total) * 100) : 0);
	const overall = $derived(summary ? pct(summary.met, summary.eligible) : 0);

	const ruleLabel = (rule: GoalRule, goal: string) => {
		if (rule === 'minimum') return m.insights_goal_rule_minimum({ goal });
		if (rule === 'maximum') return m.insights_goal_rule_maximum({ goal });
		return m.insights_goal_rule_range({ goal });
	};

	const beyond = (below: number, above: number) =>
		[
			below > 0 ? m.insights_goal_days_below({ count: below.toString() }) : null,
			above > 0 ? m.insights_goal_days_above({ count: above.toString() }) : null
		]
			.filter(Boolean)
			.join(' · ') || undefined;
</script>

{#if !goals}
	<p class="type-body-dense text-ink-secondary">{m.insights_no_goals()}</p>
{:else if summary}
	<div class="flex flex-wrap items-baseline gap-x-2.5">
		<span class="type-figure text-ink">{overall}%</span>
		<span class="type-body-dense text-ink"
			>{m.insights_goal_checks_met({
				met: summary.met.toString(),
				total: summary.eligible.toString()
			})}</span
		>
	</div>
	<ScaleBar
		marker={overall / 100}
		ticks={[
			{ at: 0, label: '0%' },
			{ at: 0.5, label: '50%' },
			{ at: 1, label: '100%' }
		]}
		label={m.ledger_insights_adherence_scale({ value: overall })}
	/>
	<div class="flex flex-col">
		{#each summary.macros as row (row.key)}
			{@const macro = macros[row.key]}
			<InsightBarRow
				label={macro.label()}
				suffix={ruleLabel(row.rule, formatGoal(row.key, goals[macro.goalKey]))}
				value={m.ledger_insights_days_met({ met: row.met, total: row.eligible })}
				progress={row.eligible > 0 ? row.met / row.eligible : 0}
				fillClass={MACRO_BAR_CLASS[row.key]}
				barText={m.insights_goal_days_met({
					met: row.met.toString(),
					total: row.eligible.toString()
				})}
				caption={beyond(row.below, row.above)}
			/>
		{/each}
	</div>
	{#if activityGoalAdjustment}
		<p class="type-label text-ink-secondary">{m.insights_goal_activity_note()}</p>
	{/if}
{/if}
