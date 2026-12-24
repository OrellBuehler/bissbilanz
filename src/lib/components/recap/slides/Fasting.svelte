<script lang="ts">
	import * as m from '$lib/paraglide/messages';
	import { bigNumber, recapDate } from '$lib/recap/format';
	import { easeOut, enter, enterTitle, span } from '$lib/recap/motion';
	import Count from '../Count.svelte';
	import TimeCanvas, { type Frame } from '../TimeCanvas.svelte';
	import type { SlideProps } from '../story';

	let { recap, t }: SlideProps = $props();
	const fasting = $derived(recap.fasting);
	const hours = (value: number) => bigNumber(value, Number.isInteger(value) ? 0 : 1);

	function draw({ ctx, w, h, tone, font }: Frame) {
		if (!fasting) return;
		const gutter = 34;
		const longest = fasting.longest.hours;
		const count = fasting.fasts.length;
		const column = (w - gutter) / count;
		const width = Math.min(column * 0.76, 26);
		const scale = (h - 10) / longest;
		const pace = 2.4 / count;
		const highlight = span(t, 3.5, 0.5);
		const step = longest > 48 ? 24 : longest > 24 ? 12 : 8;

		ctx.font = font(12);
		ctx.textBaseline = 'middle';
		ctx.strokeStyle = tone('ink');
		ctx.lineWidth = 1;
		for (let tick = step; tick <= longest; tick += step) {
			ctx.globalAlpha = 0.25;
			ctx.beginPath();
			ctx.moveTo(gutter, tick * scale);
			ctx.lineTo(w, tick * scale);
			ctx.stroke();
			ctx.globalAlpha = 0.8;
			ctx.fillStyle = tone('ink');
			ctx.fillText(`${tick} h`, 0, tick * scale);
		}
		const best = fasting.fasts.findIndex(([, length]) => length === longest);
		fasting.fasts.forEach(([, length], i) => {
			const p = easeOut(span(t, 0.6 + i * pace, 0.8));
			if (p <= 0) return;
			ctx.globalAlpha = 1;
			ctx.fillStyle = tone(i === best && highlight > 0.3 ? 'blue' : 'ink');
			ctx.fillRect(gutter + i * column + (column - width) / 2, 0, width, length * scale * p);
		});
	}
</script>

{#if fasting}
	<p class="recap-big" style={enter(t, 0.2)}>
		<Count value={fasting.hours} {t} start={0.4} length={2.8} />
	</p>
	<p class="recap-lead recap-gap-sm" style={enter(t, 0.5)}>
		{m.recap_fasting_unit()}
		{m.recap_fasting_count({ count: fasting.count })}
	</p>
	<TimeCanvas {draw} class="my-[calc(6*var(--u))]" />
	<h2 class="recap-title" style={enterTitle(t, 3.7)}>
		{m.recap_fasting_longest({ hours: hours(fasting.longest.hours) })}
	</h2>
	<p class="recap-gap-sm" style={enter(t, 4.1)}>
		{m.recap_fasting_detail({
			date: recapDate(recap.year, fasting.longest.day),
			average: hours(fasting.averageHours)
		})}
	</p>
{/if}
