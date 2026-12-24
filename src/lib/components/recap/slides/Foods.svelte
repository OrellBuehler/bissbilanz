<script lang="ts">
	import * as m from '$lib/paraglide/messages';
	import { monthName, monthOf } from '$lib/recap/format';
	import { clamp, easeInOut, easeOut, span } from '$lib/recap/motion';
	import type { SlideProps } from '../story';

	let { recap, t }: SlideProps = $props();

	const VISIBLE = 6;
	const items = $derived(recap.foods?.items ?? []);
	const weekCount = $derived(items[0]?.weeks.length ?? 0);
	const last = $derived(weekCount - 1);

	const ranks = $derived.by(() => {
		const byWeek = Array.from({ length: weekCount }, (_, week) => {
			const order = items
				.map((_, i) => i)
				.sort((a, b) => items[b].weeks[week] - items[a].weeks[week] || a - b);
			const rank: number[] = [];
			order.forEach((item, position) => (rank[item] = position));
			return rank;
		});
		return items.map((_, i) =>
			byWeek.map((rank, week) => {
				if (week === last) return rank[i];
				const near = [
					byWeek[Math.max(0, week - 1)][i],
					rank[i],
					byWeek[Math.min(last, week + 1)][i]
				];
				return near.reduce((a, b) => a + b, 0) / near.length;
			})
		);
	});

	const at = (values: number[], position: number) => {
		const low = Math.floor(position);
		const next = values[Math.min(last, low + 1)];
		return values[low] + (next - values[low]) * (position - low);
	};

	const position = $derived(easeInOut(span(t, 0.8, 6.2)) * last);
	const finish = $derived(easeOut(span(t, 7.2, 0.7)));
	const month = $derived(monthOf(recap.year, Math.min(position * 7 + 3, recap.days.total - 1)));
	const bars = $derived.by(() => {
		const counts = items.map((item) => at(item.weeks, position));
		const max = Math.max(...counts, 12);
		return items.map((item, i) => {
			const rank = at(ranks[i], position);
			return {
				name: item.name,
				count: Math.round(counts[i]),
				length: counts[i] / max,
				rank,
				opacity:
					clamp((VISIBLE - 0.45 - rank) / 0.4) *
					(i === 0 ? 1 : 1 - 0.62 * finish) *
					easeOut(span(t, 0.2, 0.6))
			};
		});
	});
	const settle = (start: number) => {
		const p = easeOut(span(t, start, 0.8));
		return `opacity:${p};transform:translateY(${(1 - p) * 24}px)`;
	};
</script>

{#if recap.foods}
	<div class="relative min-h-[calc(20*var(--u))]">
		<p
			class="recap-title"
			aria-hidden="true"
			style="opacity:{easeOut(span(t, 0.1, 0.6)) * (1 - span(t, 7, 0.3))}"
		>
			{m.recap_foods_question()}
		</p>
		<h2 class="recap-title !absolute inset-x-0 top-0 line-clamp-2" style={settle(7.25)}>
			{m.recap_foods_winner({ name: items[0].name, count: items[0].count })}
		</h2>
	</div>
	<div
		class="relative mt-[calc(6*var(--u))] mb-[calc(24*var(--u))] max-h-[calc(120*var(--u))] flex-1"
		aria-hidden="true"
	>
		{#each bars as bar, i (i)}
			<div
				class="absolute inset-x-0 grid h-[calc(15*var(--u))] grid-cols-[minmax(0,1fr)_auto] content-start gap-x-3 text-[calc(4.6*var(--u))] font-medium"
				style="top:{(bar.rank * 100) / VISIBLE}%;opacity:{bar.opacity}"
			>
				<span class="truncate">{bar.name}</span>
				<span class="recap-num">{bar.count}</span>
				<span
					class="col-span-full mt-[calc(1*var(--u))] h-[calc(5.4*var(--u))] origin-left bg-recap-ink"
					style="transform:scaleX({bar.length}){i === 0
						? `;background-color:color-mix(in srgb,var(--recap-blue) ${finish * 100}%,var(--recap-ink))`
						: ''}"
				></span>
			</div>
		{/each}
	</div>
	<p
		class="!absolute bottom-[calc(8*var(--u)+env(safe-area-inset-bottom))] left-[calc(6*var(--u))] font-mono text-[calc(13*var(--u))] leading-none font-medium tracking-[-0.06em]"
		aria-hidden="true"
		style="opacity:{easeOut(span(t, 0.4, 0.5)) * (1 - finish)}"
	>
		{monthName(month)}
	</p>
	<p
		class="recap-lead !absolute inset-x-[calc(6*var(--u))] bottom-[calc(8*var(--u)+env(safe-area-inset-bottom))]"
		style={settle(7.8)}
	>
		{recap.foods.overtook
			? m.recap_foods_overtook({
					loser: recap.foods.overtook.name,
					winner: items[0].name,
					month: monthName(recap.foods.overtook.month)
				})
			: m.recap_foods_led({ winner: items[0].name })}
	</p>
{/if}
