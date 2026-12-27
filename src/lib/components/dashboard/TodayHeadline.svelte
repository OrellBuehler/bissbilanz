<script lang="ts">
	import HeroNumber from '$lib/components/ledger/HeroNumber.svelte';
	import NumText from '$lib/components/ledger/NumText.svelte';
	import MacroColumns, { type MacroColumn } from '$lib/components/ledger/MacroColumns.svelte';
	import { formatKcal, formatGrams } from '$lib/utils/number';
	import type { MacroTotals } from '$lib/utils/nutrition';
	import type { MacroKey } from '$lib/utils/colors';
	import { todayHero, type TodayHero, type TodayHeroCaption } from '$lib/utils/today-hero';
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
		/** The todayHeroFigure preference: which number leads. */
		figure?: string | null;
		/** Calories of the day's planned meals still open, and where the plan is. */
		planned?: { calories: number; href: string } | null;
	};

	let { totals, goals, activityBonus = 0, figure = null, planned = null }: Props = $props();

	const hero = $derived(
		todayHero({
			mode: figure,
			eaten: totals.calories,
			goal: goals?.calorieGoal ?? null,
			activityBonus
		})
	);

	const UNITS: Record<TodayHero['label'], () => string> = {
		left: () => m.ledger_kcal_left(),
		over: () => m.ledger_kcal_over(),
		eaten: () => m.ledger_kcal_eaten_unit(),
		budget: () => m.ledger_kcal_budget(),
		kcal: () => m.ledger_kcal()
	};

	const CAPTIONS: Record<TodayHeroCaption['kind'], (value: string) => string> = {
		eaten: (value) => m.ledger_kcal_eaten({ value }),
		left: (value) => m.ledger_kcal_left_caption({ value }),
		over: (value) => m.ledger_kcal_over_caption({ value }),
		goal: (value) => m.ledger_kcal_goal({ value })
	};

	// From the hero's own rounded figures, so both lines agree.
	const thenLeft = $derived(
		planned && hero.goal !== null ? hero.goal - hero.eaten - planned.calories : null
	);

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

{#snippet caption(part: TodayHeroCaption | null)}
	{#if part}
		<NumText format={CAPTIONS[part.kind]} value={formatKcal(part.value)} />
	{/if}
{/snippet}

<!-- The day's headline: the figure the user picked (calories left by default),
     the other two under the bar, then the four macro columns. -->
<div class="flex flex-col gap-[22px]">
	{#if hero.goal !== null}
		<HeroNumber
			value={formatKcal(hero.figure)}
			unit={UNITS[hero.label]()}
			tone={hero.tone}
			progress={hero.progress}
			barClass={hero.over ? 'bg-destructive' : 'bg-ledger-accent'}
			progressLabel={m.ledger_calories_progress()}
			progressText={m.ledger_calories_progress_text({ eaten: hero.eaten, goal: hero.goal })}
		>
			{#snippet leftCaption()}
				{@render caption(hero.leftCaption)}
				{#if hero.activityNote !== null}
					<span class="ml-2"
						><NumText
							format={(v) => m.ledger_activity({ value: v })}
							value={hero.activityNote}
						/></span
					>
				{/if}
			{/snippet}
			{#snippet rightCaption()}
				{@render caption(hero.rightCaption)}
			{/snippet}
		</HeroNumber>
	{:else}
		<HeroNumber value={formatKcal(hero.figure)} unit={UNITS[hero.label]()} tone={hero.tone}>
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
	{#if planned}
		<a
			href={planned.href}
			class="type-label -my-2.5 flex min-h-11 items-center justify-between gap-3 border-y border-hairline text-ink-secondary hover:bg-raised"
		>
			<span
				><NumText
					format={(v) => m.mealplan_still_planned({ value: v })}
					value={formatKcal(planned.calories)}
				/></span
			>
			{#if thenLeft !== null}
				<span class="text-right"
					><NumText
						format={(v) =>
							thenLeft < 0
								? m.mealplan_then_over({ value: v })
								: m.mealplan_then_left({ value: v })}
						value={formatKcal(Math.abs(thenLeft))}
					/></span
				>
			{/if}
		</a>
	{/if}
	<MacroColumns {columns} />
</div>
