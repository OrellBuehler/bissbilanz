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
	import { withResults } from '$lib/training/session';
	import type { TrainingSession } from '$lib/training/types';
	import { suggestedEndOf } from '$lib/training/session';
	import { fromDateTimeInput, localDateOf, toDateTimeInput } from '$lib/utils/fasting';
	import * as m from '$lib/paraglide/messages';

	type Props = {
		open: boolean;
		session: TrainingSession;
		onDelete: () => void;
	};

	let { open = $bindable(false), session, onDelete }: Props = $props();

	const id = $props.id();
	let name = $state('');
	let start = $state('');
	let end = $state('');
	let notes = $state('');
	let saving = $state(false);

	const fill = () => {
		name = session.doc.name ?? '';
		notes = session.doc.notes ?? '';
		start = toDateTimeInput(Date.parse(session.startedAt));
		end = toDateTimeInput(Date.parse(session.endedAt ?? suggestedEndOf(session)));
	};

	// Only when it opens: a refresh of the row must not take back what is being typed.
	$effect(() => {
		if (open) untrack(fill);
	});

	const startMs = $derived(fromDateTimeInput(start));
	const endMs = $derived(fromDateTimeInput(end));
	const valid = $derived(startMs !== null && endMs !== null && endMs >= startMs);

	const save = async () => {
		if (!valid || startMs === null || endMs === null) return;
		saving = true;
		try {
			// The fields know minutes only; an untouched one keeps its seconds.
			const same = (iso: string | null, value: string) =>
				iso !== null && toDateTimeInput(Date.parse(iso)) === value;
			const startedAt = same(session.startedAt, start)
				? session.startedAt
				: new Date(startMs).toISOString();
			const endedAt = same(session.endedAt, end)
				? session.endedAt!
				: new Date(Math.max(endMs, Date.parse(startedAt))).toISOString();
			const row: TrainingSession = {
				...session,
				date:
					startedAt === session.startedAt ? session.date : localDateOf(startMs, deviceTimeZone()),
				startedAt,
				endedAt,
				doc: {
					...session.doc,
					rev: session.doc.rev + 1,
					name: name.trim() || null,
					notes: notes.trim() || null
				}
			};
			await trainingService.saveSession(withResults(row, await loadCatalog()));
			open = false;
		} catch (err) {
			Sentry.captureException(err);
			toast.error(m.error_generic());
		} finally {
			saving = false;
		}
	};
</script>

{#snippet actions()}
	<DeleteButton
		title={m.training_delete()}
		description={m.training_delete_description()}
		onDelete={() => {
			open = false;
			onDelete();
		}}
	/>
{/snippet}

{#snippet footer()}
	<Button size="lg" class="w-full" disabled={!valid || saving} onclick={save}
		>{m.training_save()}</Button
	>
{/snippet}

<ResponsiveModal bind:open title={m.training_edit()} width="narrow" {actions} {footer}>
	<div class="flex flex-col gap-4">
		<FormField id="{id}-name" label={m.training_name()}>
			<Input id="{id}-name" maxlength={100} placeholder={m.training_workout()} bind:value={name} />
		</FormField>
		<FormField id="{id}-start" label={m.training_start_time()}>
			<Input id="{id}-start" type="datetime-local" class="num" bind:value={start} />
		</FormField>
		<div class="flex flex-col">
			<FormField id="{id}-end" label={m.training_end_time()}>
				<Input
					id="{id}-end"
					type="datetime-local"
					class="num"
					aria-invalid={!valid || undefined}
					bind:value={end}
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
