<script lang="ts">
	import { untrack } from 'svelte';
	import * as Sentry from '@sentry/sveltekit';
	import { toast } from 'svelte-sonner';
	import { ResponsiveModal } from '$lib/components/ui/responsive-modal/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Switch } from '$lib/components/ui/switch/index.js';
	import ChoiceRow from '$lib/components/ledger/ChoiceRow.svelte';
	import FieldRow from '$lib/components/ledger/FieldRow.svelte';
	import FormField from '$lib/components/ledger/FormField.svelte';
	import LedgerSection from '$lib/components/ledger/LedgerSection.svelte';
	import SettingRow from '$lib/components/ledger/SettingRow.svelte';
	import { trainingService } from '$lib/services/training-service.svelte';
	import { equipmentLabel, localized, type Library } from '$lib/training/library.svelte';
	import { TRAINING_SCHEMA_VERSION, type TrainingExercise } from '$lib/training/types';
	import { cn } from '$lib/utils';
	import * as m from '$lib/paraglide/messages';

	type Props = {
		open: boolean;
		library: Library;
		/** The exercise to change; a new one without it. */
		exercise?: TrainingExercise | null;
		initialName?: string;
		onSaved?: (exercise: TrainingExercise) => void;
	};

	let {
		open = $bindable(false),
		library,
		exercise = null,
		initialName = '',
		onSaved
	}: Props = $props();

	const id = $props.id();
	let name = $state('');
	let equipment = $state('barbell');
	let mode = $state<'reps' | 'seconds'>('reps');
	let perSide = $state(false);
	let weightStep = $state<number | null>(null);
	let shares = $state<Record<string, number>>({});
	let nameMissing = $state(false);
	let saving = $state(false);

	const fill = () => {
		name = exercise?.name ?? initialName;
		equipment = exercise?.doc.equipment ?? 'barbell';
		mode = exercise?.doc.mode === 'seconds' ? 'seconds' : 'reps';
		perSide = exercise?.doc.perSide ?? false;
		weightStep = exercise?.doc.weightStepKg ?? null;
		shares = { ...exercise?.doc.contributions };
		nameMissing = false;
	};

	// Only when it opens: a refresh of the row must not take back what is being typed.
	$effect(() => {
		if (open) untrack(fill);
	});

	const muscles = $derived((library.catalog?.muscles ?? []).filter((muscle) => !muscle.parent));
	const EQUIPMENT = [
		'barbell',
		'dumbbell',
		'machine',
		'cable',
		'bodyweight',
		'kettlebell',
		'band',
		'other'
	];

	const cycle = (muscleId: string) => {
		const { [muscleId]: share, ...others } = shares;
		shares = share === 0.5 ? others : { ...others, [muscleId]: share === 1 ? 0.5 : 1 };
	};

	const save = async () => {
		nameMissing = !name.trim();
		if (nameMissing) return;
		saving = true;
		const row: TrainingExercise = {
			id: exercise?.id ?? crypto.randomUUID(),
			name: name.trim().slice(0, 100),
			archived: exercise?.archived ?? false,
			doc: {
				schemaVersion: TRAINING_SCHEMA_VERSION,
				equipment,
				mode,
				perSide,
				contributions: { ...shares },
				alsoInvolved: exercise?.doc.alsoInvolved ?? [],
				weightStepKg: weightStep && weightStep > 0 ? Math.min(100, weightStep) : null
			}
		};
		try {
			await trainingService.saveExercise(row);
			open = false;
			onSaved?.(row);
		} catch (err) {
			Sentry.captureException(err);
			toast.error(m.error_generic());
		} finally {
			saving = false;
		}
	};
</script>

{#snippet footer()}
	<Button size="lg" class="w-full" disabled={saving} onclick={save}>{m.training_save()}</Button>
{/snippet}

<ResponsiveModal
	bind:open
	title={exercise ? m.training_edit_exercise() : m.training_new_exercise()}
	width="narrow"
	{footer}
>
	<div class="flex flex-col gap-5">
		<FormField
			id="{id}-name"
			label={m.training_name()}
			hint={nameMissing ? m.training_name_missing() : undefined}
		>
			<Input
				id="{id}-name"
				maxlength={100}
				bind:value={name}
				aria-invalid={nameMissing || undefined}
			/>
		</FormField>
		<div class="flex flex-col">
			<ChoiceRow
				label={m.training_filter_equipment()}
				value={equipment}
				options={EQUIPMENT.map((value) => ({ value, label: equipmentLabel(value) }))}
				onChange={(value) => (equipment = value)}
			/>
			<ChoiceRow
				label={m.training_measured_in()}
				value={mode}
				options={[
					{ value: 'reps', label: m.training_mode_reps() },
					{ value: 'seconds', label: m.training_mode_seconds() }
				]}
				onChange={(value) => (mode = value === 'seconds' ? 'seconds' : 'reps')}
			/>
			<SettingRow label={m.training_per_side()} labelFor="{id}-side">
				{#snippet control()}
					<Switch id="{id}-side" bind:checked={perSide} />
				{/snippet}
			</SettingRow>
			<FieldRow
				id="{id}-step"
				label={m.training_weight_step()}
				unit="kg"
				bind:value={weightStep}
				placeholder="2.5"
			/>
		</div>
		<LedgerSection title={m.training_muscles()}>
			<p class="type-label pt-2.5 text-ink-secondary">{m.training_muscles_hint()}</p>
			<div class="flex flex-wrap gap-2 pt-3">
				{#each muscles as muscle (muscle.id)}
					{@const share = shares[muscle.id]}
					<button
						type="button"
						aria-pressed={share !== undefined}
						class={cn(
							'flex min-h-11 items-center gap-1.5 rounded-[10px] border-[1.5px] px-3 text-sm transition-colors',
							share === 1
								? 'border-ink bg-ink text-on-ink'
								: share === 0.5
									? 'border-ink bg-raised text-ink'
									: 'border-hairline text-ink-secondary hover:text-ink'
						)}
						onclick={() => cycle(muscle.id)}
					>
						{localized(muscle.name)}
						{#if share !== undefined}
							<span class="text-xs">{share === 1 ? m.training_main() : m.training_helper()}</span>
						{/if}
					</button>
				{/each}
			</div>
		</LedgerSection>
	</div>
</ResponsiveModal>
