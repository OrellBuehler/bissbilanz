<script lang="ts">
	import * as m from '$lib/paraglide/messages';
	import { bigNumber, recapDate } from '$lib/recap/format';
	import { easeOut, enter, enterTitle, span } from '$lib/recap/motion';
	import TimeCanvas, { type Frame } from '../TimeCanvas.svelte';
	import type { SlideProps } from '../story';

	let { recap, t }: SlideProps = $props();
	const feast = $derived(recap.feast);
	const rest = $derived(
		feast ? feast.calories - feast.items.reduce((sum, item) => sum + item.calories, 0) : 0
	);

	function draw({ ctx, w, h, tone }: Frame) {
		if (!feast) return;
		const column = w / feast.daily.length;
		const reached = span(t, 0.2, 2) * (feast.daily.length + 16);
		const highlight = easeOut(span(t, 2.1, 0.6));
		const bar = (day: number, width: number) => {
			const p = easeOut((reached - day) / 16);
			const height = (h - 8) * Math.min(1, feast.daily[day] / feast.calories) * p;
			ctx.fillRect(day * column - (width - column) / 2, h - height, width, height);
		};
		ctx.fillStyle = tone('maroon');
		feast.daily.forEach((kcal, day) => {
			if (kcal > 0 && day !== feast.day && day < reached) bar(day, column * 0.78);
		});
		ctx.fillStyle = tone('paper');
		if (feast.day < reached) bar(feast.day, column + highlight * column * 5);
	}
</script>

{#if feast}
	<h2 class="recap-title" style={enterTitle(t, 2.5)}>
		{m.recap_feast_title({ date: recapDate(recap.year, feast.day) })}
	</h2>
	<div class="recap-gap relative z-1">
		{#each feast.items as item, i (i)}
			<p
				class="flex justify-between gap-4 border-b border-recap-paper/35 py-[calc(1.3*var(--u))]"
				style={enter(t, 3 + i * 0.22)}
			>
				<span class="truncate">{item.name ?? m.recap_feast_unnamed()}</span>
				<span class="recap-num shrink-0">{bigNumber(item.calories)}</span>
			</p>
		{/each}
		{#if rest > 10}
			<p
				class="flex justify-between gap-4 border-b border-recap-paper/35 py-[calc(1.3*var(--u))]"
				style={enter(t, 4.4)}
			>
				<span>{m.recap_feast_rest()}</span>
				<span class="recap-num">{bigNumber(rest)}</span>
			</p>
		{/if}
		<p
			class="flex justify-between gap-4 pt-[calc(1.6*var(--u))] text-[calc(5.4*var(--u))] font-semibold"
			style={enter(t, 4.7)}
		>
			<span>{m.recap_feast_worth()}</span>
			<span class="recap-num">{bigNumber(feast.calories)} kcal</span>
		</p>
	</div>
	<TimeCanvas {draw} class="!absolute inset-x-0 bottom-0 h-[38%]" />
{/if}
