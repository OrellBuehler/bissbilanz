<script lang="ts">
	import SectionHeader from '$lib/components/ledger/SectionHeader.svelte';
	import FoodPickRow from '$lib/components/foods/FoodPickRow.svelte';
	import * as m from '$lib/paraglide/messages';
	import type { components } from '$lib/api/generated/schema';

	type Props = {
		loading: boolean;
		results: components['schemas']['OpenFoodFactsProduct'][];
		onPick: (product: components['schemas']['OpenFoodFactsProduct']) => void;
	};

	let { loading, results, onPick }: Props = $props();
</script>

<!-- Open Food Facts hits as picker rows; picking one opens the new-food form prefilled. -->
<section class="flex flex-col" aria-labelledby="foods-off-heading">
	<SectionHeader id="foods-off-heading" title={m.add_food_off_section()} />
	{#if loading}
		<p class="type-label py-4 text-ink-secondary" aria-live="polite">
			{m.add_food_off_searching()}
		</p>
	{:else}
		<ul class="flex flex-col">
			{#each results as product (product.barcode)}
				<li>
					<FoodPickRow
						name={product.name}
						brand={product.brand}
						macros={product}
						calories={product.calories}
						onclick={() => onPick(product)}
						onAdd={() => onPick(product)}
						addLabel="{m.add_food_add()}: {product.name}"
					/>
				</li>
			{/each}
		</ul>
	{/if}
</section>
