<script lang="ts">
	import { cn } from '$lib/utils';

	type Props = {
		/** 0..1; values above 1 fill the track. */
		value: number;
		/** Fill colour as a Tailwind background class, e.g. `bg-protein`. */
		fillClass?: string;
		/** 4 for macro bars, 6 for the hero bar. */
		height?: 4 | 6 | 10;
		/** Accessible name; when omitted the bar is decorative. */
		label?: string;
		/** Text for assistive tech, e.g. "134 of 150 g". */
		valueText?: string;
		class?: string;
	};

	let {
		value,
		fillClass = 'bg-ledger-accent',
		height = 4,
		label,
		valueText,
		class: className
	}: Props = $props();

	const pct = $derived(Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0)) * 100);
	const heightClass = $derived(
		{ 4: 'h-1 rounded-[2px]', 6: 'h-1.5 rounded-[3px]', 10: 'h-2.5 rounded-[2px]' }[height]
	);
</script>

<div
	class={cn('w-full overflow-hidden bg-hairline', heightClass, className)}
	role={label ? 'meter' : undefined}
	aria-label={label}
	aria-valuemin={label ? 0 : undefined}
	aria-valuemax={label ? 100 : undefined}
	aria-valuenow={label ? Math.round(pct) : undefined}
	aria-valuetext={label ? valueText : undefined}
	aria-hidden={label ? undefined : 'true'}
>
	<div class={cn('h-full', heightClass, fillClass)} style:width="{pct}%"></div>
</div>
