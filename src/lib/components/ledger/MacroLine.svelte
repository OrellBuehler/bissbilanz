<script lang="ts" module>
	import { formatGrams } from '$lib/utils/number';

	/** "P 34 · C 0 · F 2" (fiber appended with `withFiber`). */
	export function macroLine(
		m: {
			protein?: number | null;
			carbs?: number | null;
			fat?: number | null;
			fiber?: number | null;
		},
		options: { withFiber?: boolean } = {}
	): string {
		const parts = [
			`P ${formatGrams(m.protein ?? 0)}`,
			`C ${formatGrams(m.carbs ?? 0)}`,
			`F ${formatGrams(m.fat ?? 0)}`
		];
		if (options.withFiber) parts.push(`Fi ${formatGrams(m.fiber ?? 0)}`);
		return parts.join(' · ');
	}
</script>

<script lang="ts">
	import { cn } from '$lib/utils';
	import * as msg from '$lib/paraglide/messages';

	type Props = {
		protein?: number | null;
		carbs?: number | null;
		fat?: number | null;
		fiber?: number | null;
		withFiber?: boolean;
		/** Appended after the macros, e.g. "leaves −20 kcal today". */
		extra?: string;
		class?: string;
	};

	let { protein, carbs, fat, fiber, withFiber = false, extra, class: className }: Props = $props();

	const text = $derived(
		[macroLine({ protein, carbs, fat, fiber }, { withFiber }), extra].filter(Boolean).join(' · ')
	);
	const spoken = $derived(
		[
			`${msg.macro_protein()} ${formatGrams(protein ?? 0)} g`,
			`${msg.macro_carbs()} ${formatGrams(carbs ?? 0)} g`,
			`${msg.macro_fat()} ${formatGrams(fat ?? 0)} g`,
			...(withFiber ? [`${msg.macro_fiber()} ${formatGrams(fiber ?? 0)} g`] : []),
			...(extra ? [extra] : [])
		].join(', ')
	);
</script>

<span class={cn('type-meta text-ink-secondary', className)}
	><span aria-hidden="true">{text}</span><span class="sr-only">{spoken}</span></span
>
