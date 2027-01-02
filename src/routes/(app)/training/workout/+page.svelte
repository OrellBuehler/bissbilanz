<script lang="ts">
	import * as Sentry from '@sentry/sveltekit';
	import Ellipsis from '@lucide/svelte/icons/ellipsis';
	import { onMount, tick } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { goto } from '$lib/i18n';
	import EffortPicker from '$lib/components/training/EffortPicker.svelte';
	import ExerciseDetails from '$lib/components/training/ExerciseDetails.svelte';
	import ExercisePicker from '$lib/components/training/ExercisePicker.svelte';
	import OwnExerciseForm from '$lib/components/training/OwnExerciseForm.svelte';
	import RestStrip from '$lib/components/training/RestStrip.svelte';
	import SetRow from '$lib/components/training/SetRow.svelte';
	import SetTicks from '$lib/components/training/SetTicks.svelte';
	import ValueStepper from '$lib/components/training/ValueStepper.svelte';
	import WorkoutExercises from '$lib/components/training/WorkoutExercises.svelte';
	import WorkoutSummary from '$lib/components/training/WorkoutSummary.svelte';
	import BottomActionBar from '$lib/components/ledger/BottomActionBar.svelte';
	import ChoiceRow from '$lib/components/ledger/ChoiceRow.svelte';
	import EmptyState from '$lib/components/ledger/EmptyState.svelte';
	import FormField from '$lib/components/ledger/FormField.svelte';
	import HeaderTextAction from '$lib/components/ledger/HeaderTextAction.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import LedgerSection from '$lib/components/ledger/LedgerSection.svelte';
	import ScreenHeader from '$lib/components/ledger/ScreenHeader.svelte';
	import * as AlertDialog from '$lib/components/ui/alert-dialog/index.js';
	import { Button, buttonVariants } from '$lib/components/ui/button/index.js';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import { ResponsiveModal } from '$lib/components/ui/responsive-modal/index.js';
	import { dismiss, isDismissed } from '$lib/stores/hints.svelte';
	import { trainingService } from '$lib/services/training-service.svelte';
	import {
		closeForgottenWorkout,
		discardWorkout,
		dispatchWorkout,
		finishWorkout,
		getWorkout,
		isWorkoutUnsaved,
		settleWorkout,
		updateWorkoutNote,
		uploadWorkout
	} from '$lib/stores/workout.svelte';
	import { useTrainingPreferences } from '$lib/training/access.svelte';
	import { effortLabel } from '$lib/training/effort';
	import { clockText, setCount, setsText, weightText } from '$lib/training/format';
	import { useLibrary } from '$lib/training/library.svelte';
	import { closeSound, endedWatched, playEndSound, unlockSound } from '$lib/training/rest-sound';
	import {
		newItem,
		ownInfo,
		weightStepOf,
		type ExerciseInfo,
		type LastTime
	} from '$lib/training/session';
	import type { SetField, WorkoutEvent } from '$lib/training/workout-session';
	import { findSet, nextSetId, phaseOf } from '$lib/training/workout-session';
	import type { TrainingItem, TrainingSet } from '$lib/training/types';
	import { createScreenWakeLock } from '$lib/utils/wake-lock';
	import * as m from '$lib/paraglide/messages';

	const KEEP_OPEN_HINT = 'workout-keep-open';
	const REST_CHOICES = [0, 30, 45, 60, 90, 120, 150, 180, 240, 300];
	const STEP_CHOICES = [0.5, 1, 1.25, 2, 2.5, 4, 5, 10];

	const library = useLibrary();
	const training = useTrainingPreferences();

	let now = $state(Date.now());
	let summaryOpen = $state(false);
	let listOpen = $state(false);
	let pickerOpen = $state(false);
	let detailsOpen = $state(false);
	let detailsFor = $state<string | null>(null);
	let discardOpen = $state(false);
	let ownFormOpen = $state(false);
	let ownName = $state('');
	let swapping = $state<string | null>(null);
	let openRow = $state<string | null>(null);
	let effortOpen = $state(false);
	let extraWeightFor = $state<string | null>(null);
	let weightMissingFor = $state<string | null>(null);
	let weightInput = $state<HTMLInputElement | null>(null);
	let finishing = $state(false);
	/** Finished or discarded: the page is about to go, without "not on this device". */
	let leaving = $state(false);
	let checking = $state(false);
	let last = $state<{ exerciseId: string; time: LastTime | null } | null>(null);

	const workout = $derived(getWorkout());
	const phase = $derived(workout ? phaseOf(workout, now) : null);
	const nextId = $derived(workout ? (workout.hold?.setId ?? nextSetId(workout)) : null);
	const current = $derived(workout && nextId ? findSet(workout, nextId) : null);
	const showSummary = $derived(
		summaryOpen || (phase === 'complete' && !!workout?.doc.items.length)
	);

	const item = $derived(current?.item ?? null);
	const set = $derived(current?.set ?? null);
	const info = $derived(item ? (library.get(item.exerciseId)?.info ?? null) : null);
	const extraWeight = $derived(info?.extraWeight ?? false);
	const weightMissing = $derived(
		set !== null && weightMissingFor === set.id && set.actual?.kg == null
	);
	/** Stays the exercise it was opened for, though a hold may end and the next one begin. */
	const details = $derived(workout?.doc.items.find((it) => it.id === detailsFor) ?? null);
	const detailsInfo = $derived(details ? (library.get(details.exerciseId)?.info ?? null) : null);
	const takesWeight = $derived(item?.mode === 'reps' || item?.mode === 'seconds');
	const showWeight = $derived(
		item !== null &&
			takesWeight &&
			(!extraWeight ||
				(set?.actual?.kg != null && set.actual.kg !== 0) ||
				extraWeightFor === item.id)
	);
	const ofKind = $derived(item && set ? item.sets.filter((s) => s.kind === set.kind) : []);
	const timed = $derived(item !== null && item.mode !== 'reps');
	const nameOf = (it: TrainingItem) => library.nameOf(it.exerciseId, it.name);
	const following = $derived.by(() => {
		if (!workout || !item) return null;
		const open = (it: TrainingItem) => it.sets.some((s) => s.status === 'open');
		const index = workout.doc.items.indexOf(item);
		return (
			workout.doc.items.find((it, i) => i > index && open(it)) ??
			workout.doc.items.find((it) => it !== item && open(it)) ??
			null
		);
	});

	const asked = $derived(workout?.effortAskedFor ? findSet(workout, workout.effortAskedFor) : null);
	/** The last work set that was done, for an answer nobody was asked for. */
	const latest = $derived.by(() => {
		let found: { item: TrainingItem; set: TrainingSet } | null = null;
		for (const it of workout?.doc.items ?? []) {
			if (it.mode !== 'reps') continue;
			for (const s of it.sets)
				if (
					s.status === 'done' &&
					s.kind === 'work' &&
					(s.doneAt ?? '') > (found?.set.doneAt ?? '')
				)
					found = { item: it, set: s };
		}
		return found;
	});
	const effortFor = $derived(asked ?? (effortOpen ? latest : null));

	const lastText = $derived.by(() => {
		if (!item || last?.exerciseId !== item.exerciseId) return null;
		if (!last.time) return m.training_first_time();
		const work = last.time.sets.filter((s) => s.kind === 'work').map((s) => s.actual);
		return work.length > 0 ? setsText(item.mode, work, extraWeight) : null;
	});
	const holdText = $derived.by(() => {
		const hold = workout?.hold;
		if (!hold) return null;
		return hold.endsAt
			? clockText(Math.ceil((Date.parse(hold.endsAt) - now) / 1000))
			: clockText(Math.floor((now - Date.parse(hold.startedAt)) / 1000));
	});

	$effect(() => {
		const exerciseId = item?.exerciseId;
		if (!exerciseId || last?.exerciseId === exerciseId) return;
		void trainingService
			.lastTime(exerciseId, workout?.id)
			.then((time) => (last = { exerciseId, time }))
			.catch((err: unknown) => Sentry.captureException(err));
	});

	const beat = () => {
		const before = now;
		now = Date.now();
		const ends = [workout?.rest?.endsAt, workout?.hold?.endsAt];
		settleWorkout(now);
		// Only an end that was watched makes a sound, not one that passed while the page slept.
		if (ends.some((end) => end && endedWatched(Date.parse(end), before, now))) playEndSound();
	};

	onMount(() => {
		const wakeLock = createScreenWakeLock();
		void wakeLock.acquire();
		const timer = setInterval(beat, 250);
		const onVisibility = () => {
			if (document.visibilityState === 'visible') {
				beat();
				void checkForgotten();
			} else void upload();
		};
		document.addEventListener('visibilitychange', onVisibility);
		return () => {
			clearInterval(timer);
			document.removeEventListener('visibilitychange', onVisibility);
			void wakeLock.release();
			closeSound();
			void upload();
		};
	});

	const upload = () => uploadWorkout().catch((err: unknown) => Sentry.captureException(err));

	/** After a long break another device may have finished or deleted the workout. */
	const checkForgotten = async () => {
		if (!getWorkout()) return;
		checking = true;
		try {
			await closeForgottenWorkout();
			if (!getWorkout() && !leaving) await goto('/training', { replace: true });
		} catch (err) {
			Sentry.captureException(err);
		} finally {
			checking = false;
		}
	};

	const send = (event: WorkoutEvent): boolean => {
		unlockSound();
		now = Date.now();
		return dispatchWorkout(event, now);
	};

	const done = async () => {
		if (!set || !item) return;
		if (info?.needsWeight && set.actual?.kg == null) {
			weightMissingFor = set.id;
			await tick();
			weightInput?.focus();
			return;
		}
		if (
			send({
				type: 'done',
				setId: set.id,
				needsWeight: info?.needsWeight ?? false,
				effortPrompt: training.effortPrompt
			})
		) {
			effortOpen = false;
			openRow = null;
			navigator.vibrate?.(15);
		}
	};
	const startHold = () => {
		if (set) send({ type: 'startHold', setId: set.id });
	};
	const openDetails = () => {
		detailsFor = item?.id ?? null;
		detailsOpen = true;
	};
	/** Its field stays while it is changed, also when it is empty or 0 on the way. */
	const keepExtraWeight = () => {
		if (extraWeight && item) extraWeightFor = item.id;
	};
	const adjust = (field: SetField, delta: number) => {
		if (!set) return;
		if (field === 'kg') keepExtraWeight();
		send({ type: 'adjust', setId: set.id, field, delta, signed: field === 'kg' && extraWeight });
	};
	const type = (field: SetField, value: number | null) => {
		if (!set) return;
		if (field === 'kg') keepExtraWeight();
		send({ type: 'edit', setId: set.id, patch: { [field]: value } });
	};

	const add = async (added: ExerciseInfo) => {
		const rules = library.catalog?.rules;
		if (!rules) return;
		const item = newItem(added, await trainingService.lastTime(added.id), rules);
		if (swapping) send({ type: 'swapItem', itemId: swapping, item });
		else send({ type: 'addItem', item });
		swapping = null;
		pickerOpen = false;
		listOpen = false;
		summaryOpen = false;
	};
	const openPicker = (itemId: string | null = null) => {
		swapping = itemId;
		listOpen = false;
		pickerOpen = true;
	};

	const finish = async () => {
		if (finishing) return;
		finishing = true;
		leaving = true;
		try {
			const row = await finishWorkout();
			toast.success(m.training_saved());
			await goto(row ? `/training/${row.id}` : '/training', { replace: true });
		} catch (err) {
			leaving = false;
			Sentry.captureException(err);
			toast.error(m.error_generic());
		} finally {
			finishing = false;
		}
	};
	const discard = async () => {
		discardOpen = false;
		leaving = true;
		try {
			await discardWorkout();
			await goto('/training', { replace: true });
		} catch (err) {
			leaving = false;
			Sentry.captureException(err);
			toast.error(m.error_generic());
		}
	};
	const anyDone = $derived(
		workout?.doc.items.some((it) => it.sets.some((s) => s.status === 'done')) ?? false
	);

	const setLabel = (it: TrainingItem, s: TrainingSet) => {
		const index = it.sets.filter((other) => other.kind === s.kind).indexOf(s) + 1;
		return s.kind === 'warmup' ? `${m.training_warmup()} ${index}` : `${m.training_set()} ${index}`;
	};
