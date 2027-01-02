<script lang="ts">
	import { goto } from '$lib/i18n';
	import ExercisePicker from '$lib/components/training/ExercisePicker.svelte';
	import OwnExerciseForm from '$lib/components/training/OwnExerciseForm.svelte';
	import HeaderTextAction from '$lib/components/ledger/HeaderTextAction.svelte';
	import ScreenHeader from '$lib/components/ledger/ScreenHeader.svelte';
	import { useLibrary } from '$lib/training/library.svelte';
	import * as m from '$lib/paraglide/messages';

	const library = useLibrary();
	let formOpen = $state(false);
	let newName = $state('');

	const create = (name: string) => {
		newName = name;
		formOpen = true;
	};
</script>

<svelte:head>
	<title>{m.training_exercises()} — {m.app_title()}</title>
</svelte:head>

<div class="flex flex-col gap-[22px] md:max-w-2xl">
	<ScreenHeader title={m.training_exercises()} backHref="/training">
		{#snippet actions()}
			<HeaderTextAction onclick={() => create('')}>{m.training_new_exercise()}</HeaderTextAction>
		{/snippet}
	</ScreenHeader>
	<ExercisePicker
		{library}
		hrefFor={(entry) => `/training/exercises/${entry.info.id}`}
		onCreate={create}
	/>
</div>

<OwnExerciseForm
	bind:open={formOpen}
	{library}
	initialName={newName}
	onSaved={(exercise) => goto(`/training/exercises/${exercise.id}`)}
/>
