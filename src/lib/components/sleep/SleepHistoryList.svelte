<script lang="ts">
	import { Button } from '$lib/components/ui/button/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import ListPagination from '$lib/components/shared/ListPagination.svelte';
	import DeleteButton from '$lib/components/ui/delete-button.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import { sleepService } from '$lib/services/sleep-service.svelte';
	import { formatNumber, parseDecimalInput } from '$lib/utils/number';
	import { formatTime24h } from '$lib/utils/dates';
	import { shortDayLabel } from '$lib/utils/ledger-dates';
	import { toast } from 'svelte-sonner';
	import * as m from '$lib/paraglide/messages';
	import type { DexieSleepEntry } from '$lib/db/types';

	let {
		entries,
		onChanged,
		limit
	}: { entries: DexieSleepEntry[]; onChanged?: () => void; limit?: number } = $props();

	const PER_PAGE = 10;
	let page = $state(1);
	const displayed = $derived(
		limit != null ? entries.slice(0, limit) : entries.slice((page - 1) * PER_PAGE, page * PER_PAGE)
	);

	let editingId: string | null = $state(null);
	let editHours = $state(0);
	let editMinutes = $state(0);
	let editQuality = $state(7);
	let editNotes = $state('');

	const startEdit = (entry: DexieSleepEntry) => {
		if (editingId === entry.id) {
			editingId = null;
			return;
		}
		editingId = entry.id;
		editHours = Math.floor(entry.durationMinutes / 60);
		editMinutes = entry.durationMinutes % 60;
		editQuality = entry.quality;
		editNotes = entry.notes ?? '';
	};

	const saveEdit = async () => {
		if (!editingId) return;
		const durationMinutes =
			(parseDecimalInput(String(editHours)) || 0) * 60 +
			(parseDecimalInput(String(editMinutes)) || 0);
		if (durationMinutes <= 0 || durationMinutes > 24 * 60) {
			toast.error(m.sleep_invalid_duration());
			return;
		}
		await sleepService.update(editingId, {
			durationMinutes,
			quality: editQuality,
			notes: editNotes || null
		});
		editingId = null;
		onChanged?.();
	};

	const deleteEntry = async (id: string) => {
		await sleepService.delete(id);
		editingId = null;
		onChanged?.();
	};

	const formatDuration = (entry: DexieSleepEntry) => {
		const h = Math.floor(entry.durationMinutes / 60);
		const min = entry.durationMinutes % 60;
		return m.sleep_hours({ hours: String(h), minutes: String(min) });
	};

	// Synced sources can carry a decimal score (e.g. 9.7); manual entries are
	// whole numbers — show one decimal only when it isn't a round value.
	const formatQuality = (q: number) => formatNumber(q, Number.isInteger(q) ? 0 : 1);

	const caption = (entry: DexieSleepEntry) => {
		const parts: string[] = [];
		if (entry.bedtime || entry.wakeTime) {
			parts.push(
				`${formatTime24h(entry.bedtime) || '—'} → ${formatTime24h(entry.wakeTime) || '—'}`
			);
		}
		if (entry.notes) parts.push(entry.notes);
		return parts.join(' · ') || undefined;
	};
</script>

{#if entries.length === 0}
	<p class="type-body-dense py-6 text-ink-secondary">{m.sleep_no_entries()}</p>
{:else}
	<ul class="flex flex-col">
		{#each displayed as entry (entry.id)}
			<li>
				{#if editingId === entry.id}
					<!-- The tapped night opens in place as the raised block. -->
					<div class="-mx-4 my-1 flex flex-col gap-3 rounded-xl bg-raised px-4 py-3.5">
						<span class="type-body font-semibold text-ink">{shortDayLabel(entry.entryDate)}</span>
						<div class="flex flex-wrap items-center gap-x-4 gap-y-2">
							<div class="flex items-center gap-1.5">
								<Input
									type="number"
									min="0"
									max="23"
									class="num w-16 bg-ground text-right"
									aria-label={m.sleep_duration_hours()}
									bind:value={editHours}
								/>
								<span class="type-label text-ink-secondary">h</span>
								<Input
									type="number"
									min="0"
									max="59"
									class="num w-16 bg-ground text-right"
									aria-label={m.sleep_duration_minutes()}
									bind:value={editMinutes}
								/>
								<span class="type-label text-ink-secondary">min</span>
							</div>
							<div class="flex items-center gap-1.5">
								<Input
									type="number"
									min="1"
									max="10"
									class="num w-16 bg-ground text-right"
									aria-label={m.sleep_quality()}
									bind:value={editQuality}
								/>
								<span class="type-label text-ink-secondary">/10</span>
							</div>
						</div>
						<Input
							type="text"
							class="bg-ground"
							placeholder={m.sleep_notes_label()}
							aria-label={m.sleep_notes_label()}
							bind:value={editNotes}
						/>
						<div class="flex items-center gap-2">
							<Button size="sm" onclick={saveEdit}>{m.sleep_save()}</Button>
							<Button size="sm" variant="ghost" onclick={() => (editingId = null)}
								>{m.cancel()}</Button
							>
							<DeleteButton
								class="ml-auto"
								onDelete={() => deleteEntry(entry.id)}
								title={m.sleep_delete()}
								description={m.sleep_confirm_delete()}
							/>
						</div>
					</div>
				{:else}
					<LedgerRow
						label={shortDayLabel(entry.entryDate)}
						caption={caption(entry)}
						value="{formatDuration(entry)} · {formatQuality(entry.quality)}/10"
						valueTone="ink"
						ariaLabel="{shortDayLabel(entry.entryDate)}, {formatDuration(
							entry
						)}, {m.sleep_quality()} {formatQuality(entry.quality)}/10, {m.sleep_edit()}"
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
