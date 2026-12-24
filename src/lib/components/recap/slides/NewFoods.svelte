<script lang="ts">
	import * as m from '$lib/paraglide/messages';
	import { monthInitial, monthName } from '$lib/recap/format';
	import { clamp, enter, enterTitle, span } from '$lib/recap/motion';
	import Count from '../Count.svelte';
	import TimeCanvas, { type Frame } from '../TimeCanvas.svelte';
	import type { SlideProps } from '../story';

	let { recap, t }: SlideProps = $props();
	const foods = $derived(recap.newFoods);
	const initials = Array.from({ length: 12 }, (_, month) => monthInitial(month));

	function draw({ ctx, w, h, tone, font }: Frame) {
		if (!foods) return;
		const column = w / 12;
		const base = h - 20;
		const step = Math.min(base / Math.max(...foods.months), 24);
		const highlight = span(t, 3.6, 0.6);
		const pace = Math.min(0.018, 2.6 / foods.total);
		ctx.font = font(12);
		ctx.textAlign = 'center';
		ctx.textBaseline = 'bottom';
		let index = 0;
		foods.months.forEach((count, month) => {
			ctx.globalAlpha = 1;
			ctx.fillStyle = tone('ink');
			ctx.fillText(initials[month], (month + 0.5) * column, h);
			const peak = month === foods.peakMonth;
			for (let i = 0; i < count; i++, index++) {
				const p = span(t, 0.6 + index * pace, 0.5);
				if (!p) continue;
				const landed = 1 - Math.pow(1 - p, 3);
				const y = base - (i + 1) * step;
				ctx.globalAlpha = clamp(p * 3) * (peak ? 1 : 1 - 0.45 * highlight);
				ctx.fillStyle = tone(peak && highlight > 0.3 ? 'paper' : 'ink');
				ctx.fillRect(
					month * column + column * 0.08,
					-step + (y + step) * landed,
					column * 0.84,
					Math.max(1, step * 0.78)
				);
			}
		});
	}
</script>

{#if foods}
	<p class="recap-big" style={enter(t, 0.2)}>
		<Count value={foods.total} {t} start={0.5} length={2.8} />
	</p>
	<p class="recap-lead recap-gap-sm" style={enter(t, 0.5)}>
		{foods.kind === 'new' ? m.recap_new_never() : m.recap_new_different()}
	</p>
	<TimeCanvas {draw} class="mt-[calc(4*var(--u))] mb-[calc(5*var(--u))]" />
	<h2 class="recap-title" style={enterTitle(t, 4)}>
		{m.recap_new_month({ month: monthName(foods.peakMonth) })}
	</h2>
	{#if foods.examples.length === 2}
		<p class="recap-gap-sm" style={enter(t, 4.4)}>
			{m.recap_new_examples({
				count: foods.months[foods.peakMonth],
				first: foods.examples[0],
				second: foods.examples[1]
			})}
		</p>
	{/if}
{/if}
