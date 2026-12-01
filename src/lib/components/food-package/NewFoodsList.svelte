<script lang="ts">
	import SectionCount from '$lib/components/shared/SectionCount.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import SectionHeader from '$lib/components/ledger/SectionHeader.svelte';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import { cn } from '$lib/utils';
	import * as m from '$lib/paraglide/messages';
	import FoodMappingSearch from './FoodMappingSearch.svelte';
	import type { MappedFood, MappingState, NewFoodItem } from './foodPackage';

	type Props = {
		/** New foods to show, including the ones already mapped (so the choice can be undone). */
		items: NewFoodItem[];
		/** How many of them the import would still create. */
		count: number;
		truncated?: boolean;
		mappings: MappingState;
		onMap: (ref: string, food: MappedFood) => void;
		onUnmap: (ref: string) => void;
	};

	let { items, count, truncated = false, mappings, onMap, onUnmap }: Props = $props();

	const PAGE = 20;

	let limit = $state(PAGE);
	let searching = $state<string | null>(null);

	const unit = (value: string) => value.replace('_', ' ');
</script>

<!-- The foods the import adds, as a ledger; each can be swapped for one of the user's own. -->
<section class="flex flex-col" aria-labelledby="food-package-new-foods">
	<SectionHeader id="food-package-new-foods" title={m.ledger_foods_new_foods()} level={3}>
		{#snippet trailing()}
			<SectionCount value={count} />
		{/snippet}
	</SectionHeader>
	<p class="type-label pt-3 text-ink-secondary">
		<span class="sr-only"
			>{count === 1
				? m.food_package_new_foods_title_one()
				: m.food_package_new_foods_title({ count })}.
		</span>{m.food_package_new_foods_hint()}
	</p>
	{#if truncated}
		<p class="type-label pt-1 text-ink-secondary">
			{m.food_package_new_foods_truncated({ shown: items.length })}
		</p>
	{/if}

	<ul class="flex flex-col pt-1">
		{#each items.slice(0, limit) as item (item.ref)}
			{@const mapped = mappings[item.ref]}
			<li class="flex flex-col gap-2 border-b border-hairline py-3">
				<div class="flex items-start justify-between gap-3">
					<div class="flex min-w-0 flex-col gap-[3px]">
						<p
							class={cn(
								'type-body truncate',
								mapped ? 'text-ink-secondary line-through' : 'text-ink'
							)}
						>
							{item.name}
						</p>
						<p class="truncate text-ink-secondary">
							{#if item.brand}<span class="type-label">{item.brand}</span>{/if}<span
								class="type-meta"
								>{item.brand ? ' · ' : ''}{item.servingSize}
								{unit(item.servingUnit)} · {item.calories} kcal</span
							>
						</p>
					</div>
					<span class="type-label shrink-0 pt-0.5 text-ink-secondary">
						{item.role === 'selected'
							? m.food_package_role_selected()
							: m.food_package_role_ingredient()}
					</span>
				</div>
				{#if item.recipes.length > 0}
					<p class="type-label text-ink-secondary">
						{m.food_package_used_in({
							recipes: item.recipes.map((recipe) => recipe.name).join(', ')
						})}
					</p>
				{/if}

				{#if mapped}
					<div class="flex items-center gap-3">
						<ArrowRight class="size-4 shrink-0 text-ink-secondary" />
						<div class="flex min-w-0 flex-1 flex-col gap-0.5">
							<p class="type-body-dense truncate font-medium text-ink">
								{m.food_package_using({
									name: mapped.brand ? `${mapped.name} (${mapped.brand})` : mapped.name
								})}
							</p>
							<p class="type-label text-ink-secondary">{m.food_package_using_note()}</p>
						</div>
						<button
							type="button"
							class="type-label -mr-2 h-9 shrink-0 rounded-lg px-2 font-medium text-ledger-accent hover:bg-raised"
							onclick={() => onUnmap(item.ref)}
						>
							{m.food_package_undo_mapping()}
						</button>
					</div>
				{:else if searching === item.ref}
					<FoodMappingSearch
						{item}
						onSelect={(food) => {
							searching = null;
							onMap(item.ref, food);
						}}
						onCancel={() => (searching = null)}
					/>
				{:else}
					<button
						type="button"
						class="type-label -ml-2 h-9 self-start rounded-lg px-2 font-medium text-ledger-accent hover:bg-raised"
						onclick={() => (searching = item.ref)}
					>
						{m.food_package_use_own()}
					</button>
				{/if}
			</li>
		{/each}
	</ul>

	{#if items.length > limit}
		<Button variant="outline" class="mt-4 w-full" onclick={() => (limit += PAGE)}>
			{m.food_package_show_more()}
		</Button>
	{/if}
</section>
