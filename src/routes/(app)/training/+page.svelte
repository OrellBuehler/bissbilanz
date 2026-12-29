<script lang="ts">
	import { onMount } from 'svelte';
	import * as Sentry from '@sentry/sveltekit';
	import { toast } from 'svelte-sonner';
	import { goto } from '$lib/i18n';
	import CardioForm from '$lib/components/training/CardioForm.svelte';
	import WorkoutDetailsForm from '$lib/components/training/WorkoutDetailsForm.svelte';
	import EmptyState from '$lib/components/ledger/EmptyState.svelte';
	import HeaderTextAction from '$lib/components/ledger/HeaderTextAction.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import LedgerSection from '$lib/components/ledger/LedgerSection.svelte';
	import ScreenHeader from '$lib/components/ledger/ScreenHeader.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import { ResponsiveModal } from '$lib/components/ui/responsive-modal/index.js';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import { trainingService } from '$lib/services/training-service.svelte';
	import {
		FORGOTTEN_AFTER_MS,
		closeForgottenWorkout,
		finishForgottenWorkout,
		getWorkout,
		quietFor,
		startWorkout
	} from '$lib/stores/workout.svelte';
	import {
		distanceText,
		durationText,
		exerciseCount,
		exerciseNames,
		sessionTitle,
		setCount
	} from '$lib/training/format';
	import { useLibrary } from '$lib/training/library.svelte';
	import { distinctWorkouts, doneSets, durationMinutes, repeatItems } from '$lib/training/session';
	import type { TrainingSession } from '$lib/training/types';
	import { lastDoneAt, suggestedEnd } from '$lib/training/workout-session';
	import { dayLabel, timeLabel } from '$lib/utils/ledger-dates';
	import * as m from '$lib/paraglide/messages';

	const PAGE = 20;

	const library = useLibrary();
	const sessionsQuery = useLiveQuery(() => trainingService.sessions(), []);
	const running = $derived(getWorkout());
	const forgotten = $derived(running !== null && quietFor(running) > FORGOTTEN_AFTER_MS);

	let limit = $state(PAGE);
	let startOpen = $state(false);
	let cardioOpen = $state(false);
	let pastOpen = $state(false);
	let starting = $state(false);

	const isLiveElsewhere = (session: TrainingSession) =>
		!session.endedAt &&
		Date.now() - Date.parse(session.updatedAt ?? session.startedAt) < FORGOTTEN_AFTER_MS;

	const others = $derived(sessionsQuery.value.filter((s) => s.id !== running?.id));
	const elsewhere = $derived(others.filter(isLiveElsewhere));
	const history = $derived(others.filter((s) => !isLiveElsewhere(s)));
	/** The last different strength workouts, to start one of them again. */
	const repeatable = $derived(distinctWorkouts(history).slice(0, 6));

	const summaryOf = (session: TrainingSession) => {
		const { doc } = session;
		if (doc.activity !== 'strength') return doc.distanceM ? distanceText(doc.distanceM) : undefined;
		return (
			exerciseNames(doc.items, library.nameOf) ||
			`${exerciseCount(doc.items.length)} · ${setCount(doneSets(session).length)}`
		);
	};

	const start = async (from?: TrainingSession) => {
		if (starting) return;
		starting = true;
		try {
			const items = from ? await repeatItems(from, library, trainingService.lastTime) : [];
			await startWorkout({ name: from?.doc.name ?? null, items });
			startOpen = false;
			await goto('/training/workout');
		} catch (err) {
			Sentry.captureException(err);
			toast.error(m.error_generic());
		} finally {
			starting = false;
		}
	};

	onMount(() => {
		void closeForgottenWorkout().catch((err: unknown) => Sentry.captureException(err));
	});

	const finishForgotten = async () => {
		if (!running) return;
		try {
			if (!(await finishForgottenWorkout())) toast.error(m.training_server_unreachable());
		} catch (err) {
			Sentry.captureException(err);
			toast.error(m.error_generic());
		}
	};
</script>

<svelte:head>
	<title>{m.training_title()} — {m.app_title()}</title>
</svelte:head>

