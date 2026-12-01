<script lang="ts">
	import { MACRO_BADGE_CLASS, type MacroKey } from '$lib/utils/colors';
	import { formatKcal, formatGrams } from '$lib/utils/number';
	import * as m from '$lib/paraglide/messages';
	import { cn } from '$lib/utils.js';

	const DEFAULT_LABEL: Record<MacroKey, string> = {
		calories: '',
		protein: 'P',
		carbs: 'C',
		fat: 'F',
		fiber: 'Fi'
	};

	type Props = {
		macro: MacroKey;
		value: number;
		/** Short label before the value, e.g. "P" for protein. Defaults per macro. */
		label?: string;
		class?: string;
	};

	let { macro, value, label, class: className }: Props = $props();

	const resolvedLabel = $derived(label ?? DEFAULT_LABEL[macro]);
	const text = $derived(
		macro === 'calories'
			? `${formatKcal(value)} ${m.foods_kcal()}`
			: `${resolvedLabel ? `${resolvedLabel} ` : ''}${formatGrams(value)}`
	);
</script>

<!-- A compact macro figure: mono, secondary, no fill. -->
<span class={cn('type-meta whitespace-nowrap', MACRO_BADGE_CLASS[macro], className)}>{text}</span>
