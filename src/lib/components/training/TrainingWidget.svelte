<script lang="ts">
	import * as Sentry from '@sentry/sveltekit';
	import DashboardCard from '$lib/components/dashboard/DashboardCard.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import SectionAction from '$lib/components/ledger/SectionAction.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import { trainingService } from '$lib/services/training-service.svelte';
	import { getWorkout, isLiveElsewhere } from '$lib/stores/workout.svelte';
	import { durationText, exerciseNames, sessionSummary, sessionTitle } from '$lib/training/format';
	import { useLibrary } from '$lib/training/library.svelte';
	import { durationMinutes } from '$lib/training/session';
	import { timeLabel } from '$lib/utils/ledger-dates';
	import * as m from '$lib/paraglide/messages';

	let { date, isToday }: { date: string; isToday: boolean } = $props();

	const library = useLibrary();
	const sessionsQuery = useLiveQuery(() => trainingService.sessionsOn(date), []);
	const workout = $derived(getWorkout());
	const running = $derived(isToday ? workout : null);
	const sessions = $derived(sessionsQuery.value.filter((s) => s.id !== workout?.id));

	$effect(() => {
		trainingService.refresh().catch((err: unknown) => Sentry.captureException(err));
	});
</script>

<DashboardCard title={m.training_title()} contentClass="pt-0">
	{#snippet headerRight()}
		<SectionAction label={m.insights_see_more()} href="/training"
			>{m.insights_see_more()}</SectionAction
		>
	{/snippet}
	{#if running}
		<LedgerRow
			label={exerciseNames(running.doc.items, library.nameOf) || m.training_running_empty()}
			caption={`${m.training_running()} · ${m.training_running_since({ time: timeLabel(running.startedAt) })}`}
			density="picker"
			labelSize="body"
			href="/training/workout"
			chevron
		/>
	{/if}
	{#each sessions as session (session.id)}
		<LedgerRow
			label={sessionTitle(session, library.nameOf)}
			caption={isLiveElsewhere(session)
				? m.training_other_device()
				: sessionSummary(session, library.nameOf)}
			value={session.endedAt ? durationText(durationMinutes(session)) : '–'}
			density="picker"
			labelSize="body"
			href="/training/{session.id}"
		/>
	{/each}
	{#if !running && sessions.length === 0 && !sessionsQuery.loading}
		<div class="flex flex-col items-start gap-2.5 pt-2.5">
			<p class="type-label text-ink-secondary">{m.training_widget_empty()}</p>
			<Button variant="outline" size="sm" href="/training">{m.training_widget_log()}</Button>
		</div>
	{/if}
</DashboardCard>
