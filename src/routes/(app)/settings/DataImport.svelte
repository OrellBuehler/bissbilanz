<script lang="ts">
	import { Button } from '$lib/components/ui/button/index.js';
	import SettingRow from '$lib/components/ledger/SettingRow.svelte';
	import NumText from '$lib/components/ledger/NumText.svelte';
	import Upload from '@lucide/svelte/icons/upload';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import { toast } from 'svelte-sonner';
	import { sleepService } from '$lib/services/sleep-service.svelte';
	import { weightService } from '$lib/services/weight-service.svelte';
	import { db } from '$lib/db';
	import { TRAINING_HISTORY_KEY } from '$lib/stores/offline-queue';
	import * as m from '$lib/paraglide/messages';
	import type { components } from '$lib/api/generated/schema';

	type ImportSummary = components['schemas']['ImportSummaryResponse'];

	let fileInput = $state<HTMLInputElement | null>(null);
	let selected = $state<File | null>(null);
	let preview = $state<ImportSummary | null>(null);
	let busy = $state(false);

	const sectionLabels: Record<string, () => string> = {
		foods: m.import_section_foods,
		recipes: m.import_section_recipes,
		supplements: m.import_section_supplements,
		entries: m.import_section_entries,
		weight: m.import_section_weight,
		sleep: m.import_section_sleep,
		dayProperties: m.import_section_day_properties,
		reminders: m.import_section_reminders,
		trainingSessions: m.import_section_training_sessions,
		trainingPlans: m.import_section_training_plans,
		trainingGoals: m.import_section_training_goals,
		trainingExercises: m.import_section_training_exercises,
		trainingMeasurements: m.import_section_training_measurements
	};

	const sectionLabel = (name: string) => sectionLabels[name]?.() ?? name;

	const send = async (file: File, mode: 'preview' | 'commit'): Promise<ImportSummary> => {
		const body = new FormData();
		body.append('file', file);
		body.append('mode', mode);
		const response = await fetch('/api/account/import', { method: 'POST', body });
		const data = await response.json();
		if (!response.ok) throw new Error(data?.error ?? 'Request failed');
		return data as ImportSummary;
	};

	const reset = () => {
		selected = null;
		preview = null;
		if (fileInput) fileInput.value = '';
	};

	const onFileChange = async (event: Event) => {
		const file = (event.currentTarget as HTMLInputElement).files?.[0] ?? null;
		preview = null;
		selected = file;
		if (!file) return;
		busy = true;
		try {
			preview = await send(file, 'preview');
		} catch (error) {
			toast.error(error instanceof Error ? error.message : m.settings_import_failed());
			reset();
		} finally {
			busy = false;
		}
	};

	const commit = async () => {
		if (!selected) return;
		busy = true;
		try {
			const result = await send(selected, 'commit');
			toast.success(m.settings_import_success({ count: String(result.imported) }));
			// Imported workouts can be of any age, so the next refresh reads all of them.
			await db.syncMeta.delete(TRAINING_HISTORY_KEY);
			await Promise.all([weightService.refresh(), sleepService.refresh()]);
			reset();
		} catch (error) {
			toast.error(error instanceof Error ? error.message : m.settings_import_failed());
		} finally {
			busy = false;
		}
	};
</script>

<SettingRow
	label={m.settings_import_data()}
	description={preview || busy
		? m.settings_import_data_desc()
		: `${m.settings_import_data_desc()} ${m.settings_import_formats_hint()}`}
	icon={Upload}
	busy={busy && !preview}
	onclick={() => fileInput?.click()}
	divider={!preview && !(busy && !preview)}
/>
<input
	bind:this={fileInput}
	type="file"
	class="sr-only"
	tabindex="-1"
	accept=".zip,.json,.csv,text/csv,application/json,application/zip"
	disabled={busy}
	onchange={onFileChange}
	aria-label={m.settings_import_choose_file()}
/>

{#if busy && !preview}
	<p
		class="type-label flex items-center gap-2 border-b border-hairline pb-3 text-ink-secondary"
		role="status"
	>
		{m.settings_import_analyzing()}
	</p>
{/if}

{#if preview}
	<div class="flex flex-col border-b border-hairline pb-3" aria-live="polite">
		<p class="type-label pb-1 font-medium text-ink">
			<NumText text={m.settings_import_preview_title({ rows: String(preview.totalRows) })} />
			{#if selected}<span class="text-ink-secondary"> · {selected.name}</span>{/if}
		</p>

		{#if preview.sections.length > 0}
			<ul class="flex flex-col">
				{#each preview.sections as section (section.name)}
					<li
						class="flex min-h-9 items-center justify-between gap-3 border-b border-hairline last:border-b-0"
					>
						<span class="type-body-dense text-ink">{sectionLabel(section.name)}</span>
						<span class="type-row-value text-right text-ink-secondary">
							{m.settings_import_section_counts({
								add: String(section.toImport),
								skip: String(section.skipped)
							})}
						</span>
					</li>
				{/each}
			</ul>
		{:else}
			<p class="type-label py-2 text-ink-secondary">{m.settings_import_nothing_to_import()}</p>
		{/if}

		{#if preview.samples.length > 0}
			<p class="type-eyebrow pt-3 pb-1 text-ink-secondary">{m.settings_import_samples()}</p>
			<ul class="type-meta flex flex-col gap-0.5 text-ink-secondary">
				{#each preview.samples as sample (sample)}
					<li class="truncate">{sample}</li>
				{/each}
			</ul>
		{/if}

		{#if preview.issues.length > 0}
			<p class="type-label flex items-center gap-1.5 pt-3 pb-1 font-medium text-warning">
				<TriangleAlert class="size-3.5 shrink-0" />
				<NumText text={m.settings_import_issues({ count: String(preview.issues.length) })} />
			</p>
			<ul class="type-label flex flex-col gap-0.5 text-ink-secondary">
				{#each preview.issues.slice(0, 10) as issue, index (index)}
					<li class="truncate">
						{#if issue.row > 0}<NumText
								text={`${m.settings_import_row({ row: String(issue.row) })}: `}
							/>{/if}{issue.message}
					</li>
				{/each}
			</ul>
		{/if}

		<div class="flex flex-wrap gap-2 pt-4">
			<Button
				size="sm"
				disabled={busy || preview.sections.every((section) => section.toImport === 0)}
				onclick={commit}
			>
				{#if busy}
					<LoaderCircle class="animate-spin" />
				{:else}
					<Upload />
				{/if}
				{m.settings_import_confirm()}
			</Button>
			<Button size="sm" variant="outline" disabled={busy} onclick={reset}>{m.cancel()}</Button>
		</div>
	</div>
{/if}
