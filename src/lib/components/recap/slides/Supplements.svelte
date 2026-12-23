<script lang="ts">
	import * as m from '$lib/paraglide/messages';
	import { enter, enterTitle, span } from '$lib/recap/motion';
	import Count from '../Count.svelte';
	import TimeCanvas, { type Frame } from '../TimeCanvas.svelte';
	import type { SlideProps } from '../story';

	let { recap, t }: SlideProps = $props();

	const MOST_CAPSULES = 800;
	const RATIO = 0.46;
	const supplements = $derived(recap.supplements);
	const each = $derived(supplements ? Math.ceil(supplements.taken / MOST_CAPSULES) : 1);
	const capsules = $derived(supplements ? Math.round(supplements.taken / each) : 0);

	function draw({ ctx, w, h, tone }: Frame) {
		if (!capsules) return;
		const slot = Math.min(48, Math.sqrt((w * h) / (capsules * (RATIO + 0.12))) * 0.96);
		const columns = Math.max(1, Math.floor(w / slot));
		const cell = w / columns;
		const line = slot * (RATIO + 0.12);
		const length = slot * 0.86;
		const height = slot * RATIO;
		const pace = 3.2 / capsules;
		for (let i = 0; i < capsules; i++) {
			const p = span(t, 0.5 + i * pace, 0.55);
			if (!p) continue;
			const row = Math.floor(i / columns);
			const column = row % 2 ? columns - 1 - (i % columns) : i % columns;
			const landed = 1 - Math.pow(1 - p, 2.4);
			const x = (column + 0.5) * cell;
			const y = h - (row + 0.5) * line;
			const wobble = Math.sin(i * 12.9898) * 0.22;
			ctx.save();
			ctx.translate(x, -slot + (y + slot) * landed);
			ctx.rotate(wobble + (1 - landed) * (i % 2 ? 3 : -3));
			const radius = height / 2;
			for (const [side, color] of [
				[-1, i % 3 ? 'paper' : 'ink'],
				[1, i % 3 ? 'ink' : 'paper']
			] as const) {
				ctx.fillStyle = tone(color);
				ctx.beginPath();
				ctx.roundRect(
					side < 0 ? -length / 2 : 0,
					-radius,
					length / 2,
					height,
					side < 0 ? [radius, 0, 0, radius] : [0, radius, radius, 0]
				);
				ctx.fill();
			}
			ctx.restore();
		}
	}
</script>

{#if supplements}
	<p class="recap-big" style={enter(t, 0.2)}>
		<Count value={supplements.taken} {t} start={0.4} length={3.4} />
	</p>
	<p class="recap-lead recap-gap-sm" style={enter(t, 0.5)}>
		{m.recap_supplements_unit({ days: supplements.days })}
	</p>
	<TimeCanvas {draw} class="my-[calc(6*var(--u))]" />
	<h2 class="recap-title" style={enterTitle(t, 4)}>
		{m.recap_supplements_top({
			name: supplements.items[0].name,
			days: supplements.items[0].days
		})}
	</h2>
	<p class="recap-gap-sm" style={enter(t, 4.4)}>
		{#if supplements.streak > 1}{m.recap_supplements_streak({ days: supplements.streak })}{/if}
		{#if each > 1}{m.recap_supplements_scale({ count: each })}{/if}
	</p>
{/if}
