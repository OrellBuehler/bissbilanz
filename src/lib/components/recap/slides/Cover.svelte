<script lang="ts">
	import * as m from '$lib/paraglide/messages';
	import { clamp, easeOut, enter, enterTitle, span } from '$lib/recap/motion';
	import type { SlideProps } from '../story';

	let { recap, t, story }: SlideProps = $props();

	const crumbs = Array.from({ length: 11 }, (_, i) => ({
		x: 71 + (i - 5) * 2.4,
		size: 1.1 + ((i * 7) % 5) * 0.55,
		vx: (i - 5) * 7,
		vy: -22 - ((i * 13) % 9) * 3,
		spin: i % 2 ? 200 : -200
	}));
	const bite = $derived(span(t, 1.35, 0.22));
	const fall = $derived(t - 1.4);
</script>

<svg
	class="absolute inset-0 size-full"
	viewBox="0 0 100 185"
	preserveAspectRatio="xMidYMin slice"
	aria-hidden="true"
>
	<g transform="translate(0 28)">
		<rect
			class="fill-recap-paper"
			x={-101 * (1 - easeOut(span(t, 0.15, 0.9)))}
			width="100"
			height="30"
		/>
		<rect
			class="fill-recap-paper"
			x={101 * (1 - easeOut(span(t, 0.3, 0.9)))}
			y="46"
			width="100"
			height="30"
		/>
		<circle
			class="fill-recap-ink"
			cx="71"
			cy="-5"
			r={bite > 0 ? 21 * (0.55 + 0.45 * easeOut(bite)) : 0}
		/>
		{#if fall > 0 && fall < 2}
			{#each crumbs as crumb, i (i)}
				<rect
					class="fill-recap-paper"
					width={crumb.size}
					height={crumb.size}
					transform="translate({crumb.x + crumb.vx * fall} {8 +
						crumb.vy * fall +
						75 * fall * fall}) rotate({fall * crumb.spin})"
				/>
			{/each}
		{/if}
	</g>
</svg>
<h2 class="recap-title mt-auto" style="font-size:calc(12.6*var(--u));{enterTitle(t, 2.1)}">
	{m.recap_name()}<br /><span class="recap-num font-medium">{recap.year}</span>
</h2>
<p class="recap-lead recap-gap" style={enter(t, 2.7)}>
	{story.open ? m.recap_cover_body_open() : m.recap_cover_body()}
</p>
{#if story.motionOff}
	<p class="recap-gap opacity-75">{m.recap_motion_off()}</p>
{:else if story.open}
	<p class="recap-gap" style="opacity:{0.75 * clamp(t - 3.3)}">{m.recap_preview()}</p>
{/if}
