<script lang="ts">
	import SectionHeader from '$lib/components/ledger/SectionHeader.svelte';
	import SectionAction from '$lib/components/ledger/SectionAction.svelte';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import { dayPropertiesService } from '$lib/services/day-properties-service.svelte';
	import { clampActivityCalories, MAX_ACTIVITY_CALORIES } from '$lib/utils/day-properties';
	import { inputText } from '$lib/utils/number';
	import HeartPulse from '@lucide/svelte/icons/heart-pulse';
	import X from '@lucide/svelte/icons/x';
	import * as m from '$lib/paraglide/messages';

	let { date }: { date: string } = $props();

	const propsQuery = useLiveQuery(() => dayPropertiesService.watch(date), undefined);

	const stored = $derived(propsQuery.value ?? null);

	const activitySourceLabel = $derived.by(() => {
		if (stored?.activityCaloriesSource === 'apple_health')
			return m.day_properties_activity_source_apple_health();
		if (stored?.activityCaloriesSource === 'health_connect')
			return m.day_properties_activity_source_health_connect();
		return null;
	});

	let activityDraft = $state('');
	let activityDirty = $state(false);
	let activityNoteDraft = $state('');
	let activityNoteDirty = $state(false);

	// Server/mirror values are the source of truth; drafts only diverge while a
	// field is being edited, so a background refresh must not overwrite them.
	$effect(() => {
		const row = propsQuery.value ?? null;
		if (!activityDirty)
			activityDraft = row?.activityCalories != null ? String(row.activityCalories) : '';
		if (!activityNoteDirty) activityNoteDraft = row?.activityNote ?? '';
	});

	const save = (patch: Parameters<typeof dayPropertiesService.update>[1]) =>
		dayPropertiesService.update(date, patch);

	const commitActivity = () => {
		activityDirty = false;
		const text = inputText(activityDraft);
		const parsed = text === '' ? null : Number(text);
		const next = parsed != null && Number.isFinite(parsed) ? clampActivityCalories(parsed) : null;
		if (next === (stored?.activityCalories ?? null)) return;
		save({ activityCalories: next });
	};

	const commitActivityNote = () => {
		activityNoteDirty = false;
		const trimmed = activityNoteDraft.trim();
		const next = trimmed === '' ? null : trimmed.slice(0, 200);
		if (next === (stored?.activityNote ?? null)) return;
		save({ activityNote: next });
	};

	const clearActivity = () => {
		activityDirty = false;
		activityNoteDirty = false;
		activityDraft = '';
		activityNoteDraft = '';
		save({ activityCalories: null, activityNote: null });
	};
</script>

<!-- Activity: calories burned and what it was. Informational: never subtracted. -->
<section class="flex flex-col" aria-labelledby="day-activity-heading-{date}">
	<SectionHeader id="day-activity-heading-{date}" title={m.day_activity_title()}>
		{#snippet trailing()}
			{#if stored?.activityCalories != null || stored?.activityNote}
				<SectionAction
					label={m.day_activity_clear()}
					icon={X}
					tone="secondary"
					onclick={clearActivity}
				/>
			{/if}
		{/snippet}
	</SectionHeader>
	<div class="flex flex-col gap-2.5 pt-3">
		<div class="flex items-center gap-2">
			<Label class="sr-only" for="day-activity-input-{date}">{m.day_activity_input_label()}</Label>
			<div class="relative w-28 shrink-0">
				<Input
					id="day-activity-input-{date}"
					type="number"
					inputmode="numeric"
					min="0"
					max={MAX_ACTIVITY_CALORIES}
					step="10"
					class="h-9 pr-11 text-right font-mono"
					placeholder="0"
					bind:value={activityDraft}
					oninput={() => (activityDirty = true)}
					onblur={commitActivity}
					onkeydown={(e: KeyboardEvent) => e.key === 'Enter' && commitActivity()}
				/>
				<span
					class="type-label pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-ink-secondary"
					aria-hidden="true">{m.foods_kcal()}</span
				>
			</div>
			<Input
				class="h-9 min-w-0 flex-1"
				maxlength={200}
				placeholder={m.day_activity_note_placeholder()}
				aria-label={m.day_activity_note_placeholder()}
				bind:value={activityNoteDraft}
				oninput={() => (activityNoteDirty = true)}
				onblur={commitActivityNote}
			/>
		</div>
		{#if activitySourceLabel}
			<p class="type-label flex items-center gap-1.5 text-ink-secondary">
				<HeartPulse class="size-3.5" />
				{activitySourceLabel}
			</p>
		{/if}
		<p class="type-label text-ink-secondary">{m.day_activity_informational()}</p>
	</div>
</section>
