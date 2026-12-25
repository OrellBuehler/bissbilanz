<script lang="ts">
	import * as m from '$lib/paraglide/messages';
	import { monthName, monthOf, shortName } from '$lib/recap/format';
	import { clamp, easeInOut, easeOut, span } from '$lib/recap/motion';
	import type { SlideProps } from '../story';

	let { recap, t }: SlideProps = $props();

	const VISIBLE = 6;
	const TITLE_NAME = 28;
	const LEAD_NAME = 36;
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
				opacity: clamp((VISIBLE - 0.45 - rank) / 0.4) * easeOut(span(t, 0.2, 0.6)),
				text: i === 0 ? 1 : 1 - 0.28 * finish,
				bar: i === 0 ? 1 : 1 - 0.62 * finish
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
			{m.recap_foods_winner({ name: shortName(items[0].name, TITLE_NAME), count: items[0].count })}
		</h2>
	</div>
	<div
		class="relative mt-[calc(6*var(--u))] max-h-[calc(120*var(--u))] min-h-[calc(79*var(--u))] flex-1"
		aria-hidden="true"
	>
		{#each bars as bar, i (i)}
			<div
				data-bar
				class="absolute inset-x-0 grid h-[calc(15*var(--u))] grid-cols-[minmax(0,1fr)_auto] content-start gap-x-3 text-[calc(4.6*var(--u))] font-medium"
				style="top:{(bar.rank * 100) / VISIBLE}%;opacity:{bar.opacity}"
			>
				<span class="truncate" style="opacity:{bar.text}">{bar.name}</span>
				<span class="recap-num" style="opacity:{bar.text}">{bar.count}</span>
				<span
					class="col-span-full mt-[calc(1*var(--u))] h-[calc(5.4*var(--u))] origin-left bg-recap-ink"
					style="opacity:{bar.bar};transform:scaleX({bar.length}){i === 0
						? `;background-color:color-mix(in srgb,var(--recap-blue) ${finish * 100}%,var(--recap-ink))`
						: ''}"
				></span>
			</div>
		{/each}
	</div>
	<div
		class="relative mt-auto flex min-h-[calc(20*var(--u))] shrink-0 flex-col justify-end pt-[calc(4*var(--u))]"
	>
		<p
			class="!absolute bottom-0 left-0 font-mono text-[calc(13*var(--u))] leading-none font-medium tracking-[-0.06em]"
			aria-hidden="true"
			style="opacity:{easeOut(span(t, 0.4, 0.5)) * (1 - finish)}"
		>
			{monthName(month)}
		</p>
		<p class="recap-lead" style={settle(7.8)}>
			{recap.foods.overtook
				? m.recap_foods_overtook({
						loser: shortName(recap.foods.overtook.name, LEAD_NAME),
						winner: shortName(items[0].name, LEAD_NAME),
						month: monthName(recap.foods.overtook.month)
					})
				: m.recap_foods_led({ winner: shortName(items[0].name, LEAD_NAME) })}
		</p>
	</div>
{/if}
