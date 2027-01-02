<script lang="ts">
	import type { Snippet } from 'svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import ExpandedRow from '$lib/components/ledger/ExpandedRow.svelte';
	import FieldRow from '$lib/components/ledger/FieldRow.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import EffortPicker from './EffortPicker.svelte';
	import { effortLabel } from '$lib/training/effort';
	import { setText } from '$lib/training/format';
	import type { EffortScale } from '$lib/training/preferences';
	import { LONGEST_KM, typedNumber } from '$lib/training/typed-number';
	import type { ItemMode, SetActual, TrainingSet } from '$lib/training/types';
	import * as m from '$lib/paraglide/messages';

	type Props = {
		set: TrainingSet;
		/** "1", "2" ... or the word for a warm-up. */
		label: string;
		mode: ItemMode;
		perSide: boolean;
		/** Bodyweight and band exercises: the weight is extra and optional. */
		extraWeight: boolean;
		scale: EffortScale;
		current?: boolean;
		open: boolean;
		onToggle: () => void;
		onEdit: (patch: SetActual) => void;
		onEffort: (value: number | null) => void;
		/** Buttons under the fields: skip, remove, not done. */
		actions: Snippet;
	};

	let {
		set,
		label,
		mode,
		perSide,
		extraWeight,
		scale,
		current = false,
		open,
		onToggle,
		onEdit,
		onEffort,
		actions
	}: Props = $props();

	const id = $props.id();
	const status = $derived(
		{
			done: m.training_status_done(),
			skipped: m.training_status_skipped(),
			open: m.training_status_open()
		}[set.status]
	);
	const value = $derived(
		set.status === 'skipped'
			? m.training_status_skipped()
			: set.actual && (set.actual.reps != null || set.actual.seconds != null)
				? setText(mode, set.actual, extraWeight)
				: '–'
	);
	const effort = $derived(
		set.effort === null
			? undefined
			: scale === 'rpe'
				? `${m.training_rpe()} ${effortLabel(set.effort, scale)}`
				: `${m.training_reps_left()}: ${effortLabel(set.effort, scale)}`
	);

	/** The field that was just emptied: it stays empty to be typed anew, the set keeps its value. */
	let emptied = $state<keyof SetActual | null>(null);
	$effect(() => {
		if (!open) emptied = null;
	});
	const shown = (field: keyof SetActual, stored: number | null | undefined) =>
		emptied === field ? null : (stored ?? null);
	const enter = (field: keyof SetActual, typed: number | null, factor = 1) => {
		emptied = typed === null ? field : null;
		if (typed !== null) onEdit({ [field]: Math.round(typedNumber(typed) * factor) });
	};

	const minutes = $derived(
		set.actual?.seconds == null ? null : Math.round((set.actual.seconds / 60) * 10) / 10
	);
	const km = $derived(set.actual?.meters == null ? null : set.actual.meters / 1000);
</script>

<LedgerRow
	{label}
	{value}
	strong={current}
	valueTone={set.status === 'done' ? 'ink' : 'secondary'}
	caption={effort}
	density="comfortable"
	labelSize="dense"
	divider={!open}
	onclick={onToggle}
	ariaLabel={[label, value, status, effort].filter(Boolean).join(', ')}
/>
{#if open}
	<ExpandedRow class="mb-2 gap-3">
		<div class="flex flex-col">
			{#if mode !== 'cardio'}
				<FieldRow
					id="{id}-kg"
					label={extraWeight ? m.training_extra_weight() : m.training_weight()}
					unit="kg"
					hint={extraWeight ? m.training_extra_weight_hint() : undefined}
					inputmode={extraWeight ? 'text' : 'decimal'}
					bind:value={
						() => set.actual?.kg ?? null,
						(kg) => onEdit({ kg: typedNumber(kg, { signed: extraWeight }) })
					}
				/>
			{/if}
			{#if mode === 'reps'}
				<FieldRow
					id="{id}-reps"
					label={perSide ? m.training_reps_per_side() : m.training_reps_label()}
					bind:value={() => shown('reps', set.actual?.reps), (reps) => enter('reps', reps)}
				/>
			{:else if mode === 'seconds'}
				<FieldRow
					id="{id}-seconds"
					label={perSide ? m.training_left() : m.training_time()}
					unit={m.training_seconds_unit()}
					bind:value={
						() => shown('seconds', set.actual?.seconds), (seconds) => enter('seconds', seconds)
					}
				/>
				{#if perSide && set.status === 'done'}
					<FieldRow
						id="{id}-right"
						label={m.training_right()}
						unit={m.training_seconds_unit()}
						bind:value={
							() => shown('secondsRight', set.actual?.secondsRight),
							(right) => enter('secondsRight', right)
						}
					/>
				{/if}
			{:else}
				<FieldRow
					id="{id}-minutes"
					label={m.training_time()}
					unit={m.training_minutes_unit()}
					bind:value={() => shown('seconds', minutes), (min) => enter('seconds', min, 60)}
				/>
				<FieldRow
					id="{id}-km"
					label={m.training_distance()}
					unit="km"
					bind:value={
						() => km,
						(next) =>
							onEdit({
								meters:
									next === null
										? null
										: Math.round(typedNumber(next, { largest: LONGEST_KM }) * 1000)
							})
					}
				/>
			{/if}
		</div>
		{#if mode === 'reps' && set.kind === 'work' && set.status === 'done'}
			<EffortPicker value={set.effort} {scale} onPick={onEffort} />
		{/if}
		<div class="flex flex-wrap gap-2">
			{@render actions()}
			<Button variant="ghost" size="sm" class="ml-auto" onclick={onToggle}
				>{m.ledger_close()}</Button
			>
		</div>
	</ExpandedRow>
{/if}
