<script lang="ts">
	import Star from '@lucide/svelte/icons/star';
	import SectionHeader from '$lib/components/ledger/SectionHeader.svelte';
	import FoodList from './FoodList.svelte';
	import { groupByRating, MAX_RATING, starsLabel } from '$lib/utils/rating';
	import type { DexieFood } from '$lib/db/types';

	type Props = {
		foods: DexieFood[];
		onLog: (id: string) => void;
		selecting?: boolean;
		selectedIds?: string[];
		onToggleSelect?: (id: string) => void;
	};

	let { foods, onLog, selecting, selectedIds, onToggleSelect }: Props = $props();

	const groups = $derived(groupByRating(foods));
	const stars = Array.from({ length: MAX_RATING }, (_, i) => i + 1);
</script>

<!-- Rated foods by stars, best first: what to buy or order again. -->
<div class="flex flex-col gap-[22px] pt-[22px]">
	{#each groups as group (group.rating)}
		<section class="flex flex-col" aria-labelledby="rated-{group.rating}">
			<SectionHeader id="rated-{group.rating}" title={starsLabel(group.rating)}>
				{#snippet trailing()}
					<span class="flex items-center gap-2 py-2">
						<span class="flex gap-[3px] text-ink" aria-hidden="true">
							{#each stars as star (star)}
								<Star
									class={star <= group.rating ? 'size-3.5' : 'size-3.5 text-ink-tertiary'}
									fill={star <= group.rating ? 'currentColor' : 'none'}
									strokeWidth={1.6}
								/>
							{/each}
						</span>
						<span class="num text-sm leading-[1.35] font-semibold text-ink"
							>{group.items.length}</span
						>
					</span>
				{/snippet}
			</SectionHeader>
			<FoodList foods={group.items} notes {onLog} {selecting} {selectedIds} {onToggleSelect} />
		</section>
	{/each}
</div>
