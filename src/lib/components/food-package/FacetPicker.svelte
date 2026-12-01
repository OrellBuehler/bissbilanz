<script lang="ts">
	import SectionCount from '$lib/components/shared/SectionCount.svelte';
	import { Checkbox } from '$lib/components/ui/checkbox/index.js';
	import { Input } from '$lib/components/ui/input/index.js';
	import SectionHeader from '$lib/components/ledger/SectionHeader.svelte';
	import * as m from '$lib/paraglide/messages';

	type Item = { value: string; count: number };
	type Props = {
		label: string;
		items: Item[];
		selected: string[];
	};

	let { label, items, selected = $bindable([]) }: Props = $props();

	const MAX_VISIBLE = 40;
	const id = $props.id();
	let search = $state('');

	const visible = $derived.by(() => {
		const q = search.trim().toLowerCase();
		const picked = items.filter((item) => selected.includes(item.value));
		const rest = items.filter(
			(item) => !selected.includes(item.value) && (!q || item.value.toLowerCase().includes(q))
		);
		return [...picked, ...rest.slice(0, MAX_VISIBLE)];
	});

	const toggle = (value: string) => {
		selected = selected.includes(value)
			? selected.filter((item) => item !== value)
			: [...selected, value];
	};
</script>

<!-- A brand or label facet as a ledger of check rows, each with its mono food count. -->
<section class="flex flex-col" aria-labelledby="{id}-heading">
	<SectionHeader id="{id}-heading" title={label} level={3}>
		{#snippet trailing()}
			{#if selected.length > 0}<SectionCount value={selected.length} />{/if}
		{/snippet}
	</SectionHeader>
	{#if items.length > 8}
		<Input
			class="mt-3 h-10 [&::-webkit-search-cancel-button]:appearance-none"
			type="search"
			placeholder={m.food_package_filter_search()}
			aria-label="{label}: {m.food_package_filter_search()}"
			bind:value={search}
		/>
	{/if}
	{#if items.length === 0}
		<p class="type-label py-3 text-ink-secondary">{m.food_package_filter_empty()}</p>
	{:else if visible.length === 0}
		<p class="type-label py-3 text-ink-secondary">{m.food_package_filter_no_match()}</p>
	{:else}
		<ul class="mt-1 flex max-h-56 flex-col overflow-y-auto">
			{#each visible as item (item.value)}
				<li>
					<label
						class="flex min-h-11 cursor-pointer items-center gap-3 border-b border-hairline transition-colors hover:bg-raised"
					>
						<Checkbox
							checked={selected.includes(item.value)}
							onCheckedChange={() => toggle(item.value)}
						/>
						<span class="type-body-dense min-w-0 flex-1 truncate text-ink">{item.value}</span>
						<span class="type-row-value shrink-0 text-ink-secondary">{item.count}</span>
					</label>
				</li>
			{/each}
		</ul>
	{/if}
</section>
