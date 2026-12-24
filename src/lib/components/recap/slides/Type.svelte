<script lang="ts">
	import * as m from '$lib/paraglide/messages';
	import { bigNumber, clockTime, typeName } from '$lib/recap/format';
	import { easeOut, enter, enterTitle, span } from '$lib/recap/motion';
	import type { RecapReason } from '$lib/recap/types';
	import { mealLabel } from '$lib/utils/meal-label';
	import type { SlideProps } from '../story';

	let { recap, t }: SlideProps = $props();

	const COLUMNS = 7;
	const CELL = 100 / COLUMNS;
	const key = $derived(recap.type.key);
	let width = $state(0);
	let height = $state(0);
	const rows = $derived(width > 0 ? Math.max(1, Math.floor((height / width) * COLUMNS + 0.1)) : 0);

	const marks = $derived(
		Array.from({ length: rows * COLUMNS }, (_, i) => {
			const column = i % COLUMNS;
			const row = Math.floor(i / COLUMNS);
			const p = easeOut(span(t, 0.1 + (column + row) * 0.05, 0.6));
			const beat = Math.max(0, Math.sin((t - 1) * 2.4 - (column + row) * 0.55));
			const noise = Math.sin(i * 127.1) * 0.5 + 0.5;
			let scale = 0.095;
			let turn = 0;
			if (key === 'clockwork') scale += beat * 0.02;
			else if (key === 'explorer') {
				scale *= 0.55 + noise * 0.8;
				turn = noise * 360 + t * 14 * (i % 2 ? 1 : -1);
			} else if (key === 'loyalist') scale *= i % 5 === 2 ? 1.15 + beat * 0.15 : 0.8;
			else if (key === 'cook') turn = Math.sin(t * 1.8 + column * 0.6) * 26;
			else scale *= column >= 5 ? 1.2 + beat * 0.15 : 0.6;
			return `translate(${(column + 0.5) * CELL} ${(row + 0.5) * CELL}) rotate(${turn}) scale(${p * scale}) translate(-50 -38)`;
		})
	);

	const figureOf = (reason: RecapReason): string => {
		switch (reason.kind) {
			case 'explorer':
				return bigNumber(reason.foods);
			case 'streak':
				return bigNumber(reason.days);
			default:
				return `${reason.percent}%`;
		}
	};
	const textOf = (reason: RecapReason): string => {
		switch (reason.kind) {
			case 'punctual':
				return m.recap_reason_punctual({
					meal: mealLabel(reason.meal),
					time: clockTime(reason.minute)
				});
			case 'explorer':
				return m.recap_reason_explorer();
			case 'loyalist':
				return m.recap_reason_loyalist();
			case 'cook':
				return m.recap_reason_cook();
			case 'weekender':
				return reason.more ? m.recap_reason_weekender_more() : m.recap_reason_weekender_less();
			case 'topFood':
				return m.recap_reason_top_food({ name: reason.name });
			case 'streak':
				return m.recap_reason_streak();
		}
	};
</script>

<div
	class="relative mx-[calc(-6*var(--u))] mt-[calc(-2*var(--u))] mb-[calc(4*var(--u))] min-h-0 flex-1"
	bind:clientWidth={width}
	bind:clientHeight={height}
	aria-hidden="true"
>
	{#if rows}
		<svg class="absolute inset-x-0 top-0 w-full" viewBox="0 0 100 {rows * CELL}">
			{#each marks as transform, i (i)}
				<path
					class="fill-recap-ink"
					{transform}
					d="M0 0H50.604A21 21 0 0 0 91.396 0H100V30H0ZM0 46H100V76H0Z"
				/>
			{/each}
		</svg>
	{/if}
</div>
<p class="recap-lead" style={enter(t, 1.6)}>{m.recap_type_label()}</p>
<h2
	class="recap-title"
	style="font-size:calc(13*var(--u));letter-spacing:-.05em;{enterTitle(t, 1.8)}"
>
	{typeName(key)}
</h2>
<ul class="mt-[calc(5*var(--u))] border-t-[1.5px] border-recap-ink">
	{#each recap.type.reasons as reason, i (reason.kind)}
		<li
			class="grid grid-cols-[calc(19*var(--u))_minmax(0,1fr)] items-center gap-[calc(2*var(--u))] border-b border-recap-ink/25 py-[calc(2.4*var(--u))] leading-tight"
			style={enter(t, 2.4 + i * 0.35)}
		>
			<span class="font-mono text-[calc(6.4*var(--u))] font-medium tracking-[-0.06em]"
				>{figureOf(reason)}</span
			>
			<span class="line-clamp-2">{textOf(reason)}</span>
		</li>
	{/each}
</ul>
