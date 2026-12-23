<script lang="ts">
	import * as m from '$lib/paraglide/messages';
	import { hoursMinutes, recapDate } from '$lib/recap/format';
	import { easeInOut, easeOut, enter, enterTitle, span } from '$lib/recap/motion';
	import Count from '../Count.svelte';
	import TimeCanvas, { type Frame } from '../TimeCanvas.svelte';
	import type { SlideProps } from '../story';

	let { recap, t }: SlideProps = $props();
	const sleep = $derived(recap.sleep);

	function draw({ ctx, w, h, tone }: Frame) {
		if (!sleep) return;
		const total = recap.days.total;
		const column = w / total;
		const moon = Math.min(w, h) * 0.085;
		const ceiling = moon * 3.4;
		const scale = (h - ceiling) / sleep.longest.minutes;
		const progress = easeInOut(span(t, 0.5, 3));
		const reached = progress * (total + 18);
		const highlight = easeOut(span(t, 3.6, 0.6));
		for (const [day, minutes] of sleep.bars) {
			const p = easeOut((reached - day) / 18);
			if (p <= 0) continue;
			const longest = day === sleep.longest.day;
			const width = longest ? column * (1 + highlight * 4) : column * 0.8;
			ctx.globalAlpha = longest ? 1 : 0.55 + 0.45 * (minutes / sleep.longest.minutes);
			ctx.fillStyle = tone(longest && highlight > 0.3 ? 'yellow' : 'lavender');
			const height = minutes * scale * p;
			ctx.fillRect(day * column - (width - column) / 2, h - height, width, height);
		}
		const x = moon * 1.2 + (w - moon * 2.4) * progress;
		const y = moon * 2.1 - Math.sin(progress * Math.PI) * moon * 0.9;
		ctx.globalAlpha = 1;
		ctx.save();
		ctx.beginPath();
		ctx.rect(0, 0, w, h);
		ctx.arc(x + moon * 0.62, y - moon * 0.5, moon * 0.82, 0, Math.PI * 2);
		ctx.clip('evenodd');
		ctx.fillStyle = tone('yellow');
		ctx.beginPath();
		ctx.arc(x, y, moon, 0, Math.PI * 2);
		ctx.fill();
		ctx.restore();
	}
</script>

{#if sleep}
	<p class="recap-big" style={enter(t, 0.2)}>
		<Count value={sleep.totalMinutes / 60} {t} start={0.4} length={3} />
	</p>
	<p class="recap-lead recap-gap-sm" style={enter(t, 0.5)}>
		{m.recap_sleep_unit()}
		{m.recap_sleep_days({
			nights: sleep.nights,
			days: Math.round(sleep.totalMinutes / 1440)
		})}
	</p>
	<TimeCanvas {draw} class="my-[calc(5*var(--u))]" />
	<h2 class="recap-title" style={enterTitle(t, 3.9)}>
		{m.recap_sleep_average({ duration: hoursMinutes(sleep.averageMinutes) })}
	</h2>
	<p class="recap-gap-sm" style={enter(t, 4.3)}>
		{#if sleep.weekendExtraMinutes !== null}
			{#if sleep.weekendExtraMinutes >= 5}
				{m.recap_sleep_weekend_more({ minutes: sleep.weekendExtraMinutes })}
			{:else if sleep.weekendExtraMinutes <= -5}
				{m.recap_sleep_weekend_less({ minutes: -sleep.weekendExtraMinutes })}
			{:else}
				{m.recap_sleep_weekend_same()}
			{/if}
		{/if}
		{m.recap_sleep_longest({
			date: recapDate(recap.year, sleep.longest.day),
			duration: hoursMinutes(sleep.longest.minutes)
		})}
	</p>
{/if}
