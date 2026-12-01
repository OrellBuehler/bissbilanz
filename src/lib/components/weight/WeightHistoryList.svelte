<script lang="ts">
	import { Button } from '$lib/components/ui/button/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import NumberInput from '$lib/components/shared/NumberInput.svelte';
	import ListPagination from '$lib/components/shared/ListPagination.svelte';
	import DeleteButton from '$lib/components/ui/delete-button.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import { weightService } from '$lib/services/weight-service.svelte';
	import { round2, formatKg } from '$lib/utils/number';
	import { formatTime24h } from '$lib/utils/dates';
	import { shortDayLabel } from '$lib/utils/ledger-dates';
	import * as m from '$lib/paraglide/messages';
	import type { DexieWeightEntry } from '$lib/db/types';

	let {
		entries,
		onChanged,
		limit
	}: { entries: DexieWeightEntry[]; onChanged?: () => void; limit?: number } = $props();

	const PER_PAGE = 10;
	let page = $state(1);
	const displayed = $derived(
		limit != null ? entries.slice(0, limit) : entries.slice((page - 1) * PER_PAGE, page * PER_PAGE)
	);

	let editingId: string | null = $state(null);
	let editWeight = $state<number | null>(null);
	let editNotes = $state('');

	const startEdit = (entry: DexieWeightEntry) => {
		if (editingId === entry.id) {
			editingId = null;
			return;
		}
		editingId = entry.id;
		editWeight = round2(entry.weightKg);
		editNotes = entry.notes ?? '';
	};

	const saveEdit = async () => {
		if (!editingId) return;
		const kg = editWeight;
		if (kg == null || kg < 20 || kg > 500) return;
		await weightService.update(editingId, { weightKg: kg, notes: editNotes || undefined });
		editingId = null;
		onChanged?.();
	};

	const deleteEntry = async (id: string) => {
		await weightService.delete(id);
		editingId = null;
		onChanged?.();
	};

	const caption = (entry: DexieWeightEntry) =>
		[formatTime24h(entry.loggedAt), entry.notes].filter(Boolean).join(' · ');
</script>

{#if entries.length === 0}
	<p class="type-body-dense py-6 text-ink-secondary">{m.weight_no_entries()}</p>
{:else}
	<ul class="flex flex-col">
		{#each displayed as entry (entry.id)}
			{@const editing = editingId === entry.id}
			<li>
				{#if editing}
					<!-- The tapped entry opens in place as the raised block, as on Log food. -->
					<div class="-mx-4 my-1 flex flex-col gap-3 rounded-xl bg-raised px-4 py-3.5">
						<div class="flex items-baseline justify-between gap-3">
							<span class="type-body font-semibold text-ink">{shortDayLabel(entry.entryDate)}</span>
							<span class="type-meta text-ink-secondary">{formatTime24h(entry.loggedAt)}</span>
						</div>
						<div class="flex flex-wrap items-center gap-2">
							<label class="flex items-center gap-2">
								<span class="sr-only">{m.weight_kg_label()}</span>
								<NumberInput class="num w-24 bg-ground text-right" bind:value={editWeight} />
								<span class="type-label text-ink-secondary">kg</span>
							</label>
							<Input
								type="text"
								class="min-w-40 flex-1 bg-ground"
								placeholder={m.weight_notes_label()}
								aria-label={m.weight_notes_label()}
								bind:value={editNotes}
							/>
						</div>
						<div class="flex items-center gap-2">
							<Button size="sm" onclick={saveEdit}>{m.weight_save()}</Button>
							<Button size="sm" variant="ghost" onclick={() => (editingId = null)}
								>{m.cancel()}</Button
							>
							<DeleteButton
								class="ml-auto"
								onDelete={() => deleteEntry(entry.id)}
								title={m.weight_delete()}
								description={m.weight_confirm_delete()}
							/>
						</div>
					</div>
				{:else}
					<LedgerRow
						label={shortDayLabel(entry.entryDate)}
						caption={caption(entry) || undefined}
						value="{formatKg(entry.weightKg)} kg"
						valueTone="ink"
						ariaLabel="{shortDayLabel(entry.entryDate)}, {formatKg(
							entry.weightKg
						)} kg, {m.weight_edit()}"
						onclick={() => startEdit(entry)}
					/>
				{/if}
			</li>
		{/each}
	</ul>

	{#if limit == null}
		<ListPagination count={entries.length} perPage={PER_PAGE} bind:page />
	{/if}
{/if}
