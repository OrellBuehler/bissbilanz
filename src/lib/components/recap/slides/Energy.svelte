<script lang="ts">
	import * as m from '$lib/paraglide/messages';
	import { bigNumber } from '$lib/recap/format';
	import { easeInOut, enter, span } from '$lib/recap/motion';
	import Count from '../Count.svelte';
	import type { SlideProps } from '../story';

	let { recap, t }: SlideProps = $props();

	const JOULES_PER_KCAL = 4184;
	const GRAVITY = 9.81;
	const VALLEY = 1608;
	const SUMMIT = 4478;
	const tonnes = $derived(
		(recap.energy.calories * JOULES_PER_KCAL) / (GRAVITY * (SUMMIT - VALLEY)) / 1000
	);
	const p = $derived(easeInOut(span(t, 0.6, 5.2)));
	const cabin = $derived(
		`translate(${54 + 116 * p} ${452 - 286 * p}) rotate(${Math.sin(t * 2.6) * 3 * (1 - p * 0.6)}) scale(.8)`
	);
</script>

<p class="recap-big" style="font-size:calc(17.6*var(--u));{enter(t, 0.2)}">
	<Count value={recap.energy.calories} {t} start={0.4} length={4.6} />
</p>
<p class="recap-lead recap-gap-sm" style={enter(t, 0.5)}>{m.recap_energy_unit()}</p>
<p class="recap-gap max-w-[88%]" style={enter(t, 1.4)}>
	{m.recap_energy_lift({ tonnes: bigNumber(tonnes) })}
</p>
<svg
	class="absolute inset-x-0 bottom-0 h-[70%] w-full"
	viewBox="0 0 390 560"
	preserveAspectRatio="xMidYMax meet"
	aria-hidden="true"
>
	<path
		class="fill-recap-peak-haze"
		d="M-400 372 L-60 300 L30 330 L96 282 L150 330 L250 336 L318 288 L372 322 L450 286 L800 360 V560 H-400Z"
	/>
	<path
		class="fill-recap-peak-snow"
		d="M0 470 L52 408 L88 352 L112 326 L136 262 L158 206 L176 150 L190 112 L202 92 L214 98 L220 122 L214 168 L226 226 L212 300 L232 372 L216 470Z"
	/>
	<path
		class="fill-recap-peak-rock"
		d="M214 98 L226 112 L238 142 L250 166 L272 218 L296 262 L318 318 L352 372 L400 430 L400 480 L210 480 L232 372 L212 300 L226 226 L214 168 L220 122Z"
	/>
	<path
		class="fill-recap-peak-light"
		d="M176 150 L190 172 L182 214 L196 268 L176 330 L184 400 L160 470 L96 470 L134 392 L128 344 L152 292 L150 246Z M112 326 L122 356 L100 410 L78 440 L52 470 L0 470 L52 408 L88 352Z"
	/>
	<path
		class="fill-recap-peak-shade"
		d="M250 166 L272 218 L296 262 L318 318 L300 330 L278 286 L262 240Z M232 372 L262 352 L292 402 L284 480 L222 480Z"
	/>
	<path class="fill-recap-peak-snow" d="M238 142 L250 166 L262 240 L246 214 L236 180Z" />
	<path
		class="fill-recap-peak-hill"
		d="M-400 470 C-60 420 60 452 150 462 S320 440 420 452 L800 440 V560 H-400Z"
	/>
	<path
		class="fill-recap-peak-ground"
		d="M-400 520 C0 488 120 508 200 512 S340 500 800 505 V560 H-400Z"
	/>
	<path class="fill-recap-peak-light" d="M22 494l13-11 13 11v15H22zM56 499l10-9 10 9v12H56z" />
	<path class="stroke-recap-ink" d="M44 478 L202 88" stroke-width="1.6" fill="none" />
	<g transform={cabin}>
		<path class="stroke-recap-ink" d="M0 0V15M-24 30L0 15L24 30" stroke-width="1.6" fill="none" />
		<path class="fill-recap-red" d="M-36 34q0-5 6-5h60q6 0 6 5l3 17h-78z" />
		<path class="fill-recap-ink" d="M-39 51h78v5h-78z" />
		<path
			class="fill-recap-paper"
			d="M-31 34h9v8h-11zM22 34h9l2 8h-11zM-3 36h6v3h3v6h-3v3h-6v-3h-3v-6h3z"
		/>
		{#each [-27, -15, 15, 27] as cx (cx)}
			<circle class="fill-recap-ink" {cx} cy="58" r="4.5" />
		{/each}
	</g>
	<g class="font-mono" font-size="13" font-weight="500">
		<text class="fill-recap-ink" x="222" y="84">{SUMMIT} m</text>
		<text class="fill-recap-peak-snow" x="86" y="509">Zermatt {VALLEY} m</text>
	</g>
</svg>