</script>

<svelte:head>
	<title>{m.training_workout()} — {m.app_title()}</title>
</svelte:head>

{#if !workout && (leaving || checking)}
	<div></div>
{:else if !workout}
	<div class="flex flex-col gap-4">
		<ScreenHeader title={m.training_workout()} backHref="/training" />
		<EmptyState title={m.training_not_found()}>
			{#snippet actions()}
				<Button href="/training">{m.training_title()}</Button>
			{/snippet}
		</EmptyState>
	</div>
{:else}
	<div class="flex min-h-[calc(100dvh-1.75rem)] flex-col gap-4 md:mx-auto md:max-w-xl">
		<ScreenHeader
			size="large"
			eyebrow={showSummary || !item
				? undefined
				: m.training_exercise_of({
						index: workout.doc.items.indexOf(item) + 1,
						count: workout.doc.items.length
					})}
			title={showSummary
				? phase === 'complete'
					? m.training_all_done()
					: m.training_summary()
				: undefined}
			titleContent={showSummary || !item ? undefined : exerciseTitle}
		>
			{#snippet leading()}
				<HeaderTextAction dismiss class="-ml-3" href="/training"
					>{m.ledger_close()}</HeaderTextAction
				>
			{/snippet}
			{#snippet actions()}
				<span class="type-row-value-large px-2 text-ink-secondary" role="timer"
					>{clockText((now - Date.parse(workout.startedAt)) / 1000)}</span
				>
				<DropdownMenu.Root>
					<DropdownMenu.Trigger>
						{#snippet child({ props })}
							<Button {...props} variant="ghost" size="icon" aria-label={m.ledger_more_actions()}>
								<Ellipsis class="size-[22px]" />
							</Button>
						{/snippet}
					</DropdownMenu.Trigger>
					<DropdownMenu.Content align="end">
						<DropdownMenu.Item onSelect={() => (listOpen = true)}
							>{m.training_all_exercises()}</DropdownMenu.Item
						>
						<DropdownMenu.Item onSelect={() => openPicker()}
							>{m.training_add_exercise()}</DropdownMenu.Item
						>
						{#if set && phase !== 'holding'}
							<DropdownMenu.Item onSelect={() => send({ type: 'skipSet', setId: set.id })}
								>{m.training_skip_set()}</DropdownMenu.Item
							>
						{/if}
						{#if !showSummary}
							<DropdownMenu.Item onSelect={() => (summaryOpen = true)}
								>{m.training_finish()}</DropdownMenu.Item
							>
						{/if}
						<DropdownMenu.Separator />
						<DropdownMenu.Item variant="destructive" onSelect={() => (discardOpen = true)}
							>{m.training_discard()}</DropdownMenu.Item
						>
					</DropdownMenu.Content>
				</DropdownMenu.Root>
			{/snippet}
		</ScreenHeader>

		{#snippet exerciseTitle()}
			<h1 class="min-w-0">
				<button
					type="button"
					class="type-title-large -mx-1 rounded-md px-1 text-left break-words text-ink hover:bg-raised"
					onclick={openDetails}>{item ? nameOf(item) : ''}</button
				>
			</h1>
		{/snippet}

		{#if isWorkoutUnsaved()}
			<p class="type-label text-destructive" role="alert">{m.training_not_stored()}</p>
		{/if}

		{#if showSummary}
			<WorkoutSummary
				{workout}
				{library}
				{now}
				prompt={training.effortPrompt}
				scale={training.effortScale}
				{setLabel}
				onEvent={send}
				onNotes={updateWorkoutNote}
				onAdd={() => openPicker()}
				onPick={(itemId) => {
					send({ type: 'pick', itemId });
					summaryOpen = false;
				}}
			/>
			<div class="flex-1"></div>
			<BottomActionBar>
				{#if phase !== 'complete'}
					<Button
						size="lg"
						variant="outline"
						class="flex-none"
						onclick={() => (summaryOpen = false)}>{m.training_back_to_sets()}</Button
					>
				{/if}
				{#if anyDone}
					<Button size="lg" class="flex-1" disabled={finishing} onclick={finish}
						>{m.training_finish()}</Button
					>
				{:else}
					<Button
						size="lg"
						variant="destructive"
						class="flex-1"
						onclick={() => (discardOpen = true)}>{m.training_discard()}</Button
					>
				{/if}
			</BottomActionBar>
		{:else if !item || !set}
			<EmptyState title={m.training_running_empty()} message={m.training_add_first()} />
			<div class="flex-1"></div>
			<BottomActionBar>
				<Button size="lg" class="flex-1" onclick={() => openPicker()}
					>{m.training_add_exercise()}</Button
				>
			</BottomActionBar>
		{:else}
			<div class="flex flex-col gap-2">
				<p class="type-body-dense text-ink" data-testid="set-position">
					{set.kind === 'warmup'
						? m.training_warmup_of({ index: ofKind.indexOf(set) + 1, count: ofKind.length })
						: m.training_set_of({ index: ofKind.indexOf(set) + 1, count: ofKind.length })}
					{#if item.group}<span class="text-ink-secondary"> · {m.training_superset()}</span>{/if}
				</p>
				<SetTicks sets={item.sets} currentId={set.id} />
				{#if item.note}<p class="type-label text-ink-secondary">{item.note}</p>{/if}
			</div>

			<div class="flex flex-col">
				{#if phase === 'holding'}
					<div class="flex flex-col items-center gap-1 border-b border-hairline py-8">
						<span class="type-label text-ink-secondary">
							{workout.hold?.side === 'left'
								? m.training_left()
								: workout.hold?.side === 'right'
									? m.training_right()
									: m.training_time()}
						</span>
						<span class="type-display text-ink" role="timer">{holdText}</span>
					</div>
				{:else}
					{#if showWeight}
						<ValueStepper
							label={extraWeight ? m.training_extra_weight() : m.training_weight()}
							unit="kg"
							hint={weightMissing
								? m.training_enter_weight()
								: extraWeight
									? m.training_extra_weight_hint()
									: undefined}
							value={set.actual?.kg ?? null}
							step={weightStepOf(item, info)}
							signed={extraWeight}
							invalid={weightMissing}
							bind:input={weightInput}
							onStep={(delta) => adjust('kg', delta)}
							onType={(value) => type('kg', value)}
						/>
					{/if}
					{#if item.mode === 'reps'}
						<ValueStepper
							label={item.perSide ? m.training_reps_per_side() : m.training_reps_label()}
							value={set.actual?.reps ?? null}
							step={1}
							onStep={(delta) => adjust('reps', delta)}
							onType={(value) => type('reps', value === null ? null : Math.round(value))}
						/>
					{:else if item.mode === 'seconds'}
						<ValueStepper
							label={m.training_time()}
							unit={m.training_seconds_unit()}
							value={set.actual?.seconds ?? null}
							step={5}
							onStep={(delta) => adjust('seconds', delta)}
							onType={(value) => type('seconds', value === null ? null : Math.round(value))}
						/>
					{:else}
						<ValueStepper
							label={m.training_time()}
							unit={m.training_minutes_unit()}
							value={set.actual?.seconds == null
								? null
								: Math.round((set.actual.seconds / 60) * 10) / 10}
							step={1}
							onStep={(delta) => adjust('seconds', delta * 60)}
							onType={(value) => type('seconds', value === null ? null : Math.round(value * 60))}
						/>
					{/if}
				{/if}
				{#if lastText}
					<LedgerRow
						label={m.training_last_time()}
						value={lastText}
						valueFont="text"
						valueTone="secondary"
						onclick={openDetails}
					/>
				{/if}
				{#if takesWeight && extraWeight && !showWeight && phase !== 'holding'}
					<LedgerRow
						label={m.training_add_extra_weight()}
						labelTone="accent"
						onclick={() => (extraWeightFor = item.id)}
					/>
				{/if}
			</div>

			{#if effortFor}
				<EffortPicker
					value={effortFor.set.effort}
					scale={training.effortScale}
					context="{nameOf(effortFor.item)}, {setLabel(effortFor.item, effortFor.set)}"
					onPick={(value) => {
						send({ type: 'effort', setId: effortFor.set.id, value });
						effortOpen = false;
					}}
				/>
			{:else if latest}
				<LedgerRow
					label={training.effortScale === 'rpe' ? m.training_rpe() : m.training_reps_left()}
					suffix={`${nameOf(latest.item)}, ${setLabel(latest.item, latest.set)}`}
					value={latest.set.effort === null
						? '–'
						: effortLabel(latest.set.effort, training.effortScale)}
					onclick={() => (effortOpen = true)}
				/>
			{/if}

			<LedgerSection title={m.training_sets()}>
				{#each item.sets as s (s.id)}
					<SetRow
						set={s}
						label={setLabel(item, s)}
						mode={item.mode}
						perSide={item.perSide}
						{extraWeight}
						scale={training.effortScale}
						current={s.id === set.id}
						open={openRow === s.id}
						onToggle={() => (openRow = openRow === s.id ? null : s.id)}
						onEdit={(patch) => send({ type: 'edit', setId: s.id, patch })}
						onEffort={(value) => send({ type: 'effort', setId: s.id, value })}
					>
						{#snippet actions()}
							{#if s.status === 'open'}
								<Button
									variant="outline"
									size="sm"
									onclick={() => send({ type: 'skipSet', setId: s.id })}
									>{m.training_skip_set()}</Button
								>
								<Button
									variant="destructive"
									size="sm"
									onclick={() => send({ type: 'removeSet', setId: s.id })}
									>{m.training_remove_set()}</Button
								>
							{:else}
								<Button
									variant="outline"
									size="sm"
									onclick={() => send({ type: 'undo', setId: s.id })}
									>{m.training_not_done()}</Button
								>
							{/if}
						{/snippet}
					</SetRow>
				{/each}
				<div class="flex flex-wrap gap-x-5">
					<Button
						variant="link"
						class="h-11!"
						onclick={() =>
							send({ type: 'addSet', itemId: item.id, setId: crypto.randomUUID(), kind: 'work' })}
						>{m.training_add_set()}</Button
					>
					{#if item.mode === 'reps'}
						<Button
							variant="link"
							class="h-11!"
							onclick={() =>
								send({
									type: 'addSet',
									itemId: item.id,
									setId: crypto.randomUUID(),
									kind: 'warmup'
								})}>{m.training_add_warmup()}</Button
						>
					{/if}
				</div>
			</LedgerSection>

			<LedgerRow
				label={following
					? `${m.training_next()}: ${nameOf(following)}`
					: m.training_all_exercises()}
				value={following ? setCount(following.sets.length) : undefined}
				valueFont="text"
				density="comfortable"
				labelSize="dense"
				chevron
				onclick={() => (listOpen = true)}
			/>

			<div class="flex-1"></div>
			<BottomActionBar class="flex-col items-stretch gap-3 md:justify-start">
				{#if phase === 'resting' && workout.rest}
					<RestStrip
						rest={workout.rest}
						{now}
						onExtend={(seconds) => send({ type: 'extendRest', seconds })}
						onSkip={() => send({ type: 'skipRest' })}
					/>
				{/if}
				{#if phase === 'resting' && !isDismissed(KEEP_OPEN_HINT)}
					<div class="flex items-center gap-2">
						<p class="type-label flex-1 text-ink-secondary">{m.training_keep_open()}</p>
						<Button variant="ghost" size="sm" onclick={() => dismiss(KEEP_OPEN_HINT)}
							>{m.training_understood()}</Button
						>
					</div>
				{/if}
				{#if phase === 'holding'}
					<Button size="lg" class="w-full md:max-w-none!" onclick={() => send({ type: 'stopHold' })}
						>{m.training_stop()}</Button
					>
				{:else if timed}
					<div class="flex gap-2.5">
						{#if set.actual?.seconds}
							<Button size="lg" variant="outline" class="min-w-0 flex-1 px-3" onclick={done}
								><span class="truncate">{m.training_log_without_timer()}</span></Button
							>
						{/if}
						<Button size="lg" class="min-w-0 flex-1 px-3" onclick={startHold}
							>{item.perSide && item.mode === 'seconds'
								? workout.leftDone?.setId === set.id
									? m.training_start_right()
									: m.training_start_left()
								: m.training_start_timer()}</Button
						>
					</div>
				{:else}
					<Button size="lg" class="w-full md:max-w-none!" onclick={done}>{m.training_done()}</Button
					>
				{/if}
			</BottomActionBar>
		{/if}
	</div>

	<WorkoutExercises
		bind:open={listOpen}
		{workout}
		{library}
		currentItemId={item?.id ?? null}
		onEvent={send}
		onAdd={() => openPicker()}
		onSwap={openPicker}
	/>

	{#if details}
		<ResponsiveModal bind:open={detailsOpen} title={nameOf(details)} width="narrow">
			<div class="flex flex-col gap-6">
				<div class="flex flex-col gap-4">
					{#if details.mode !== 'cardio'}
						<div class="flex flex-col">
							<ChoiceRow
								label={m.training_rest_between()}
								value={String(details.restSec)}
								mono
								valueLabel={details.restSec === 0
									? m.training_no_rest()
									: clockText(details.restSec)}
								options={REST_CHOICES.map((seconds) => ({
									value: String(seconds),
									label: seconds === 0 ? m.training_no_rest() : clockText(seconds)
								}))}
								onChange={(value) =>
									send({ type: 'configureItem', itemId: details.id, restSec: Number(value) })}
							/>
							{#if detailsInfo && !detailsInfo.own}
								<ChoiceRow
									label={m.training_weight_step()}
									value={String(weightStepOf(details, detailsInfo))}
									mono
									valueLabel={weightText(weightStepOf(details, detailsInfo), false)}
									options={STEP_CHOICES.map((kg) => ({
										value: String(kg),
										label: weightText(kg, false)
									}))}
									onChange={(value) =>
										send({
											type: 'configureItem',
											itemId: details.id,
											weightStepKg:
												Number(value) === detailsInfo.weightStepKg ? null : Number(value)
										})}
								/>
							{/if}
						</div>
					{/if}
					<FormField id="training-item-note" label={m.training_note()}>
						<Input
							id="training-item-note"
							maxlength={1000}
							placeholder={m.training_note_placeholder()}
							value={details.note ?? ''}
							onchange={(e) =>
								send({
									type: 'configureItem',
									itemId: details.id,
									note: e.currentTarget.value.trim() || null
								})}
						/>
					</FormField>
				</div>
				<ExerciseDetails exerciseId={details.exerciseId} {library} />
			</div>
		</ResponsiveModal>
	{/if}

	<ResponsiveModal
		bind:open={pickerOpen}
		title={swapping ? m.training_swap() : m.training_add_exercise()}
		openFull
	>
		<ExercisePicker
			{library}
			onPick={(entry) => add(entry.info)}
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
		onSaved={(exercise) => library.catalog && add(ownInfo(exercise, library.catalog.rules))}
	/>

	<AlertDialog.Root bind:open={discardOpen}>
		<AlertDialog.Content>
			<AlertDialog.Header>
				<AlertDialog.Title>{m.training_discard_title()}</AlertDialog.Title>
				<AlertDialog.Description>{m.training_discard_description()}</AlertDialog.Description>
			</AlertDialog.Header>
			<AlertDialog.Footer>
				<AlertDialog.Cancel>{m.training_keep()}</AlertDialog.Cancel>
				<AlertDialog.Action class={buttonVariants({ variant: 'destructive' })} onclick={discard}
					>{m.training_discard()}</AlertDialog.Action
				>
			</AlertDialog.Footer>
		</AlertDialog.Content>
	</AlertDialog.Root>
{/if}
