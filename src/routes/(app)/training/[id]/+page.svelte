<script lang="ts">
	import * as Sentry from '@sentry/sveltekit';
	import { toast } from 'svelte-sonner';
	import { page } from '$app/state';
	import { goto } from '$lib/i18n';
	import CardioForm from '$lib/components/training/CardioForm.svelte';
	import ExercisePicker from '$lib/components/training/ExercisePicker.svelte';
	import OwnExerciseForm from '$lib/components/training/OwnExerciseForm.svelte';
	import SetRow from '$lib/components/training/SetRow.svelte';
	import WorkoutDetailsForm from '$lib/components/training/WorkoutDetailsForm.svelte';
	import EmptyState from '$lib/components/ledger/EmptyState.svelte';
	import HeaderTextAction from '$lib/components/ledger/HeaderTextAction.svelte';
	import HeroNumber from '$lib/components/ledger/HeroNumber.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import LedgerSection from '$lib/components/ledger/LedgerSection.svelte';
	import ScreenHeader from '$lib/components/ledger/ScreenHeader.svelte';
	import * as AlertDialog from '$lib/components/ui/alert-dialog/index.js';
	import { Button, buttonVariants } from '$lib/components/ui/button/index.js';
	import { ResponsiveModal } from '$lib/components/ui/responsive-modal/index.js';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import { trainingService } from '$lib/services/training-service.svelte';
	import { FORGOTTEN_AFTER_MS, getWorkout, startWorkout } from '$lib/stores/workout.svelte';
	import { useTrainingPreferences } from '$lib/training/access.svelte';
	import { distanceText, sessionTitle } from '$lib/training/format';
	import { useLibrary } from '$lib/training/library.svelte';
	import {
		addPastItem,
		canBeDone,
		doneSets,
		durationMinutes,
		editSession,
		newItem,
		ownInfo,
		removePastItem,
		repeatItems,
		type ExerciseInfo
	} from '$lib/training/session';
	import type { TrainingItem, TrainingSession, TrainingSet } from '$lib/training/types';
	import type { WorkoutEvent } from '$lib/training/workout-session';
	import { headerDayLabel, timeLabel } from '$lib/utils/ledger-dates';
	import * as m from '$lib/paraglide/messages';

	const id = $derived(page.params.id ?? '');
	const library = useLibrary();
	const training = useTrainingPreferences();
	const query = useLiveQuery(() => trainingService.session(id));
	const session = $derived((query.value ?? null) as TrainingSession | null);

	let openRow = $state<string | null>(null);
	let editOpen = $state(false);
	let starting = $state(false);
	let pickerOpen = $state(false);
	let ownFormOpen = $state(false);
	let ownName = $state('');
	let removeOpen = $state(false);
	let removing = $state<TrainingItem | null>(null);

	const isStrength = $derived(session?.doc.activity === 'strength');
	/** A workout that still runs, here or on another device, is only shown. */
	const readOnly = $derived(
		!!session &&
			!session.endedAt &&
			(getWorkout()?.id === session.id ||
				Date.now() - Date.parse(session.updatedAt ?? session.startedAt) < FORGOTTEN_AFTER_MS)
	);
	const cardio = $derived.by(() => {
		const minutes = session?.doc.cardio;
		if (!minutes) return null;
		const parts = [
			[m.training_easy(), minutes.easyMin],
			[m.training_moderate(), minutes.moderateMin],
			[m.training_hard(), minutes.hardMin]
		] as const;
		return {
			text: parts
				.filter(([, value]) => value > 0)
				.map(([label, value]) => `${label} ${value}`)
				.join(', '),
			total: minutes.easyMin + minutes.moderateMin + minutes.hardMin,
			source: {
				rating: m.training_from_rating(),
				type: m.training_from_type(),
				heart: m.training_from_heart()
			}[minutes.source]
		};
	});

	const change = async (...events: WorkoutEvent[]) => {
		const catalog = library.catalog;
		if (!catalog) return;
		try {
			await trainingService.changeSession(
				id,
				(stored) => stored && editSession(stored, events, catalog)
			);
		} catch (err) {
			Sentry.captureException(err);
			toast.error(m.error_generic());
		}
	};

	const addSet = (item: TrainingItem) => {
		const setId = crypto.randomUUID();
		const needsWeight = library.get(item.exerciseId)?.info.needsWeight;
		void change({ type: 'addSet', itemId: item.id, setId }, { type: 'done', setId, needsWeight });
		openRow = setId;
	};
	const addExercise = async (info: ExerciseInfo) => {
		const rules = library.catalog?.rules;
		if (!session || !rules) return;
		pickerOpen = false;
		const item = newItem(info, await trainingService.lastTime(info.id, session.id), rules);
		await change(...addPastItem(item, info.needsWeight));
		openRow = item.sets[0].id;
	};
	const removeExercise = () => {
		removeOpen = false;
		if (removing) void change(...removePastItem(removing));
	};
	/** Counts a set and opens the next one that is not counted yet. */
	const count = (item: TrainingItem, set: TrainingSet) => {
		void change(...(set.status === 'skipped' ? [{ type: 'undo' as const, setId: set.id }] : []), {
			type: 'done',
			setId: set.id
		});
		openRow = item.sets.find((other) => other !== set && other.status === 'open')?.id ?? null;
	};
	/** Counted out: the set stays listed as skipped, so a slip can be taken back. */
	const uncount = (set: TrainingSet) =>
		change({ type: 'undo', setId: set.id }, { type: 'skipSet', setId: set.id });

	const remove = async () => {
		if (!session) return;
		try {
			await trainingService.deleteSession(session.id);
			await goto('/training', { replace: true });
		} catch (err) {
			Sentry.captureException(err);
			toast.error(m.error_generic());
		}
	};

	const repeat = async () => {
		if (!session || starting) return;
		starting = true;
		try {
			const items = await repeatItems(session, library, trainingService.lastTime);
			await startWorkout({ name: session.doc.name, items });
			await goto('/training/workout');
		} catch (err) {
			Sentry.captureException(err);
			toast.error(m.error_generic());
		} finally {
			starting = false;
		}
	};

	const setLabel = (item: TrainingItem, set: TrainingSet) => {
		const index = item.sets.filter((other) => other.kind === set.kind).indexOf(set) + 1;
		return set.kind === 'warmup'
			? `${m.training_warmup()} ${index}`
			: `${m.training_set()} ${index}`;
	};