<div class="flex flex-col gap-[22px]">
	<ScreenHeader title={m.training_title()}>
		{#snippet actions()}
			<HeaderTextAction href="/training/exercises">{m.training_exercises()}</HeaderTextAction>
		{/snippet}
	</ScreenHeader>

	{#if running}
		<LedgerSection title={m.training_running()}>
			<LedgerRow
				label={exerciseNames(running.doc.items, library.nameOf) || m.training_running_empty()}
				caption={`${m.training_running_since({ time: timeLabel(running.startedAt) })} · ${setCount(
					running.doc.items.flatMap((i) => i.sets).filter((s) => s.status === 'done').length
				)}`}
				density="picker"
				labelSize="body"
				href="/training/workout"
				chevron
			/>
			{#if forgotten}
				<div class="flex flex-col gap-3 pt-3" role="status">
					<p class="type-body-dense text-ink">
						{m.training_still_training()}
						{lastDoneAt(running) === null
							? m.training_no_set_yet()
							: m.training_last_set_at({ time: timeLabel(suggestedEnd(running)) })}
					</p>
					<div class="flex flex-wrap gap-2">
						<Button href="/training/workout">{m.training_continue()}</Button>
						<Button variant="outline" onclick={finishForgotten}
							>{lastDoneAt(running) === null
								? m.training_discard()
								: m.training_finish_at({ time: timeLabel(suggestedEnd(running)) })}</Button
						>
					</div>
				</div>
			{/if}
		</LedgerSection>
	{/if}

	<div class="flex flex-col gap-1 md:max-w-md">
		<div class="grid grid-cols-1 gap-2.5 min-[400px]:grid-cols-2">
			{#if running}
				<Button size="lg" href="/training/workout">{m.training_continue()}</Button>
			{:else}
				<Button
					size="lg"
					disabled={starting}
					onclick={() => (repeatable.length > 0 ? (startOpen = true) : start())}
					>{m.training_start()}</Button
				>
			{/if}
			<Button size="lg" variant="outline" onclick={() => (cardioOpen = true)}
				>{m.training_log_cardio()}</Button
			>
		</div>
		<Button variant="link" class="h-11! self-start" onclick={() => (pastOpen = true)}
			>{m.training_enter_past()}</Button
		>
	</div>

	{#each elsewhere as session (session.id)}
		<LedgerSection title={m.training_other_device()}>
			<LedgerRow
				label={sessionTitle(session, library.nameOf)}
				caption={`${setCount(doneSets(session).length)} · ${timeLabel(session.updatedAt ?? session.startedAt)}`}
				density="picker"
				labelSize="body"
				href="/training/{session.id}"
				chevron
			/>
		</LedgerSection>
	{/each}

	<LedgerSection title={m.training_history()} total={history.length || undefined}>
		{#each history.slice(0, limit) as session (session.id)}
			<LedgerRow
				label={sessionTitle(session, library.nameOf)}
				suffix={dayLabel(session.date)}
				caption={summaryOf(session)}
				value={session.endedAt ? durationText(durationMinutes(session)) : '–'}
				density="picker"
				labelSize="body"
				href="/training/{session.id}"
			/>
		{:else}
			{#if !sessionsQuery.loading}
				<EmptyState title={m.training_history_empty_title()} message={m.training_history_empty()} />
			{/if}
		{/each}
		{#if history.length > limit}
			<Button variant="outline" class="mt-4 w-full" onclick={() => (limit += PAGE)}
				>{m.training_show_more()}</Button
			>
		{/if}
	</LedgerSection>
</div>

<ResponsiveModal bind:open={startOpen} title={m.training_start()} width="narrow">
	<div class="flex flex-col gap-6">
		<LedgerRow
			label={m.training_start_empty()}
			caption={m.training_start_empty_hint()}
			density="picker"
			labelSize="body"
			disabled={starting}
			onclick={() => start()}
		/>
		<LedgerSection title={m.training_start_again()}>
			{#each repeatable as session (session.id)}
				<LedgerRow
					label={exerciseNames(session.doc.items, library.nameOf)}
					caption={[
						session.doc.name,
						dayLabel(session.date),
						exerciseCount(session.doc.items.length)
					]
						.filter(Boolean)
						.join(' · ')}
					density="picker"
					labelSize="body"
					disabled={starting || !library.catalog}
					onclick={() => start(session)}
				/>
			{/each}
		</LedgerSection>
	</div>
</ResponsiveModal>

<CardioForm bind:open={cardioOpen} {library} />
<WorkoutDetailsForm bind:open={pastOpen} onCreated={(id) => goto(`/training/${id}`)} />
