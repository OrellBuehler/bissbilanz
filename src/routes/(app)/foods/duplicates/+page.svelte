<script lang="ts">
	import type { DexieFood } from '$lib/db/types';
	import { browser } from '$app/env';
	import ScreenHeader from '$lib/components/ledger/ScreenHeader.svelte';
	import LedgerSection from '$lib/components/ledger/LedgerSection.svelte';
	import SectionAction from '$lib/components/ledger/SectionAction.svelte';
	import EmptyState from '$lib/components/ledger/EmptyState.svelte';
	import FoodPickRow from '$lib/components/foods/FoodPickRow.svelte';
	import { duplicateReasonLabel } from '$lib/components/foods/duplicates';
	import { api } from '$lib/api/client';
	import * as m from '$lib/paraglide/messages';
	import type { components } from '$lib/api/generated/schema';
	import MergeFoodDialog from '$lib/components/foods/MergeFoodDialog.svelte';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import { foodService } from '$lib/services/food-service.svelte';
	import { macroLine } from '$lib/components/ledger/MacroLine.svelte';

	type DuplicateGroup = components['schemas']['FoodDuplicateGroup'];
	type Food = components['schemas']['Food'];

	let groups = $state<DuplicateGroup[]>([]);
	let loading = $state(true);

	let mergeOpen = $state(false);
	let mergeCandidates = $state<Food[]>([]);

	// Only the foods that sit in a duplicate group are read from the mirror.
	const groupFoodsQuery = useLiveQuery(
		() => foodService.foodsByIds(groups.flatMap((group) => group.foods.map((f) => f.id))),
		[] as DexieFood[]
	);
	const foodById = $derived(
		new Map((groupFoodsQuery.value as unknown as Food[]).map((f) => [f.id, f]))
	);

	async function refresh() {
		loading = true;
		try {
			const { data } = await api.GET('/api/foods/duplicates');
			groups = data?.groups ?? [];
		} finally {
			loading = false;
		}
	}

	$effect(() => {
		if (browser) {
			refresh();
			void foodService.refresh();
		}
	});

	function resolve(group: DuplicateGroup) {
		mergeCandidates = group.foods
			.map((f) => foodById.get(f.id))
			.filter((f): f is Food => f !== undefined);
		mergeOpen = true;
	}
</script>

<!-- Duplicate foods: one Ledger group per suspected duplicate, "Resolve" opens the merge. -->
<div class="flex flex-col gap-[22px]">
	<ScreenHeader
		title={m.foods_duplicates_title()}
		backHref="/foods"
		backLabel={m.foods_duplicates_back()}
	/>
	<p class="type-label max-w-prose text-ink-secondary">{m.foods_duplicates_description()}</p>

	{#if loading}
		<p class="type-label py-6 text-ink-secondary" role="status">{m.favorites_loading()}</p>
	{:else if groups.length === 0}
		<EmptyState title={m.foods_duplicates_empty()} />
	{:else}
		<div class="grid gap-x-14 gap-y-[22px] md:grid-cols-2">
			{#each groups as group, index (group.reason + ':' + group.key)}
				<LedgerSection id="duplicate-group-{index}" title={duplicateReasonLabel(group.reason)}>
					{#snippet trailing()}
						<SectionAction
							label="{m.foods_duplicates_resolve()}: {group.foods.map((f) => f.name).join(', ')}"
							onclick={() => resolve(group)}
						>
							{m.foods_duplicates_resolve()}
						</SectionAction>
					{/snippet}
					{#each group.foods as food (food.id)}
						{@const full = foodById.get(food.id)}
						<FoodPickRow name={food.name} calories={full?.calories} href="/foods/{food.id}">
							{#snippet detail()}
								{#if food.brand}{food.brand}{/if}{#if food.barcode}<span class="type-meta"
										>{food.brand ? ' · ' : ''}{food.barcode}</span
									>{/if}{#if !food.brand && !food.barcode && full}<span class="type-meta"
										>{macroLine(full)}</span
									>{/if}
							{/snippet}
						</FoodPickRow>
					{/each}
				</LedgerSection>
			{/each}
		</div>
	{/if}
</div>

<MergeFoodDialog
	bind:open={mergeOpen}
	candidates={mergeCandidates}
	onClose={() => (mergeOpen = false)}
	onCompleted={() => {
		foodService.refresh();
		refresh();
	}}
/>