</script>

<svelte:head>
	<title
		>{session ? sessionTitle(session, library.nameOf) : m.training_workout()} — {m.app_title()}</title
	>
</svelte:head>

{#if !session}
	<div class="flex flex-col gap-4">
		<ScreenHeader title={m.training_workout()} backHref="/training" />
		{#if !query.loading}
			<EmptyState title={m.training_not_found()} />
		{/if}
	</div>
{:else}
	<div class="flex flex-col gap-6 md:max-w-2xl">
		<ScreenHeader
			size="large"
			eyebrow={headerDayLabel(session.date)}
			title={sessionTitle(session, library.nameOf)}
			backHref="/training"
		>
			{#snippet actions()}
				{#if !readOnly}
					<HeaderTextAction onclick={() => (editOpen = true)}>{m.training_edit()}</HeaderTextAction>
				{/if}
			{/snippet}
		</ScreenHeader>

		{#if session.endedAt}
			<HeroNumber
				size="display"
				tone="ink"
				value={durationMinutes(session)}
				unit={m.training_minutes_unit()}
			/>
		{:else}
			<p class="type-body-dense text-ink-secondary">
				{readOnly ? m.training_other_device() : m.training_not_finished()}
			</p>
		{/if}

		<LedgerSection title={m.training_summary()}>
			<LedgerRow
				label={m.training_time()}
				value={session.endedAt
					? `${timeLabel(session.startedAt)} – ${timeLabel(session.endedAt)}`
					: timeLabel(session.startedAt)}
			/>
			{#if isStrength}
				<LedgerRow label={m.training_sets()} value={doneSets(session).length} />
			{/if}
			{#if session.doc.distanceM}
				<LedgerRow label={m.training_distance()} value={distanceText(session.doc.distanceM)} />
			{/if}
			{#if cardio && cardio.total > 0}
				<LedgerRow
					label={m.training_cardio_minutes()}
					caption={cardio.source}
					value={cardio.text}
					valueFont="text"
					density="comfortable"
					labelSize="dense"
				/>
			{/if}
			{#if session.netKcal != null}
				<LedgerRow
					label={m.training_kcal()}
					suffix={session.doc.energy?.source === 'manual' ? undefined : m.training_estimated()}
					value="{session.netKcal} kcal"
				/>
			{/if}
		</LedgerSection>

		{#each session.doc.items as item (item.id)}
			{@const info = library.get(item.exerciseId)?.info}
			<LedgerSection
				title={library.nameOf(item.exerciseId, item.name)}
				status={item.group ? m.training_superset() : undefined}
			>
				{#if item.note}<p class="type-label pt-2.5 text-ink-secondary">{item.note}</p>{/if}
				{#each item.sets as set (set.id)}
					<SetRow
						{set}
						label={setLabel(item, set)}
						mode={item.mode}
						perSide={item.perSide}
						extraWeight={info?.extraWeight ?? false}
						scale={training.effortScale}
						open={!readOnly && openRow === set.id}
						onToggle={() => {
							if (!readOnly) openRow = openRow === set.id ? null : set.id;
						}}
						onEdit={(patch) => change({ type: 'edit', setId: set.id, patch })}
						onEffort={(value) => change({ type: 'effort', setId: set.id, value })}
					>
						{#snippet actions()}
							{#if set.status === 'done'}
								<Button variant="outline" size="sm" onclick={() => uncount(set)}
									>{m.training_not_done()}</Button
								>
							{:else}
								<Button
									variant="outline"
									size="sm"
									disabled={!canBeDone(item, set, info?.needsWeight)}
									onclick={() => count(item, set)}>{m.training_done()}</Button
								>
								<Button
									variant="destructive"
									size="sm"
									onclick={() => change({ type: 'removeSet', setId: set.id })}
									>{m.training_remove_set()}</Button
								>
							{/if}
						{/snippet}
					</SetRow>
				{/each}
				{#if !readOnly}
					<div class="flex flex-wrap justify-between gap-x-5">
						<Button variant="link" class="h-11!" onclick={() => addSet(item)}
							>{m.training_add_set()}</Button
						>
						<Button
							variant="link"
							class="h-11! text-destructive"
							onclick={() => {
								removing = item;
								removeOpen = true;
							}}>{m.training_remove_exercise()}</Button
						>
					</div>
				{/if}
			</LedgerSection>
		{/each}

		{#if isStrength && !readOnly}
			<Button
				size="lg"
				variant={session.doc.items.length > 0 ? 'outline' : 'default'}
				class="md:max-w-xs"
				disabled={!library.catalog}
				onclick={() => (pickerOpen = true)}>{m.training_add_exercise()}</Button
			>
		{/if}

		{#if session.doc.notes}
			<LedgerSection title={m.training_notes()}>
				<p class="type-body pt-3 break-words whitespace-pre-wrap text-ink">{session.doc.notes}</p>
			</LedgerSection>
		{/if}

		{#if isStrength && session.doc.items.length > 0 && !getWorkout()}
			<Button
				size="lg"
				variant="outline"
				class="md:max-w-xs"
				disabled={starting || !library.catalog}
				onclick={repeat}>{m.training_repeat()}</Button
			>
		{/if}
	</div>

	{#if isStrength}
		<WorkoutDetailsForm bind:open={editOpen} {session} onDelete={remove} />
		<ResponsiveModal bind:open={pickerOpen} title={m.training_add_exercise()} openFull>
			<ExercisePicker
				{library}
				onPick={(entry) => addExercise(entry.info)}
				withCardio
				onCreate={(name) => {
					ownName = name;
					ownFormOpen = true;
				}}
			/>
		</ResponsiveModal>
		<OwnExerciseForm
			bind:open={ownFormOpen}
			{library}
			initialName={ownName}
			onSaved={(exercise) =>
				library.catalog && addExercise(ownInfo(exercise, library.catalog.rules))}
		/>
		<AlertDialog.Root bind:open={removeOpen}>
			<AlertDialog.Content>
				<AlertDialog.Header>
					<AlertDialog.Title
						>{m.training_remove_exercise_title({
							name: removing ? library.nameOf(removing.exerciseId, removing.name) : ''
						})}</AlertDialog.Title
					>
					<AlertDialog.Description
						>{m.training_remove_exercise_description()}</AlertDialog.Description
					>
				</AlertDialog.Header>
				<AlertDialog.Footer>
					<AlertDialog.Cancel>{m.training_keep()}</AlertDialog.Cancel>
					<AlertDialog.Action
						class={buttonVariants({ variant: 'destructive' })}
						onclick={removeExercise}>{m.training_remove_exercise()}</AlertDialog.Action
					>
				</AlertDialog.Footer>
			</AlertDialog.Content>
		</AlertDialog.Root>
	{:else}
		<CardioForm bind:open={editOpen} {library} {session} onDelete={remove} />
	{/if}
{/if}
