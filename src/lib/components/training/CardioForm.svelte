<script lang="ts">
	import { untrack } from 'svelte';
	import * as Sentry from '@sentry/sveltekit';
	import { liveQuery } from 'dexie';
	import { toast } from 'svelte-sonner';
	import { ResponsiveModal } from '$lib/components/ui/responsive-modal/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import FieldRow from '$lib/components/ledger/FieldRow.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import NumText from '$lib/components/ledger/NumText.svelte';
	import SegmentedRange from '$lib/components/ledger/SegmentedRange.svelte';
	import DeleteButton from '$lib/components/ui/delete-button.svelte';
	import { NativeSelect, NativeSelectOption } from '$lib/components/ui/native-select/index.js';
	import { deviceTimeZone } from '$lib/analytics/local-time';
	import { db } from '$lib/db';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import { trainingService } from '$lib/services/training-service.svelte';
	import { intensityOfRating } from '$lib/training/cardio';
	import type { Library } from '$lib/training/library.svelte';
	import { cardioSession, durationMinutes } from '$lib/training/session';
	import { LONGEST_KM, typedNumber } from '$lib/training/typed-number';
	import type { Intensity, TrainingSession } from '$lib/training/types';
	import { currentTime24h, shiftDate, today } from '$lib/utils/dates';
	import { localDateOf } from '$lib/utils/fasting';
	import { getLocale } from '$lib/paraglide/runtime';
	import * as m from '$lib/paraglide/messages';

	type Props = {
		open: boolean;
		library: Library;
		/** The workout to change; a new one without it. */
		session?: TrainingSession | null;
		onDelete?: (session: TrainingSession) => void;
	};

	let { open = $bindable(false), library, session = null, onDelete }: Props = $props();

	const id = $props.id();
	let activity = $state('running');
	let minutes = $state<number | null>(null);
	let km = $state<number | null>(null);
	let effort = $state<Intensity | null>(null);
	let date = $state(today());
	/** Empty until typed: the workout then ended just now, or at noon of an earlier day. */
	let time = $state('');
	let minutesMissing = $state(false);
	let saving = $state(false);

	const rules = $derived(library.catalog?.rules ?? null);
	const clock = (iso: string) => {
		const at = new Date(iso);
		return `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
	};

	const fill = async (from: TrainingSession | null) => {
		minutesMissing = false;
		activity = from?.doc.activity ?? 'running';
		minutes = from ? durationMinutes(from) : null;
		km = session && from?.doc.distanceM ? from.doc.distanceM / 1000 : null;
		effort =
			session && from?.doc.workoutEffort && rules
				? intensityOfRating(from.doc.workoutEffort, rules)
				: null;
		date = session?.date ?? today();
		time = session ? clock(session.startedAt) : '';
	};

	const start = () => {
		if (session) {
			void fill(session);
			return;
		}
		// A new entry starts with the activity and minutes of the last one.
		void db.trainingSessions
			.orderBy('startedAt')
			.reverse()
			.filter((row) => !!row.endedAt && row.doc.activity !== 'strength')
			.first()
			.then((last) => fill(last ?? null));
	};

	const ready = $derived(open && !!library.catalog);
	// Only when it opens: a refresh of the row must not take back what is being typed.
	$effect(() => {
		if (ready) untrack(start);
	});

	const weightOfDay = useLiveQuery(() => {
		const day = date;
		return liveQuery(() => (day ? trainingService.bodyWeightOn(day) : null));
	}, null);
	const bodyWeightKg = $derived(
		(session?.date === date ? session.doc.bodyWeightKg : null) ?? weightOfDay.value
	);

	const activities = $derived(
		library.activities
			.map((entry) => entry.info)
			.toSorted((a, b) =>
				a.id === 'other' ? 1 : b.id === 'other' ? -1 : a.name.localeCompare(b.name, getLocale())
			)
	);
	const hasDistance = $derived(library.catalog?.activityById.get(activity)?.distance ?? false);

	const startedAt = $derived.by(() => {
		if (!minutes || !date) return null;
		// Untouched, it keeps its seconds.
		if (session?.date === date && time === clock(session.startedAt))
			return new Date(session.startedAt);
		if (time) return new Date(`${date}T${time}`);
		if (date === today()) return new Date(Date.now() - minutes * 60_000);
		return new Date(`${date}T12:00`);
	});
	const day = $derived(
		// Ended just now, it may have started before midnight.
		!time && startedAt && date === today()
			? localDateOf(startedAt.getTime(), deviceTimeZone())
			: date
	);
	const row = $derived.by(() => {
		const catalog = library.catalog;
		if (!catalog || !minutes || !startedAt || Number.isNaN(startedAt.getTime())) return null;
		const keepsRating =
			session?.doc.workoutEffort != null &&
			effort !== null &&
			intensityOfRating(session.doc.workoutEffort, catalog.rules) === effort;
		return cardioSession(
			{
				id: session?.id ?? '',
				activity,
				date: day,
				startedAt: startedAt.toISOString(),
				minutes,
				distanceM: hasDistance && km ? Math.round(km * 1000) : null,
				workoutEffort: keepsRating
					? session!.doc.workoutEffort
					: effort && catalog.rules.cardio.ratings[effort],
				bodyWeightKg,
				notes: session?.doc.notes ?? null
			},
			catalog,
			session
		);
	});

	const EFFORTS: Intensity[] = ['easy', 'moderate', 'hard'];
	const effortText = $derived({
		easy: { label: m.training_easy(), hint: m.training_easy_hint() },
		moderate: { label: m.training_moderate(), hint: m.training_moderate_hint() },
		hard: { label: m.training_hard(), hint: m.training_hard_hint() }
	});

	const save = async () => {
		minutesMissing = !minutes || minutes <= 0;
		if (minutesMissing || !row) return;
		saving = true;
		try {
			await trainingService.saveSession({ ...row, id: session?.id ?? crypto.randomUUID() });
			open = false;
			toast.success(m.training_saved());
		} catch (err) {
			Sentry.captureException(err);
			toast.error(m.error_generic());
		} finally {
			saving = false;
		}
	};
</script>

{#snippet actions()}
	{#if session && onDelete}
		<DeleteButton
			title={m.training_delete()}
			description={m.training_delete_description()}
			onDelete={() => {
				open = false;
				onDelete(session!);
			}}
		/>
	{/if}
{/snippet}

{#snippet footer()}
	<Button size="lg" class="w-full" disabled={saving || !library.catalog} onclick={save}
		>{session ? m.training_save() : m.training_log()}</Button
	>
{/snippet}

<ResponsiveModal
	bind:open
	title={session ? m.training_cardio_edit() : m.training_log_cardio()}
	width="narrow"
	{actions}
	{footer}
>
	<div class="flex flex-col">
		<FieldRow id="{id}-activity" label={m.training_activity()}>
			{#snippet control()}
				<NativeSelect id="{id}-activity" class="max-w-[13rem]" bind:value={activity}>
					{#each activities as option (option.id)}
						<NativeSelectOption value={option.id}>{option.name}</NativeSelectOption>
					{/each}
				</NativeSelect>
			{/snippet}
		</FieldRow>
		<FieldRow
			id="{id}-minutes"
			label={m.training_time()}
			unit={m.training_minutes_unit()}
			bind:value={() => minutes, (value) => (minutes = typedNumber(value))}
			invalid={minutesMissing}
			describedBy={minutesMissing ? `${id}-error` : undefined}
		/>
		{#if minutesMissing}
			<p id="{id}-error" class="type-label pt-2 text-destructive" role="alert">
				{m.training_minutes_missing()}
			</p>
		{/if}
		{#if hasDistance}
			<FieldRow
				id="{id}-km"
				label={m.training_distance()}
				unit="km"
				bind:value={() => km, (value) => (km = typedNumber(value, { largest: LONGEST_KM }))}
			/>
		{/if}
		<div class="flex flex-col gap-2.5 border-b border-hairline py-3.5">
			<span class="type-body-dense text-ink">{m.training_effort()}</span>
			<SegmentedRange
				label={m.training_effort()}
				fill
				mono={false}
				class="h-11"
				value={effort ?? ''}
				options={EFFORTS.map((value) => ({
					value,
					label: effortText[value].label,
					description: `${effortText[value].label}: ${effortText[value].hint}`
				}))}
				onChange={(value) => (effort = value === effort ? null : (value as Intensity))}
			/>
			<p class="type-label text-ink-secondary">
				{effort ? effortText[effort].hint : m.training_effort_hint()}
			</p>
		</div>
		<FieldRow id="{id}-date" label={m.training_date()}>
			{#snippet control()}
				<Input
					id="{id}-date"
					type="date"
					class="num h-10 w-[9.5rem]"
					max={shiftDate(today(), 1)}
					bind:value={date}
				/>
			{/snippet}
		</FieldRow>
		<FieldRow id="{id}-time" label={m.training_started_at()}>
			{#snippet control()}
				<Input
					id="{id}-time"
					type="time"
					class="num h-10 w-[9.5rem]"
					value={time || (startedAt ? clock(startedAt.toISOString()) : currentTime24h())}
					onchange={(e) => (time = e.currentTarget.value)}
				/>
			{/snippet}
		</FieldRow>
		{#if row?.netKcal != null}
			<p class="type-label pt-3 text-ink-secondary">
				<NumText text={m.training_about_kcal({ value: row.netKcal })} />
			</p>
		{:else if minutes && bodyWeightKg === null}
			<LedgerRow
				label={m.training_no_body_weight()}
				labelSize="dense"
				href="/weight"
				density="comfortable"
				divider={false}
				chevron
			/>
		{/if}
	</div>
</ResponsiveModal>
