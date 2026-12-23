<script lang="ts">
	import * as m from '$lib/paraglide/messages';
	import { bigNumber, clockTime } from '$lib/recap/format';
	import { clamp, easeInOut, easeOut, enter, enterTitle, span } from '$lib/recap/motion';
	import { mealLabel } from '$lib/utils/meal-label';
	import TimeCanvas, { type Frame } from '../TimeCanvas.svelte';
	import type { SlideProps } from '../story';

	let { recap, t }: SlideProps = $props();
	const clock = $derived(recap.clock);
	const punctual = $derived(clock && clock.punctual !== null ? clock.meals[clock.punctual] : null);

	function draw({ ctx, w, h, tone, font }: Frame) {
		if (!clock) return;
		const outer = Math.min(w, h) / 2 - 16;
		const inner = outer * 0.3;
		const cx = w / 2;
		const cy = h / 2;
		const total = recap.days.total;
		const reached = easeInOut(span(t, 0.6, 3.6)) * (total + 10);
		const highlight = span(t, 4.6, 0.7);
		const angle = (minute: number) => (minute / 1440) * Math.PI * 2 - Math.PI / 2;
		const paper = tone('paper');

		ctx.strokeStyle = paper;
		ctx.lineWidth = 1;
		ctx.globalAlpha = 0.2;
		for (const radius of [inner, outer]) {
			ctx.beginPath();
			ctx.arc(cx, cy, radius, 0, Math.PI * 2);
			ctx.stroke();
		}
		for (let hour = 0; hour < 24; hour++) {
			const a = angle(hour * 60);
			const from = outer - (hour % 6 ? 4 : 9);
			ctx.beginPath();
			ctx.moveTo(cx + Math.cos(a) * from, cy + Math.sin(a) * from);
			ctx.lineTo(cx + Math.cos(a) * outer, cy + Math.sin(a) * outer);
			ctx.stroke();
		}
		ctx.globalAlpha = 0.75;
		ctx.fillStyle = paper;
		ctx.textAlign = 'center';
		ctx.textBaseline = 'middle';
		ctx.font = font(12);
		for (const hour of [0, 6, 12, 18]) {
			const a = angle(hour * 60);
			ctx.fillText(String(hour), cx + Math.cos(a) * (inner - 12), cy + Math.sin(a) * (inner - 12));
		}
		const size = Math.max(1.3, Math.min(w, h) * 0.0052);
		for (const [day, minute, meal] of clock.points) {
			const p = clamp((reached - day) / 10);
			if (!p) continue;
			const radius = inner + ((outer - inner) * (day + 0.5)) / total;
			const a = angle(minute);
			const on = meal === clock.punctual;
			ctx.globalAlpha = p * (on ? 0.95 : 0.95 - (punctual ? 0.45 : 0) * highlight);
			ctx.fillStyle = on && highlight > 0.3 ? tone('sky') : paper;
			ctx.beginPath();
			ctx.arc(
				cx + Math.cos(a) * radius,
				cy + Math.sin(a) * radius,
				size * (2.2 - 1.2 * easeOut(p)),
				0,
				Math.PI * 2
			);
			ctx.fill();
		}
	}
</script>

{#if clock}
	<h2 class="recap-title" style={enterTitle(t, 0.2)}>
		{m.recap_clock_title({ count: bigNumber(clock.points.length) })}
	</h2>
	<TimeCanvas
		{draw}
		class="mx-[calc(-3*var(--u))] my-[calc(4*var(--u))] w-[calc(100%+6*var(--u))]"
	/>
	{#if punctual}
		<p class="recap-lead" style={enter(t, 5)}>
			{m.recap_clock_punctual({
				meal: mealLabel(punctual.meal),
				time: clockTime(punctual.minute),
				minutes: punctual.spread
			})}
		</p>
	{/if}
	<p class="recap-gap-sm opacity-75" style={enter(t, 1.2)}>{m.recap_clock_rings()}</p>
{/if}
