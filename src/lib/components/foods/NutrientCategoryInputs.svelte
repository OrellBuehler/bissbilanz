<script lang="ts">
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import SectionHeader from '$lib/components/ledger/SectionHeader.svelte';
	import NumberFieldRow from '$lib/components/foods/NumberFieldRow.svelte';
	import { cn } from '$lib/utils';
	import { CATEGORY_ORDER, NUTRIENTS_BY_CATEGORY, DEFAULT_VISIBLE_NUTRIENTS } from '$lib/nutrients';
	import { nutrientName, categoryLabel } from '$lib/nutrients-i18n';
	import { untrack } from 'svelte';

	type Props = {
		values: Record<string, number | null | undefined>;
		onChange: (key: string, value: number | null) => void;
		visibleNutrients?: string[];
		idPrefix?: string;
	};

	let {
		values,
		onChange,
		visibleNutrients = DEFAULT_VISIBLE_NUTRIENTS,
		idPrefix = ''
	}: Props = $props();

	let openCategories = $state<Record<string, boolean>>(
		Object.fromEntries(CATEGORY_ORDER.map((cat) => [cat, false]))
	);

	let visibleSet = $derived(new Set(visibleNutrients));

	let visibleCategories = $derived(
		CATEGORY_ORDER.filter((cat) => NUTRIENTS_BY_CATEGORY[cat].some((n) => visibleSet.has(n.key)))
	);

	// Auto-expand categories that have pre-filled data (one-time on mount)
	$effect(() => {
		untrack(() => {
			for (const cat of CATEGORY_ORDER) {
				const hasData = NUTRIENTS_BY_CATEGORY[cat].some((n) => {
					const val = values[n.key];
					return val != null && val !== 0;
				});
				if (hasData && !openCategories[cat]) {
					openCategories[cat] = true;
				}
			}
		});
	});
</script>

<!-- One Ledger section per nutrient category; the header opens and closes it. -->
<div class="flex flex-col gap-5">
	{#each visibleCategories as category (category)}
		{@const nutrients = NUTRIENTS_BY_CATEGORY[category].filter((n) => visibleSet.has(n.key))}
		{#if nutrients.length > 0}
			<section class="flex flex-col">
				<SectionHeader
					title={categoryLabel(category)}
					level={3}
					onTitleClick={() => (openCategories[category] = !openCategories[category])}
					titleExpanded={openCategories[category]}
				>
					{#snippet trailing()}
						<button
							type="button"
							tabindex="-1"
							aria-hidden="true"
							class="flex size-9 items-center justify-center text-ink-secondary"
							onclick={() => (openCategories[category] = !openCategories[category])}
						>
							<ChevronDown
								class={cn('size-4 transition-transform', openCategories[category] && 'rotate-180')}
							/>
						</button>
					{/snippet}
				</SectionHeader>
				{#if openCategories[category]}
					{#each nutrients as nutrient (nutrient.key)}
						<NumberFieldRow
							id={idPrefix + nutrient.key}
							label={nutrientName(nutrient)}
							unit={nutrient.unit}
							bind:value={
								() => (values[nutrient.key] ?? null) as number | null,
								(v) => onChange(nutrient.key, v)
							}
						/>
					{/each}
				{/if}
			</section>
		{/if}
	{/each}
</div>
