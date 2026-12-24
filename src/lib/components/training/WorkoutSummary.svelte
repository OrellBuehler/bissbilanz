<script lang="ts">
	import HeroNumber from '$lib/components/ledger/HeroNumber.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import LedgerSection from '$lib/components/ledger/LedgerSection.svelte';
	import FormField from '$lib/components/ledger/FormField.svelte';
	import { Textarea } from '$lib/components/ui/textarea/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import EffortPicker from './EffortPicker.svelte';
	import SetRow from './SetRow.svelte';
	import { clockText, setCount, setsText } from '$lib/training/format';
	import type { Library } from '$lib/training/library.svelte';
	import type { EffortPrompt, EffortScale } from '$lib/training/preferences';
	import {
		findSet,
		unansweredEffort,
		type WorkoutEvent,
		type WorkoutState
	} from '$lib/training/workout-session';
	import type { TrainingItem, TrainingSet } from '$lib/training/types';
	import * as m from '$lib/paraglide/messages';

	type Props = {
		workout: WorkoutState;
		library: Library;
		now: number;
		prompt: EffortPrompt;
		scale: EffortScale;
		setLabel: (item: TrainingItem, set: TrainingSet) => string;
		onEvent: (event: WorkoutEvent) => void;
		onNotes: (notes: string | null) => void;
		onAdd: () => void;
		onPick: (itemId: string) => void;
	};

	let { workout, library, now, prompt, scale, setLabel, onEvent, onNotes, onAdd, onPick }: Props =
		$props();

	const id = $props.id();
	const sets = $derived(workout.doc.items.flatMap((item) => item.sets));
	const done = $derived(sets.filter((s) => s.status === 'done').length);
	const open = $derived(sets.filter((s) => s.status === 'open').length);
	const seconds = $derived((now - Date.parse(workout.startedAt)) / 1000);

	// Answered ones stay listed until the summary is left, so a tap can be corrected.
	let asked = $state<string[]>([]);
	$effect(() => {
		const missing = unansweredEffort(workout, prompt).filter((setId) => !asked.includes(setId));
		if (missing.length > 0) asked = [...asked, ...missing];
	});
	/** An exercise without open sets unfolds here, so its last set can be corrected too. */
	let unfolded = $state<string | null>(null);
	let openRow = $state<string | null>(null);

	const questions = $derived(
		asked.flatMap((setId) => {
			const found = findSet(workout, setId);
			return found && found.set.status === 'done' ? [found] : [];
		})
	);
</script>

<div class="flex flex-col gap-7">
	<HeroNumber
		size="display"
		tone="ink"
		value={clockText(seconds)}
		unit={m.training_duration()}
		trailing={countLine}
	/>
	{#snippet countLine()}{setCount(done)}{/snippet}

	{#if done === 0}
		<p class="type-label text-ink-secondary">{m.training_nothing_done()}</p>
	{:else if open > 0}
		<p class="type-label text-ink-secondary">
			{open === 1
				? m.training_open_sets_one({ count: open })
				: m.training_open_sets_other({ count: open })}
		</p>
	{/if}

	{#if questions.length > 0}
		<LedgerSection title={scale === 'rpe' ? m.training_rpe() : m.training_reps_left()}>
			<div class="flex flex-col gap-5 pt-4">
				{#each questions as { item, set } (set.id)}
					<EffortPicker
						value={set.effort}
						{scale}
						context="{library.nameOf(item.exerciseId, item.name)}, {m.training_set_of({
							index: item.sets.filter((s) => s.kind === set.kind).indexOf(set) + 1,
							count: item.sets.filter((s) => s.kind === set.kind).length
						})}"
						onPick={(value) => onEvent({ type: 'effort', setId: set.id, value })}
					/>
				{/each}
			</div>
		</LedgerSection>
	{/if}

	<LedgerSection title={m.training_exercises()}>
		{#each workout.doc.items as item (item.id)}
			{@const info = library.get(item.exerciseId)?.info}
			{@const closed = item.sets.filter((s) => s.status === 'done' && s.actual)}
			<LedgerRow
				label={library.nameOf(item.exerciseId, item.name)}
				caption={closed.length > 0
					? setsText(
							item.mode,
							closed.map((s) => s.actual!),
							info ? !info.needsWeight : false
						)
					: m.training_status_open()}
				wrap
				density="comfortable"
				onclick={() => {
					if (item.sets.some((s) => s.status === 'open')) onPick(item.id);
					else unfolded = unfolded === item.id ? null : item.id;
				}}
				value="{closed.length} / {item.sets.length}"
			/>
			{#if unfolded === item.id}
				<div class="pb-3 pl-4">
					{#each item.sets as set (set.id)}
						<SetRow
							{set}
							label={setLabel(item, set)}
							mode={item.mode}
							perSide={item.perSide}
							extraWeight={info ? !info.needsWeight : false}
							{scale}
							open={openRow === set.id}
							onToggle={() => (openRow = openRow === set.id ? null : set.id)}
							onEdit={(patch) => onEvent({ type: 'edit', setId: set.id, patch })}
							onEffort={(value) => onEvent({ type: 'effort', setId: set.id, value })}
						>
							{#snippet actions()}
								<Button
									variant="outline"
									size="sm"
									onclick={() => onEvent({ type: 'undo', setId: set.id })}
									>{m.training_not_done()}</Button
								>
							{/snippet}
						</SetRow>
					{/each}
					<Button
						variant="link"
						class="h-11!"
						onclick={() =>
							onEvent({
								type: 'addSet',
								itemId: item.id,
								setId: crypto.randomUUID(),
								kind: 'work'
							})}>{m.training_add_set()}</Button
					>
				</div>
			{/if}
		{/each}
		<LedgerRow
			label={m.training_add_exercise()}
			labelTone="accent"
			density="comfortable"
			divider={false}
			onclick={onAdd}
		/>
	</LedgerSection>

	<FormField id="{id}-notes" label={m.training_notes()}>
		<Textarea
			id="{id}-notes"
			rows={2}
			maxlength={4000}
			value={workout.doc.notes ?? ''}
			oninput={(e) => onNotes(e.currentTarget.value || null)}
		/>
	</FormField>
</div>
