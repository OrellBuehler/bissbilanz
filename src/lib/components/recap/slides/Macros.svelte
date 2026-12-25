<script lang="ts">
	import * as m from '$lib/paraglide/messages';
	import { bigNumber } from '$lib/recap/format';
	import { floorShares } from '$lib/recap/layout';
	import { macrosAscending, type MacroKey } from '$lib/recap/macros';
	import { clamp, easeInOut, enter, span } from '$lib/recap/motion';
	import Count from '../Count.svelte';
	import type { SlideProps } from '../story';

	let { recap, t }: SlideProps = $props();

	const MIN_SHARE = 0.08;
	const SLIM = 0.14;

	const STYLE: Record<MacroKey, { label: () => string; tone: string }> = {
		protein: { label: m.recap_protein, tone: 'bg-recap-red text-recap-paper' },
		carbs: { label: m.recap_carbs, tone: 'bg-recap-amber text-recap-ink' },
		fat: { label: m.recap_fat, tone: 'bg-recap-gold text-recap-ink' },
		fiber: { label: m.recap_fiber, tone: 'bg-recap-green text-recap-ink' }
	};

	const order = $derived(macrosAscending(recap.macros));
	const total = $derived(order.reduce((sum, key) => sum + recap.macros[key], 0) / 1000);
	const shares = $derived(
		floorShares(
			order.map((key) => recap.macros[key]),
			MIN_SHARE
		)
	);
	const bands = $derived(
		order.map((key, i) => {
			const p = easeInOut(span(t, 0.5 + (3 - i) * 0.55, 1.5));
			const kilos = recap.macros[key] / 1000;
			return {
				key,
				label: STYLE[key].label(),
				tone: STYLE[key].tone,
				slim: shares[i] < SLIM,
				share: shares[i] * p,
				inset: i === 3 && kilos > 0 ? p : 0,
				figure: bigNumber(kilos * p, kilos < 20 ? 1 : 0),
				final: bigNumber(kilos, kilos < 20 ? 1 : 0),
				opacity: clamp(p * 3 - 1.6)
			};
		})
	);
</script>

<p class="recap-big" style={enter(t, 0.2)}>
	<Count value={total} {t} start={0.4} length={3} />
</p>
<p class="recap-lead recap-gap-sm" style={enter(t, 0.5)}>{m.recap_macros_kilos()}</p>
<div class="absolute inset-x-0 bottom-0 flex h-[68%] flex-col justify-end">
	{#each bands as band (band.key)}
		<div
			class="relative shrink-0 overflow-hidden {band.tone}"
			style="--inset:calc(env(safe-area-inset-bottom,0px)*{band.inset});height:calc((100% - env(safe-area-inset-bottom,0px))*{band.share} + var(--inset))"
		>
			<p
				class="!absolute inset-x-[calc(6*var(--u))] top-0 bottom-(--inset) flex items-center justify-between font-semibold {band.slim
					? 'text-[calc(4.4*var(--u))]'
					: 'text-[calc(5.2*var(--u))]'}"
				style="opacity:{band.opacity}"
			>
				<span>{band.label}</span>
				<span
					class="font-mono font-medium tracking-[-0.06em] {band.slim
						? 'text-[calc(4.8*var(--u))]'
						: 'text-[calc(7.4*var(--u))]'}"
				>
					<span aria-hidden="true">{band.figure} kg</span>
					<span class="sr-only">{band.final} kg</span>
				</span>
			</p>
		</div>
	{/each}
</div>
