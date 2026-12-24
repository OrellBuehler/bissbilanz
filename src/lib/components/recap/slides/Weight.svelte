<script lang="ts">
	import * as m from '$lib/paraglide/messages';
	import AppMark from '$lib/components/ledger/AppMark.svelte';
	import { bigNumber, monthName, monthOf } from '$lib/recap/format';
	import { labelSpot, type Point } from '$lib/recap/layout';
	import { easeInOut, easeOut, enter, enterTitle, span } from '$lib/recap/motion';
	import Count from '../Count.svelte';
	import type { SlideProps } from '../story';

	let { recap, t, story }: SlideProps = $props();
	const weight = $derived(recap.weight);
	const known = $derived(weight !== null && weight.eaten !== null && weight.burned !== null);
	const title = $derived.by(() => {
		if (!weight || weight.eaten === null || weight.burned === null) return m.recap_weight_scale();
		const gap = weight.eaten - weight.burned;
		if (Math.abs(gap) < 40) return m.recap_weight_even();
		return gap < 0 ? m.recap_weight_less() : m.recap_weight_more();
	});
	const verdict = $derived.by(() => {
		if (!weight) return '';
		const month = monthName(weight.fromMonth);
		const kg = bigNumber(Math.abs(weight.changeKg), 1);
		if (Math.abs(weight.changeKg) < 0.3) return m.recap_weight_same({ month });
		return weight.changeKg < 0
			? m.recap_weight_lighter({ kg, month })
			: m.recap_weight_heavier({ kg, month });
	});

	const GLYPH = 7.8;
	let width = $state(0);
	let height = $state(0);
	const chart = $derived.by(() => {
		if (!weight || width < 40 || height < 40) return null;
		const { points } = weight;
		const kilos = points.map(([, kg]) => kg);
		const low = Math.min(...kilos) - 0.2;
		const high = Math.max(...kilos) + 0.2;
		const first = points[0][0];
		const lastDay = points[points.length - 1][0];
		const x = (day: number) => 6 + ((day - first) / Math.max(1, lastDay - first)) * (width - 12);
		const y = (kg: number) => 26 + (height - 54) * (1 - (kg - low) / (high - low));
		const curve = points.map(([day, kg]): Point => [x(day), y(kg)]);
		const label = (kg: number, side: 'start' | 'end') => {
			const text = `${bigNumber(kg, 1)} kg`;
			const spot = labelSpot(
				curve,
				{ side, width: text.length * GLYPH },
				{ width, bottom: height - 22 }
			);
			return { text, x: spot[0], y: spot[1] };
		};
		return {
			points,
			x,
			y,
			first,
			lastDay,
			from: label(weight.fromKg, 'start'),
			to: label(weight.toKg, 'end'),
			firstMonth: monthName(monthOf(recap.year, first)),
			lastMonth: monthName(monthOf(recap.year, lastDay))
		};
	});
	const line = $derived.by(() => {
		if (!chart) return null;
		const { points, x, y, first, lastDay } = chart;
		const reached = first + easeInOut(span(t, 1.6, 2)) * (lastDay - first);
		const shown = points.filter(([day]) => day <= reached);
		const next = points[shown.length];
		const end = shown[shown.length - 1];
		const tip = next
			? ([
					reached,
					end[1] + ((next[1] - end[1]) * (reached - end[0])) / Math.max(1, next[0] - end[0])
				] as const)
			: end;
		return {
			path: `M${[...shown, tip].map(([day, kg]) => `${x(day)} ${y(kg)}`).join('L')}`,
			x: x(tip[0]),
			y: y(tip[1])
		};
	});
	const eatenIn = $derived(easeOut(span(t, 0.4, 1)));
	const burnedIn = $derived(easeOut(span(t, 0.6, 1)));
	const bite = $derived(easeOut(span(t, 1.9, 0.25)));
</script>

