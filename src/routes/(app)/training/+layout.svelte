<script lang="ts">
	import { onMount, type Snippet } from 'svelte';
	import EmptyState from '$lib/components/ledger/EmptyState.svelte';
	import ScreenHeader from '$lib/components/ledger/ScreenHeader.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import { preferencesService } from '$lib/services/preferences-service.svelte';
	import { trainingService } from '$lib/services/training-service.svelte';
	import { weightService } from '$lib/services/weight-service.svelte';
	import { useTrainingPreferences } from '$lib/training/access.svelte';
	import * as m from '$lib/paraglide/messages';

	let { children }: { children: Snippet } = $props();

	const training = useTrainingPreferences();
	let checked = $state(false);

	onMount(async () => {
		await preferencesService.refresh();
		checked = true;
	});

	$effect(() => {
		if (!training.enabled) return;
		void trainingService.refresh();
		// The calories of a workout need the body weight of its day.
		void weightService.refresh();
	});
</script>

{#if training.enabled}
	{@render children()}
{:else if checked}
	<div class="flex flex-col gap-4">
		<ScreenHeader title={m.training_title()} />
		<EmptyState title={m.training_off_title()} message={m.training_off()}>
			{#snippet actions()}
				<Button href="/settings#settings-training">{m.training_off_action()}</Button>
			{/snippet}
		</EmptyState>
	</div>
{/if}
