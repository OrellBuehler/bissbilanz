<script lang="ts">
	import SectionHeader from '$lib/components/ledger/SectionHeader.svelte';
	import PickRow from '$lib/components/ledger/PickRow.svelte';
	import * as m from '$lib/paraglide/messages';
	import type { OffAnswer, OffProduct } from '$lib/services/off-search';

	type Props = {
		loading: boolean;
		answer: OffAnswer;
		onPick: (product: OffProduct) => void;
	};

	let { loading, answer, onPick }: Props = $props();
</script>

<!-- Open Food Facts hits as picker rows; picking one opens the new-food form prefilled. -->
<section class="flex flex-col" aria-labelledby="foods-off-heading">
	<SectionHeader id="foods-off-heading" title={m.add_food_off_section()} />
	{#if loading}
		<p class="type-label py-4 text-ink-secondary" aria-live="polite">
			{m.add_food_off_searching()}
		</p>
	{:else if answer.unavailable}
		<p class="type-label py-4 text-ink-secondary" aria-live="polite">
			{m.add_food_off_unavailable()}
		</p>
	{:else}
		<ul class="flex flex-col">
			{#each answer.results as product (product.barcode)}
				<li>
					<PickRow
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
