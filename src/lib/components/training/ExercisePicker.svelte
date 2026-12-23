<script lang="ts">
	import Search from '@lucide/svelte/icons/search';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import { trainingService } from '$lib/services/training-service.svelte';
	import EmptyState from '$lib/components/ledger/EmptyState.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import LedgerSection from '$lib/components/ledger/LedgerSection.svelte';
	import OutlinedField from '$lib/components/ledger/OutlinedField.svelte';
	import UnderlineTabs from '$lib/components/ledger/UnderlineTabs.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import { NativeSelect, NativeSelectOption } from '$lib/components/ui/native-select/index.js';
	import {
		equipmentLabel,
		localized,
		searchLibrary,
		type Library,
		type LibraryEntry
	} from '$lib/training/library.svelte';
	import { recentExerciseIds } from '$lib/training/session';
	import * as m from '$lib/paraglide/messages';

	type Props = {
		library: Library;
		onPick?: (entry: LibraryEntry) => void;
		/** Rows are links to the exercise instead. */
		hrefFor?: (entry: LibraryEntry) => string;
		onCreate: (name: string) => void;
		/** Offers the cardio activities on a second tab. */
		withCardio?: boolean;
	};

	let { library, onPick, hrefFor, onCreate, withCardio = false }: Props = $props();

	const PAGE = 40;
	const EQUIPMENT = [
		'barbell',
		'dumbbell',
		'machine',
		'cable',
		'bodyweight',
		'kettlebell',
		'band',
		'other'
	];

	let query = $state('');
	let equipment = $state('');
	let muscle = $state('');
	let tab = $state('strength');
	let limit = $state(PAGE);

	const sessions = useLiveQuery(() => trainingService.sessions(), []);
	const muscles = $derived(
		(library.catalog?.muscles ?? [])
			.filter((entry) => !entry.parent)
			.toSorted((a, b) => localized(a.name).localeCompare(localized(b.name)))
	);
	const cardio = $derived(withCardio && tab === 'cardio');
	const pool = $derived(
		cardio
			? library.activities
			: library.exercises.filter(
					(entry) =>
						!entry.archived &&
						(!equipment || entry.info.equipment === equipment) &&
						(!muscle || entry.muscles[muscle] !== undefined)
				)
	);
	const results = $derived(searchLibrary(pool, query));
	const filtered = $derived(!!query.trim() || (!cardio && (!!equipment || !!muscle)));
	const recent = $derived(
		filtered
			? []
			: recentExerciseIds(sessions.value.slice(0, 30))
					.flatMap((id) => library.get(id) ?? [])
					.filter((entry) => pool.includes(entry))
					.slice(0, 8)
	);
	const own = $derived(filtered ? [] : results.filter((entry) => entry.info.own));
	const others = $derived(filtered ? results : results.filter((entry) => !entry.info.own));

	/** Own exercises that were taken off the list, only where they can be opened. */
	const archived = $derived(
		hrefFor && !filtered ? library.exercises.filter((entry) => entry.archived) : []
	);

	const captionOf = (entry: LibraryEntry) => {
		if (entry.info.mode === 'cardio') return undefined;
		const names = Object.entries(entry.muscles)
			.filter(([, share]) => share === 1)
			.flatMap(([id]) => {
				const found = library.catalog?.muscleById.get(id);
				return found ? [localized(found.name)] : [];
			});
		return [equipmentLabel(entry.info.equipment), names.join(', ')].filter(Boolean).join(' · ');
	};
</script>

{#snippet row(entry: LibraryEntry)}
	<LedgerRow
		label={entry.info.name}
		suffix={entry.info.own && filtered ? m.training_own() : undefined}
		caption={captionOf(entry)}
		density={entry.info.mode === 'cardio' ? 'comfortable' : 'picker'}
		href={hrefFor?.(entry)}
		onclick={onPick ? () => onPick(entry) : undefined}
	/>
{/snippet}

<div class="flex flex-col gap-4">
	{#if withCardio}
		<UnderlineTabs
			label={m.training_exercises()}
			value={tab}
			onChange={(id) => {
				tab = id;
				limit = PAGE;
			}}
			tabs={[
				{ id: 'strength', label: m.training_tab_strength() },
				{ id: 'cardio', label: m.training_tab_cardio() }
			]}
		/>
	{/if}
	<OutlinedField
		type="search"
		icon={Search}
		label={m.training_search()}
		placeholder={m.training_search()}
		bind:value={query}
		oninput={() => (limit = PAGE)}
	/>
	{#if !cardio}
		<div class="grid grid-cols-2 gap-2.5 [&>div]:w-full">
			<NativeSelect
				aria-label={m.training_filter_equipment()}
				class="h-11 w-full"
				bind:value={equipment}
				onchange={() => (limit = PAGE)}
			>
				<NativeSelectOption value=""
					>{m.training_filter_equipment()}: {m.training_filter_all()}</NativeSelectOption
				>
				{#each EQUIPMENT as id (id)}
					<NativeSelectOption value={id}>{equipmentLabel(id)}</NativeSelectOption>
				{/each}
			</NativeSelect>
			<NativeSelect
				aria-label={m.training_filter_muscle()}
				class="h-11 w-full"
				bind:value={muscle}
				onchange={() => (limit = PAGE)}
			>
				<NativeSelectOption value=""
					>{m.training_filter_muscle()}: {m.training_filter_all()}</NativeSelectOption
				>
				{#each muscles as entry (entry.id)}
					<NativeSelectOption value={entry.id}>{localized(entry.name)}</NativeSelectOption>
				{/each}
			</NativeSelect>
		</div>
	{/if}

	{#if library.failed}
		<EmptyState title={m.training_catalog_failed()}>
			{#snippet actions()}
				<Button variant="outline" onclick={() => library.load()}>{m.training_retry()}</Button>
			{/snippet}
		</EmptyState>
	{:else}
		{#if recent.length > 0}
			<LedgerSection title={m.training_recent()}>
				{#each recent as entry (entry.info.id)}{@render row(entry)}{/each}
			</LedgerSection>
		{/if}
		{#if own.length > 0}
			<LedgerSection title={m.training_own_exercises()}>
				{#each own as entry (entry.info.id)}{@render row(entry)}{/each}
			</LedgerSection>
		{/if}
		<LedgerSection
			title={cardio ? m.training_activity() : m.training_catalog()}
			total={others.length}
		>
			{#each others.slice(0, limit) as entry (entry.info.id)}
				{@render row(entry)}
			{:else}
				{#if library.catalog}
					<p class="type-label py-4 text-ink-secondary">{m.training_search_empty()}</p>
				{/if}
			{/each}
			{#if others.length > limit}
				<Button variant="outline" class="mt-4 w-full" onclick={() => (limit += PAGE)}
					>{m.training_show_more()}</Button
				>
			{/if}
		</LedgerSection>
		{#if archived.length > 0}
			<LedgerSection title={m.training_removed()}>
				{#each archived as entry (entry.info.id)}{@render row(entry)}{/each}
			</LedgerSection>
		{/if}
		{#if !cardio}
			<LedgerRow
				label={query.trim()
					? `${m.training_new_exercise()}: ${query.trim()}`
					: m.training_new_exercise()}
				labelTone="accent"
				density="comfortable"
				divider={false}
				onclick={() => onCreate(query.trim())}
			/>
		{/if}
	{/if}
</div>
