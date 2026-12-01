<script lang="ts">
	import { ResponsiveModal } from '$lib/components/ui/responsive-modal/index.js';
	import InsightBarRow from './InsightBarRow.svelte';
	import { statsService } from '$lib/services/stats-service.svelte';
	import { formatGrams } from '$lib/utils/number';
	import type { DayRow } from '$lib/utils/insights';
	import * as m from '$lib/paraglide/messages';

	type SourceMacro = 'protein' | 'carbs' | 'fat' | 'fiber';
	type TopFood = {
		foodId: string | null;
		recipeId: string | null;
		foodName: string;
		count: number;
	} & Record<SourceMacro, number>;

	let {
		open = $bindable(false),
		macro,
		label,
		fillClass,
		days,
		rows
	}: {
		open: boolean;
		macro: SourceMacro;
		label: string;
		/** The macro's bar class (`bg-protein` ...). */
		fillClass: string;
		days: number;
		rows: DayRow[];
	} = $props();

	let foods = $state<TopFood[] | null>(null);
	let failed = $state(false);

	// `rows` covers the same window the server's top-foods uses, so the shares
	// line up with the listed totals.
	const periodTotal = $derived(rows.reduce((sum, row) => sum + row[macro], 0));

	$effect(() => {
		if (!open) return;
		const sort = macro;
		const range = days;
		let cancelled = false;
		foods = null;
		failed = false;
		statsService.getTopFoods(range, 10, sort).then((result) => {
			if (cancelled) return;
			if (result) foods = result.data;
			else failed = true;
		});
		return () => {
			cancelled = true;
		};
	});
</script>

<ResponsiveModal
	bind:open
	eyebrow={label}
	title={m.insights_macro_sources_title({ macro: label })}
	description={m.insights_macro_sources_subtitle({ days: days.toString() })}
	width="narrow"
>
	{#snippet children()}
		{#if failed}
			<p class="type-body-dense py-6 text-ink-secondary">{m.insights_macro_sources_failed()}</p>
		{:else if !foods}
			<div class="flex flex-col gap-2 py-2" aria-busy="true">
				{#each [0, 1, 2, 3] as slot (slot)}
					<div class="h-12 rounded-lg bg-raised motion-safe:animate-pulse"></div>
				{/each}
			</div>
		{:else if foods.length === 0}
			<p class="type-body-dense py-6 text-ink-secondary">{m.insights_macro_sources_empty()}</p>
		{:else}
			<ol class="flex flex-col">
				{#each foods as food, i (food.foodId ?? food.recipeId ?? food.foodName)}
					{@const amount = food[macro] * food.count}
					{@const share = periodTotal > 0 ? Math.min(amount / periodTotal, 1) : 0}
					<li>
						<InsightBarRow
							label={food.foodName}
							value="{Math.round(share * 100)}%"
							progress={share}
							{fillClass}
							caption="{food.count}× · {formatGrams(amount)} g"
							barText="{Math.round(share * 100)}% {m.insights_macro_sources_share()}"
						>
							{#snippet leading()}
								<span class="type-meta w-5 shrink-0 self-start pt-0.5 text-ink-secondary"
									>{i + 1}</span
								>
							{/snippet}
						</InsightBarRow>
					</li>
				{/each}
			</ol>
		{/if}
	{/snippet}
</ResponsiveModal>
