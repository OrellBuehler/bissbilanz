<script lang="ts">
	import SectionHeader from '$lib/components/ledger/SectionHeader.svelte';
	import PickRow from '$lib/components/ledger/PickRow.svelte';
	import NumText from '$lib/components/ledger/NumText.svelte';
	import * as m from '$lib/paraglide/messages';
	import type { SwissFoodProduct } from '$lib/services/food-service.svelte';

	type Props = {
		loading: boolean;
		results: SwissFoodProduct[];
		onPick: (product: SwissFoodProduct) => void;
	};

	let { loading, results, onPick }: Props = $props();
</script>

<!-- Swiss Food Composition Database hits per 100 g; picking one opens the new-food form prefilled. -->
<section class="flex flex-col" aria-labelledby="foods-swiss-heading">
	<SectionHeader id="foods-swiss-heading" title={m.add_food_swiss_section()} />
	{#if results.length > 0}
		<ul class="flex flex-col">
			{#each results as product (product.id)}
				<li>
					<PickRow
						name={product.name}
						macros={product}
						calories={product.calories}
						onclick={() => onPick(product)}
						onAdd={() => onPick(product)}
						addLabel="{m.add_food_add()}: {product.name}"
					/>
				</li>
			{/each}
		</ul>
		<p class="type-label pt-2 text-ink-secondary">
			<NumText text={m.add_food_swiss_source({ source: results[0]!.sourceName })} />
			<a
				href={results[0]!.sourceUrl}
				target="_blank"
				rel="noopener noreferrer"
				class="font-medium text-ledger-accent hover:underline">naehrwertdaten.ch</a
			>
		</p>
	{/if}
	{#if loading}
		<p class="type-label py-4 text-ink-secondary" aria-live="polite">
			{m.add_food_swiss_searching()}
		</p>
	{/if}
</section>
