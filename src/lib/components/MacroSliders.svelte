<script lang="ts">
	import { Slider } from '$lib/components/ui/slider/index.js';
	import * as m from '$lib/paraglide/messages';
	import { formatGrams } from '$lib/utils/number';
	import {
		type Macro,
		gramsToPct,
		pctToGrams,
		clamp,
		MIN_PCT,
		MAX_PCT
	} from '$lib/utils/macro-calc';
	import { cn } from '$lib/utils';

	let {
		calorieGoal,
		proteinGoal = $bindable(),
		carbGoal = $bindable(),
		fatGoal = $bindable(),
		onValidChange
	}: {
		calorieGoal: number;
		proteinGoal: number;
		carbGoal: number;
		fatGoal: number;
		onValidChange?: (valid: boolean) => void;
	} = $props();

	let initial = gramsToPct(proteinGoal, carbGoal, fatGoal);
	let pcts = $state({
		protein: clamp(initial.protein),
		carbs: clamp(initial.carbs),
		fat: clamp(100 - clamp(initial.protein) - clamp(initial.carbs))
	});

	let totalPct = $derived(pcts.protein + pcts.carbs + pcts.fat);

	let prevValid: boolean | undefined;
	$effect(() => {
		const valid = totalPct === 100;
		if (valid !== prevValid) {
			prevValid = valid;
			onValidChange?.(valid);
		}
	});

	$effect(() => {
		proteinGoal = pctToGrams(pcts.protein, 'protein', calorieGoal);
		carbGoal = pctToGrams(pcts.carbs, 'carbs', calorieGoal);
		fatGoal = pctToGrams(pcts.fat, 'fat', calorieGoal);
	});

	// The macro colour only on the slider's track; the thumb and the numbers stay ink.
	const macros = [
		{
			key: 'protein' as Macro,
			label: () => m.macro_protein(),
			track: '[&_[data-slot=slider-range]]:bg-protein'
		},
		{
			key: 'carbs' as Macro,
			label: () => m.macro_carbs(),
			track: '[&_[data-slot=slider-range]]:bg-carbs'
		},
		{
			key: 'fat' as Macro,
			label: () => m.macro_fat(),
			track: '[&_[data-slot=slider-range]]:bg-fat'
		}
	] as const;

	const goals = { protein: () => proteinGoal, carbs: () => carbGoal, fat: () => fatGoal };
</script>

<div class="flex flex-col">
	<div class="flex items-baseline justify-between gap-3 border-b border-hairline pt-5 pb-2">
		<p class="type-eyebrow text-ink-secondary">{m.goals_macro_split()}</p>
		<p
			class={cn(
				'type-label font-semibold',
				totalPct === 100 ? 'text-positive' : 'text-destructive'
			)}
			aria-live="polite"
		>
			{m.goals_total()} <span class="num">{totalPct}%</span>
		</p>
	</div>
	{#each macros as macro (macro.key)}
		<div class="flex touch-none flex-col gap-3 border-b border-hairline py-3">
			<div class="flex items-baseline justify-between gap-3">
				<label for="macro-{macro.key}" class="type-body text-ink">{macro.label()}</label>
				<span class="type-row-value-large text-ink"
					>{formatGrams(goals[macro.key]())} g
					<span class="text-ink-secondary">· {pcts[macro.key]}%</span></span
				>
			</div>
			<Slider
				id="macro-{macro.key}"
				type="single"
				value={pcts[macro.key]}
				min={MIN_PCT}
				max={MAX_PCT}
				step={1}
				class={macro.track}
				aria-label={macro.label()}
				onValueChange={(v: number) => (pcts[macro.key] = v)}
			/>
		</div>
	{/each}
</div>
