<script lang="ts">
	import { untrack } from 'svelte';
	import * as Sentry from '@sentry/sveltekit';
	import { toast } from 'svelte-sonner';
	import DeleteButton from '$lib/components/ui/delete-button.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import { ResponsiveModal } from '$lib/components/ui/responsive-modal/index.js';
	import { Textarea } from '$lib/components/ui/textarea/index.js';
	import FormField from '$lib/components/ledger/FormField.svelte';
	import { deviceTimeZone } from '$lib/analytics/local-time';
	import { trainingService } from '$lib/services/training-service.svelte';
	import { loadCatalog } from '$lib/training/catalog';
	import { pastWorkout, suggestedEndOf, withResults } from '$lib/training/session';
	import type { TrainingSession } from '$lib/training/types';
	import { fromDateTimeInput, localDateOf, toDateTimeInput } from '$lib/utils/fasting';
	import * as m from '$lib/paraglide/messages';

	type Props = {
		open: boolean;
		/** The workout to change; a new one without it. */
		session?: TrainingSession | null;
		onDelete?: () => void;
		onCreated?: (id: string) => void;
	};

	let { open = $bindable(false), session = null, onDelete, onCreated }: Props = $props();

	const HOUR_MS = 3_600_000;

	const id = $props.id();
	let name = $state('');
	let start = $state('');
	let end = $state('');
	let notes = $state('');
	let saving = $state(false);
	/** A new workout keeps its length while its start is chosen. */
	let length = HOUR_MS;

	const fill = () => {
		name = session?.doc.name ?? '';
		notes = session?.doc.notes ?? '';
		const now = Date.now();
		start = toDateTimeInput(session ? Date.parse(session.startedAt) : now - HOUR_MS);
		end = toDateTimeInput(session ? Date.parse(session.endedAt ?? suggestedEndOf(session)) : now);
		length = HOUR_MS;
	};

	// Only when it opens: a refresh of the row must not take back what is being typed.
	$effect(() => {
		if (open) untrack(fill);
	});

	const startMs = $derived(fromDateTimeInput(start));
	const endMs = $derived(fromDateTimeInput(end));
	const valid = $derived(startMs !== null && endMs !== null && endMs >= startMs);

	const changeStart = (value: string) => {
		start = value;
		const from = fromDateTimeInput(value);
		if (!session && from !== null) end = toDateTimeInput(from + length);
	};
	const changeEnd = (value: string) => {
		end = value;
		const to = fromDateTimeInput(value);
		if (startMs !== null && to !== null && to >= startMs) length = to - startMs;
	};

	const create = async (from: number, to: number): Promise<TrainingSession> => {
		const date = localDateOf(from, deviceTimeZone());
		return pastWorkout(
			crypto.randomUUID(),
			date,
			new Date(from).toISOString(),
			new Date(to).toISOString(),
			await trainingService.bodyWeightOn(date)
		);
	};

	const save = async () => {
		if (!valid || startMs === null || endMs === null) return;
		saving = true;
		try {
			const base = session ?? (await create(startMs, endMs));
			// The fields know minutes only; an untouched one keeps its seconds.
			const same = (iso: string | null, value: string) =>
				iso !== null && toDateTimeInput(Date.parse(iso)) === value;
			const startedAt = same(base.startedAt, start)
				? base.startedAt
				: new Date(startMs).toISOString();
			const endedAt = same(base.endedAt, end)
				? base.endedAt!
				: new Date(Math.max(endMs, Date.parse(startedAt))).toISOString();
			const row: TrainingSession = {
				...base,
				date: startedAt === base.startedAt ? base.date : localDateOf(startMs, deviceTimeZone()),
				startedAt,
				endedAt,
				doc: {
					...base.doc,
					rev: base.doc.rev + 1,
					name: name.trim() || null,
					notes: notes.trim() || null
				}
			};
			await trainingService.saveSession(withResults(row, await loadCatalog()));
			open = false;
			if (!session) onCreated?.(row.id);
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
				onDelete();
			}}
		/>
	{/if}
{/snippet}

{#snippet footer()}
	<Button size="lg" class="w-full" disabled={!valid || saving} onclick={save}
		>{session ? m.training_save() : m.training_continue()}</Button
	>
{/snippet}

<ResponsiveModal
	bind:open
	title={session ? m.training_edit() : m.training_enter_past()}
	width="narrow"
	{actions}
	{footer}
>
	<div class="flex flex-col gap-4">
		<FormField id="{id}-name" label={m.training_name()}>
			<Input id="{id}-name" maxlength={100} placeholder={m.training_workout()} bind:value={name} />
		</FormField>
		<FormField id="{id}-start" label={m.training_start_time()}>
			<Input
				id="{id}-start"
				type="datetime-local"
				class="num"
				bind:value={() => start, changeStart}
			/>
		</FormField>
		<div class="flex flex-col">
			<FormField id="{id}-end" label={m.training_end_time()}>
				<Input
					id="{id}-end"
					type="datetime-local"
					class="num"
					aria-invalid={!valid || undefined}
					bind:value={() => end, changeEnd}
				/>
			</FormField>
			{#if !valid}
				<p class="type-label pt-2 text-destructive" role="alert">{m.training_invalid_range()}</p>
			{/if}
		</div>
		<FormField id="{id}-notes" label={m.training_notes()}>
			<Textarea id="{id}-notes" rows={3} maxlength={4000} bind:value={notes} />
		</FormField>
	</div>
</ResponsiveModal>
