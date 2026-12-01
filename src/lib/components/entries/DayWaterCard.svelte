<script lang="ts">
	import SectionHeader from '$lib/components/ledger/SectionHeader.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import SectionAction from '$lib/components/ledger/SectionAction.svelte';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import { dayPropertiesService } from '$lib/services/day-properties-service.svelte';
	import { preferencesService } from '$lib/services/preferences-service.svelte';
	import {
		clampWaterMl,
		waterProgressPercent,
		DEFAULT_WATER_GOAL_ML,
		MAX_WATER_ML
	} from '$lib/utils/day-properties';
	import { inputText } from '$lib/utils/number';
	import LedgerBar from '$lib/components/ledger/LedgerBar.svelte';
	import X from '@lucide/svelte/icons/x';
	import * as m from '$lib/paraglide/messages';

	let { date }: { date: string } = $props();

	const propsQuery = useLiveQuery(() => dayPropertiesService.watch(date), undefined);
	const prefsQuery = useLiveQuery(() => preferencesService.preferences(), undefined);

	const stored = $derived(propsQuery.value ?? null);
	const waterGoalMl = $derived(prefsQuery.value?.waterGoalMl ?? DEFAULT_WATER_GOAL_ML);

	const waterMl = $derived(stored?.waterMl ?? 0);
	const waterPercent = $derived(waterProgressPercent(waterMl, waterGoalMl));

	let waterDraft = $state('');
	let waterDirty = $state(false);

	// Server/mirror values are the source of truth; the draft only diverges while
	// the field is being edited, so a background refresh must not overwrite it.
	$effect(() => {
		const row = propsQuery.value ?? null;
		if (!waterDirty) waterDraft = row?.waterMl != null ? String(row.waterMl) : '';
	});

	const save = (patch: Parameters<typeof dayPropertiesService.update>[1]) =>
		dayPropertiesService.update(date, patch);

	const draftWater = () => {
		const text = inputText(waterDraft);
		const parsed = text === '' ? null : Number(text);
		return parsed != null && Number.isFinite(parsed) ? clampWaterMl(parsed) : null;
	};

	// Base the increment on the visible draft, not the stored row: a value typed
	// a moment ago may not have landed in the mirror yet when the button fires.
	const addWater = (delta: number) => {
		waterDirty = false;
		const base = draftWater() ?? waterMl;
		const next = clampWaterMl(base + delta);
		waterDraft = next != null ? String(next) : '';
		save({ waterMl: next });
	};

	const commitWater = () => {
		waterDirty = false;
		const next = draftWater();
		if (next === (stored?.waterMl ?? null)) return;
		save({ waterMl: next });
	};

	const clearWater = () => {
		waterDirty = false;
		waterDraft = '';
		save({ waterMl: null });
	};
</script>

<!-- Water: the day's millilitres against the goal on a thin bar, quick adds and a field. -->
<section class="flex flex-col" aria-labelledby="day-water-heading-{date}">
	<SectionHeader id="day-water-heading-{date}" title={m.day_water_title()}>
		{#snippet trailing()}
			<span class="num flex h-9 items-center text-sm font-semibold text-ink">
				{m.day_water_progress({ current: waterMl, goal: waterGoalMl })}
			</span>
			{#if waterMl > 0}
				<SectionAction label={m.day_water_clear()} icon={X} tone="secondary" onclick={clearWater} />
			{/if}
		{/snippet}
	</SectionHeader>
	<div class="flex flex-col gap-3 pt-3">
		<LedgerBar
			value={waterPercent / 100}
			fillClass="bg-ink"
			label={m.day_water_title()}
			valueText={m.day_water_progress({ current: waterMl, goal: waterGoalMl })}
		/>
		<div class="flex items-center gap-2">
			<Button variant="outline" size="sm" class="font-mono" onclick={() => addWater(250)}>
				{m.day_water_add({ amount: 250 })}
			</Button>
			<Button variant="outline" size="sm" class="font-mono" onclick={() => addWater(500)}>
				{m.day_water_add({ amount: 500 })}
			</Button>
			<Label class="sr-only" for="day-water-input-{date}">{m.day_water_input_label()}</Label>
			<div class="relative min-w-0 flex-1">
				<Input
					id="day-water-input-{date}"
					type="number"
					inputmode="numeric"
					min="0"
					max={MAX_WATER_ML}
					step="50"
					class="h-9 pr-10 text-right font-mono"
					bind:value={waterDraft}
					oninput={() => (waterDirty = true)}
					onblur={commitWater}
					onkeydown={(e: KeyboardEvent) => e.key === 'Enter' && commitWater()}
				/>
				<span
					class="type-label pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-ink-secondary"
					aria-hidden="true">{m.day_unit_ml()}</span
				>
			</div>
		</div>
	</div>
</section>
