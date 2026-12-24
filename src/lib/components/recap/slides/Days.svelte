<script lang="ts">
	import * as m from '$lib/paraglide/messages';
	import { monthInitial, monthOf, recapDate } from '$lib/recap/format';
	import { clamp, easeOut, enter, enterTitle, span } from '$lib/recap/motion';
	import Count from '../Count.svelte';
	import TimeCanvas, { type Frame } from '../TimeCanvas.svelte';
	import type { SlideProps } from '../story';

	let { recap, t }: SlideProps = $props();
	const { days, year } = $derived(recap);
	const cells = $derived.by(() => {
		let column = 0;
		let month = -1;
		return [...days.map].map((logged, day) => {
			const m = monthOf(year, day);
			column = m === month ? column + 1 : 0;
			month = m;
			return { logged: logged === '1', month, column };
		});
	});
	const initials = Array.from({ length: 12 }, (_, month) => monthInitial(month));

	function draw({ ctx, w, h, tone, font }: Frame) {
		const gutter = 26;
		const cell = (w - gutter) / 31;
		const row = h / 12;
		const reached = span(t, 0.7, 2.6) * (days.total + 9);
		const streak = span(t, 3.5, 0.9) * days.streak.days;
		ctx.font = font(Math.min(12, row * 0.5));
		ctx.textBaseline = 'middle';
		ctx.fillStyle = tone('paper');
		ctx.globalAlpha = 0.8;
		initials.forEach((initial, month) => ctx.fillText(initial, 0, (month + 0.5) * row));
		cells.forEach(({ logged, month, column }, day) => {
			const p = clamp((reached - day) / 9);
			const height = row * 0.74 * (0.35 + 0.65 * easeOut(p));
			const hit =
				days.streak.days > 1 && day >= days.streak.from && day < days.streak.from + streak;
			ctx.globalAlpha = logged ? 0.13 + 0.87 * p : 0.13;
			ctx.fillStyle = tone(hit ? 'yellow' : 'paper');
			ctx.fillRect(gutter + column * cell, month * row + (row - height) / 2, cell * 0.72, height);
		});
	}
</script>

<p class="recap-big" style={enter(t, 0.3)}>
	<Count value={days.logged} {t} start={0.6} length={2.6} />
</p>
<p class="recap-lead recap-gap-sm" style={enter(t, 0.6)}>
	{m.recap_days_of({ total: days.total })}
</p>
<TimeCanvas {draw} class="my-[calc(6*var(--u))]" />
{#if days.streak.days > 1}
	<h2 class="recap-title" style={enterTitle(t, 4)}>
		{m.recap_days_streak({ days: days.streak.days })}
	</h2>
	<p class="recap-gap-sm" style={enter(t, 4.3)}>
		{m.recap_days_range({
			from: recapDate(year, days.streak.from),
			to: recapDate(year, days.streak.to)
		})}
	</p>
{/if}
