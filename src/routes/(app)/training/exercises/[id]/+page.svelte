<script lang="ts">
	import * as Sentry from '@sentry/sveltekit';
	import { toast } from 'svelte-sonner';
	import { page } from '$app/state';
	import ExerciseDetails from '$lib/components/training/ExerciseDetails.svelte';
	import OwnExerciseForm from '$lib/components/training/OwnExerciseForm.svelte';
	import EmptyState from '$lib/components/ledger/EmptyState.svelte';
	import HeaderTextAction from '$lib/components/ledger/HeaderTextAction.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import ScreenHeader from '$lib/components/ledger/ScreenHeader.svelte';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import { trainingService } from '$lib/services/training-service.svelte';
	import { useLibrary } from '$lib/training/library.svelte';
	import * as m from '$lib/paraglide/messages';

	const id = $derived(page.params.id ?? '');
	const library = useLibrary();
	const exercises = useLiveQuery(() => trainingService.exercises(), []);
	const own = $derived(exercises.value.find((exercise) => exercise.id === id) ?? null);
	const entry = $derived(library.get(id));
	let editOpen = $state(false);

	const setArchived = async (archived: boolean) => {
		if (!own) return;
		try {
			await trainingService.saveExercise({ ...own, archived });
		} catch (err) {
			Sentry.captureException(err);
			toast.error(m.error_generic());
		}
	};
</script>

<svelte:head>
	<title>{entry?.info.name ?? m.training_exercises()} — {m.app_title()}</title>
</svelte:head>

<div class="flex flex-col gap-6 md:max-w-2xl">
	<ScreenHeader
		title={entry?.info.name}
		eyebrow={own ? m.training_own() : undefined}
		size="large"
		backHref="/training/exercises"
	>
		{#snippet actions()}
			{#if own}
				<HeaderTextAction onclick={() => (editOpen = true)}>{m.training_edit()}</HeaderTextAction>
			{/if}
		{/snippet}
	</ScreenHeader>

	{#if entry}
		<ExerciseDetails exerciseId={id} {library} />
		{#if own}
			<LedgerRow
				label={own.archived ? m.training_restore() : m.training_archive()}
				caption={own.archived ? undefined : m.training_archive_hint()}
				wrap
				labelTone={own.archived ? 'accent' : 'destructive'}
				density="comfortable"
				divider={false}
				onclick={() => setArchived(!own.archived)}
			/>
		{/if}
	{:else if library.catalog && !exercises.loading}
		<EmptyState title={m.training_search_empty()} />
	{/if}
</div>

<OwnExerciseForm bind:open={editOpen} {library} exercise={own} />