{#if weight && !story.weightShown}
	<AppMark width={150} class="mt-auto h-auto w-[46%]" />
	<h2 class="recap-title recap-gap" style={enterTitle(t, 0.2)}>{m.recap_weight_ask()}</h2>
	<p class="recap-gap-sm" style={enter(t, 0.5)}>{m.recap_weight_private()}</p>
	<div class="mt-[calc(6*var(--u))] mb-auto flex gap-[calc(2.5*var(--u))]">
		<button
			type="button"
			class="recap-button !border-recap-ink bg-recap-ink text-recap-paper"
			onclick={story.showWeight}
		>
			{m.recap_weight_show()}
		</button>
		<button type="button" class="recap-button" onclick={story.next}>
			{m.recap_weight_skip()}
		</button>
	</div>
{:else if weight}
	<h2 class="recap-title" style={enterTitle(t, 0.1)}>{title}</h2>
	{#if known}
		<div
			class="relative mx-[calc(-6*var(--u))] mt-[calc(5*var(--u))] h-[calc(62*var(--u))] shrink-0"
		>
			<div
				class="weight-bar top-0 bg-recap-ink"
				style="clip-path:inset(0 {(1 - eatenIn) * 100}% 0 0);{bite > 0
					? `mask-image:radial-gradient(circle at 71% -17%,transparent calc(${bite * 20.4}*var(--u)),black calc(${bite * 20.4}*var(--u) + 1px))`
					: ''}"
			>
				<span>{m.recap_weight_eaten()}</span>
				<span class="weight-figure"
					><Count value={weight.eaten ?? 0} {t} start={0.5} length={1.6} /></span
				>
			</div>
			<div
				class="weight-bar top-[calc(33*var(--u))] bg-recap-blue"
				style="clip-path:inset(0 {(1 - burnedIn) * 100}% 0 0)"
			>
				<span>{m.recap_weight_burned()}</span>
				<span class="weight-figure"
					><Count value={weight.burned ?? 0} {t} start={0.7} length={1.6} /></span
				>
			</div>
		</div>
	{/if}
	<div
		class="relative mt-[calc(3*var(--u))] min-h-0 flex-1"
		bind:clientWidth={width}
		bind:clientHeight={height}
		aria-hidden="true"
	>
		{#if chart && line}
			<svg
				class="absolute inset-0 size-full overflow-visible font-mono"
				font-size="13"
				font-weight="500"
			>
				<path class="stroke-recap-hairline" d="M0 {height - 16}H{width}" />
				<path
					class="stroke-recap-blue"
					d={line.path}
					fill="none"
					stroke-width="3"
					stroke-linejoin="round"
				/>
				<circle class="fill-recap-blue" cx={line.x} cy={line.y} r="5" />
				<text class="weight-label" x={chart.from.x} y={chart.from.y}>{chart.from.text}</text>
				<text
					class="weight-label"
					x={chart.to.x}
					y={chart.to.y}
					text-anchor="end"
					opacity={span(t, 3.4, 0.4)}>{chart.to.text}</text
				>
				<text class="fill-recap-secondary" x="0" y={height}>{chart.firstMonth}</text>
				<text class="fill-recap-secondary" x={width} y={height} text-anchor="end"
					>{chart.lastMonth}</text
				>
			</svg>
		{/if}
	</div>
	<p class="recap-lead recap-gap" style={enter(t, 3.4)}>{verdict}</p>
{/if}

<style>
	.weight-bar {
		position: absolute;
		inset-inline: 0;
		display: flex;
		height: calc(28 * var(--u));
		flex-direction: column;
		justify-content: center;
		gap: calc(1.6 * var(--u));
		padding-inline: calc(6 * var(--u));
		color: var(--recap-paper);
	}

	.weight-label {
		fill: var(--recap-ink);
		stroke: var(--recap-paper);
		stroke-width: 5px;
		stroke-linejoin: round;
		paint-order: stroke;
	}

	.weight-figure {
		font-family: var(--font-mono);
		font-size: calc(12 * var(--u));
		font-weight: 500;
		line-height: 1;
		letter-spacing: -0.07em;
	}
</style>
