<script lang="ts">
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import LedgerSection from '$lib/components/ledger/LedgerSection.svelte';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import { trainingService } from '$lib/services/training-service.svelte';
	import { loadHowTo } from '$lib/training/catalog';
	import { setsText } from '$lib/training/format';
	import { equipmentLabel, localized, type Library } from '$lib/training/library.svelte';
	import { lastSetsOf } from '$lib/training/session';
	import { dayLabel } from '$lib/utils/ledger-dates';
	import * as m from '$lib/paraglide/messages';

	type Props = { exerciseId: string; library: Library };

	let { exerciseId, library }: Props = $props();

	const entry = $derived(library.get(exerciseId));
	const exercise = $derived(library.catalog?.exerciseById.get(exerciseId) ?? null);
	const sessions = useLiveQuery(() => trainingService.sessions(), []);
	const past = $derived(
		sessions.value.flatMap((session) => lastSetsOf(session, exerciseId) ?? []).slice(0, 5)
	);

	const muscleNames = (ids: string[]) =>
		ids
			.flatMap((id) => {
				const muscle = library.catalog?.muscleById.get(id);
				return muscle ? [localized(muscle.name)] : [];
			})
			.join(', ');
	const withShare = (share: number) =>
		muscleNames(Object.keys(entry?.muscles ?? {}).filter((id) => entry?.muscles[id] === share));
	const main = $derived(withShare(1));
	const helpers = $derived(withShare(0.5));
	const also = $derived(muscleNames(exercise?.alsoInvolved ?? []));
	const basis = $derived(
		exercise &&
			{
				study: m.training_basis_study(),
				anatomy: m.training_basis_anatomy(),
				convention: m.training_basis_convention()
			}[exercise.basis]
	);
</script>

<div class="flex flex-col gap-6">
	{#if exercise}
		{#await loadHowTo() then texts}
			{#if texts[exerciseId]}
				<LedgerSection title={m.training_how_to()}>
					<p class="type-body pt-3 text-ink">{localized(texts[exerciseId])}</p>
				</LedgerSection>
			{/if}
		{:catch}
			<p class="type-label text-ink-secondary">{m.training_catalog_failed()}</p>
		{/await}
	{/if}

	{#if entry && entry.info.mode !== 'cardio'}
		<LedgerSection title={m.training_muscles()}>
			{#if main}
				<LedgerRow label={m.training_main_muscles()} caption={main} wrap density="comfortable" />
			{/if}
			{#if helpers}
				<LedgerRow
					label={main ? m.training_helper_muscles() : m.training_muscles()}
					caption={helpers}
					wrap
					density="comfortable"
				/>
			{/if}
			{#if also}
				<LedgerRow label={m.training_also_involved()} caption={also} wrap density="comfortable" />
			{/if}
			<LedgerRow
				label={m.training_filter_equipment()}
				value={equipmentLabel(entry.info.equipment)}
				valueFont="text"
				density="comfortable"
				labelSize="dense"
			/>
			{#if basis}
				<p class="type-label pt-2.5 text-ink-secondary">{basis}</p>
			{/if}
		</LedgerSection>
	{/if}

	<LedgerSection title={m.training_past_sets()}>
		{#each past as time (time.sessionId)}
			<LedgerRow
				label={dayLabel(time.date)}
				value={setsText(
					entry?.info.mode ?? 'reps',
					time.sets.filter((s) => s.kind === 'work').map((s) => s.actual),
					entry ? !entry.info.needsWeight : false
				)}
				valueTone="ink"
				href="/training/{time.sessionId}"
			/>
		{:else}
			<p class="type-label py-3 text-ink-secondary">{m.training_never_done()}</p>
		{/each}
	</LedgerSection>
</div>
