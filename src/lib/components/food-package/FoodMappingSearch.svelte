<script lang="ts">
	import { untrack } from 'svelte';
	import OutlinedField from '$lib/components/ledger/OutlinedField.svelte';
	import Search from '@lucide/svelte/icons/search';
	import X from '@lucide/svelte/icons/x';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import { foodService } from '$lib/services/food-service.svelte';
	import * as m from '$lib/paraglide/messages';
	import {
		mappingCandidates,
		suggestedQuery,
		type MappedFood,
		type NewFoodItem
	} from './foodPackage';
	import { formatNumber } from '$lib/utils/number';

	type Props = {
		item: Pick<NewFoodItem, 'name' | 'servingUnit'>;
		onSelect: (food: MappedFood) => void;
		onCancel: () => void;
	};

	let { item, onSelect, onCancel }: Props = $props();

	const LIMIT = 8;

	let query = $state(untrack(() => suggestedQuery(item.name)));
	// The Dexie mirror of the user's foods, the same source the food picker searches.
	const results = useLiveQuery(() => foodService.search(query), []);
	const candidates = $derived(mappingCandidates(results.value, item, LIMIT));
</script>

<!-- Search the user's own foods in place: an outlined field, then picker rows. -->
<div class="flex flex-col gap-2">
	<div class="flex items-center gap-1">
		<OutlinedField
			class="min-w-0 flex-1"
			icon={Search}
			type="text"
			enterkeyhint="search"
			bind:value={query}
			placeholder={m.food_package_search_own()}
			label={m.food_package_search_own()}
		/>
		<button
			type="button"
			class="-mr-2.5 flex size-11 shrink-0 items-center justify-center rounded-lg text-ink-secondary hover:bg-raised hover:text-ink"
			onclick={onCancel}
			aria-label={m.food_package_search_cancel()}
			title={m.food_package_search_cancel()}
		>
			<X class="size-5" />
		</button>
	</div>
	<p class="type-label text-ink-secondary">
		{m.food_package_search_own_hint({ unit: item.servingUnit.replace('_', ' ') })}
	</p>
	{#if candidates.length === 0}
		<p class="type-label py-2 text-ink-secondary">{m.food_package_search_own_empty()}</p>
	{:else}
		<ul class="flex flex-col">
			{#each candidates as food (food.id)}
				<li>
					<button
						type="button"
						class="flex min-h-14 w-full items-center gap-3 border-b border-hairline py-2 text-left transition-colors hover:bg-raised"
						onclick={() => onSelect(food)}
					>
						<span class="flex min-w-0 flex-1 flex-col gap-[3px]">
							<span class="type-body-dense truncate text-ink">{food.name}</span>
							{#if food.brand}
								<span class="type-label truncate text-ink-secondary">{food.brand}</span>
							{/if}
						</span>
						<span class="type-row-value shrink-0 text-ink-secondary">
							{formatNumber(food.servingSize)}
							{food.servingUnit.replace('_', ' ')}
						</span>
					</button>
				</li>
			{/each}
		</ul>
	{/if}
</div>
