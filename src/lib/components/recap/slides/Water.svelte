<script lang="ts">
	import * as m from '$lib/paraglide/messages';
	import { bigNumber } from '$lib/recap/format';
	import { easeInOut, enter, enterTitle, span } from '$lib/recap/motion';
	import Count from '../Count.svelte';
	import TimeCanvas, { type Frame } from '../TimeCanvas.svelte';
	import type { SlideProps } from '../story';

	let { recap, t }: SlideProps = $props();

	const BATHTUB_LITRES = 150;
	const water = $derived(recap.water);
	const tubs = $derived(water ? Math.round(water.totalMl / 1000 / BATHTUB_LITRES) : 0);
	const levels = $derived(
		(water?.weeks ?? []).map((_, week, weeks) => {
			const near = weeks.slice(Math.max(0, week - 1), week + 2).map((ml) => ml ?? 0);
			return near.reduce((sum, ml) => sum + ml, 0) / near.length;
		})
	);
	const litres = (ml: number) => bigNumber(ml / 1000, 1);

	function draw({ ctx, w, h, tone, font }: Frame) {
		if (!water) return;
		const floor = h * 0.62;
		const top = 28;
		const max = Math.max(water.goalMl, ...levels);
		const level = (ml: number) => (ml / max) * (floor - top);
		const rise = easeInOut(span(t, 0.4, 2.8));
		const last = levels.length - 1;
		const surface = (x: number) => {
			const at = (x / w) * last;
			const low = Math.floor(at);
			const from = level(levels[low]);
			const to = level(levels[Math.min(last, low + 1)]);
			const mix = (1 - Math.cos((at - low) * Math.PI)) / 2;
			const swell = Math.sin(x / 26 + t * 2.2) * 2.4 + Math.sin(x / 11 - t * 3.1) * 1.1;
			return floor - (from + (to - from) * mix) * rise + swell;
		};
		ctx.fillStyle = tone('deep');
		ctx.beginPath();
		ctx.moveTo(0, h);
		for (let x = 0; x <= w; x += 3) ctx.lineTo(x, surface(x));
		ctx.lineTo(w, surface(w));
		ctx.lineTo(w, h);
		ctx.fill();

		const goal = floor - level(water.goalMl);
		ctx.globalAlpha = span(t, 3, 0.6);
		ctx.strokeStyle = tone('ink');
		ctx.lineWidth = 1.5;
		ctx.setLineDash([6, 5]);
		ctx.beginPath();
		ctx.moveTo(0, goal);
		ctx.lineTo(w, goal);
		ctx.stroke();
		ctx.setLineDash([]);
		ctx.fillStyle = tone('ink');
		ctx.font = font(12);
		ctx.textBaseline = 'bottom';
		ctx.textAlign = 'right';
		ctx.fillText(`${litres(water.goalMl)} l`, w - 10, goal - 5);
	}
</script>

{#if water}
	<p class="recap-big" style={enter(t, 0.2)}>
		<Count value={water.totalMl / 1000} {t} start={0.4} length={2.8} />
	</p>
	<p class="recap-lead recap-gap-sm" style={enter(t, 0.5)}>{m.recap_water_unit()}</p>
	{#if tubs >= 2}
		<p class="recap-gap" style={enter(t, 1.4)}>{m.recap_water_tubs({ count: tubs })}</p>
	{/if}
	<TimeCanvas {draw} class="!absolute inset-x-0 bottom-0 h-[64%]" />
	<div class="relative z-1 mt-auto text-recap-paper">
		{#if water.goalDays >= 2}
			<h2 class="recap-title" style={enterTitle(t, 3.6)}>
				{m.recap_water_goal({ days: water.goalDays })}
			</h2>
			<p class="recap-gap-sm" style={enter(t, 4)}>
				{m.recap_water_average({
					average: litres(water.averageMl),
					goal: litres(water.goalMl)
				})}
			</p>
		{:else}
			<h2 class="recap-title" style={enterTitle(t, 3.6)}>
				{m.recap_water_average_only({ average: litres(water.averageMl) })}
			</h2>
		{/if}
	</div>
{/if}
