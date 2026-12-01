<script lang="ts">
	import { ResponsiveModal } from '$lib/components/ui/responsive-modal/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import { shortDayLabel } from '$lib/utils/ledger-dates';
	import { deviceTimeZone } from '$lib/analytics/local-time';
	import { Input } from '$lib/components/ui/input/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import { NativeSelect, NativeSelectOption } from '$lib/components/ui/native-select/index.js';
	import DeleteButton from '$lib/components/ui/delete-button.svelte';
	import {
		RUNNING_TARGET_OPTIONS,
		formatDuration,
		localDateOf,
		fromDateTimeInput,
		toDateTimeInput,
		type CompletedFast
	} from '$lib/utils/fasting';
	import * as m from '$lib/paraglide/messages';

	type Props = {
		open: boolean;
		fast: CompletedFast | null;
		onSave: (
			id: string,
			patch: { startedAt: string; endedAt: string; targetHours: number }
		) => Promise<void> | void;
		onDelete: (id: string) => Promise<void> | void;
	};

	let { open = $bindable(false), fast, onSave, onDelete }: Props = $props();

	let startValue = $state('');
	let endValue = $state('');
	let targetHours = $state(16);

	let loadedId: string | null = null;
	$effect(() => {
		if (!fast || fast.id === loadedId) return;
		loadedId = fast.id;
		startValue = toDateTimeInput(Date.parse(fast.startedAt));
		endValue = toDateTimeInput(Date.parse(fast.endedAt));
		targetHours = fast.targetHours;
	});

	const startMs = $derived(fromDateTimeInput(startValue));
	const endMs = $derived(fromDateTimeInput(endValue));
	const valid = $derived(startMs !== null && endMs !== null && endMs > startMs);

	const targetOptions = $derived(
		[...new Set([...RUNNING_TARGET_OPTIONS, targetHours])].sort((a, b) => a - b)
	);

	const save = async () => {
		if (!fast || !valid || startMs === null || endMs === null) return;
		await onSave(fast.id, {
			startedAt: new Date(startMs).toISOString(),
			endedAt: new Date(endMs).toISOString(),
			targetHours
		});
		open = false;
	};

	const remove = async () => {
		if (!fast) return;
		await onDelete(fast.id);
		open = false;
	};
</script>

{#snippet actions()}
	<DeleteButton
		onDelete={remove}
		title={m.fasting_delete_title()}
		description={m.fasting_delete_description()}
	/>
{/snippet}

{#snippet footer()}
	<Button size="lg" class="w-full" disabled={!valid} onclick={save}>{m.fasting_save()}</Button>
{/snippet}

<ResponsiveModal
	bind:open
	title={m.fasting_edit_title()}
	eyebrow={fast
		? shortDayLabel(localDateOf(Date.parse(fast.startedAt), deviceTimeZone()))
		: undefined}
	width="narrow"
	{actions}
	{footer}
>
	<div class="flex flex-col">
		<LedgerRow labelSize="body" class="min-h-14">
			{#snippet labelContent()}
				<Label
					for="fasting-edit-start"
					class="type-body text-base leading-[1.4] font-normal text-ink"
				>
					{m.fasting_field_start()}
				</Label>
			{/snippet}
			{#snippet valueContent()}
				<Input
					id="fasting-edit-start"
					type="datetime-local"
					class="h-10 w-auto font-mono"
					bind:value={startValue}
				/>
			{/snippet}
		</LedgerRow>
		<LedgerRow labelSize="body" class="min-h-14">
			{#snippet labelContent()}
				<Label
					for="fasting-edit-end"
					class="type-body text-base leading-[1.4] font-normal text-ink"
				>
					{m.fasting_field_end()}
				</Label>
			{/snippet}
			{#snippet valueContent()}
				<Input
					id="fasting-edit-end"
					type="datetime-local"
					class="h-10 w-auto font-mono"
					bind:value={endValue}
				/>
			{/snippet}
		</LedgerRow>
		<LedgerRow labelSize="body" class="min-h-14">
			{#snippet labelContent()}
				<Label
					for="fasting-edit-target"
					class="type-body text-base leading-[1.4] font-normal text-ink"
				>
					{m.fasting_field_target()}
				</Label>
			{/snippet}
			{#snippet valueContent()}
				<NativeSelect
					id="fasting-edit-target"
					class="h-10 font-mono"
					value={String(targetHours)}
					onchange={(e) => (targetHours = Number(e.currentTarget.value))}
				>
					{#each targetOptions as hours (hours)}
						<NativeSelectOption value={String(hours)}>
							{m.fasting_hours_short({ hours })}
						</NativeSelectOption>
					{/each}
				</NativeSelect>
			{/snippet}
		</LedgerRow>
		{#if valid && startMs !== null && endMs !== null}
			<LedgerRow
				label={m.ledger_day_duration()}
				value={formatDuration(endMs - startMs)}
				labelSize="body"
				class="min-h-14"
				valueTone="ink"
			/>
		{:else}
			<p class="type-label py-3 text-destructive" role="alert">{m.fasting_invalid_range()}</p>
		{/if}
	</div>
</ResponsiveModal>
