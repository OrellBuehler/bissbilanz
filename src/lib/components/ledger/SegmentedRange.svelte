<script lang="ts" module>
	export type SegmentOption = {
		value: string;
		/** Short label shown in the segment ("7d", "Hell"). */
		label: string;
		/** Spoken label when the short one is cryptic ("7 days"). */
		description?: string;
	};
</script>

<script lang="ts">
	import { cn } from '$lib/utils';

	type Props = {
		options: SegmentOption[];
		value: string;
		onChange: (value: string) => void;
		/** Accessible name of the group. */
		label: string;
		/** Mono for numbers/ranges (default); Geist for short words. */
		mono?: boolean;
		/** Fixed 48px segments (ranges) or equal shares of the full width. */
		fill?: boolean;
		class?: string;
	};

	let {
		options,
		value,
		onChange,
		label,
		mono = true,
		fill = false,
		class: className
	}: Props = $props();

	let buttons: HTMLButtonElement[] = $state([]);
	const hasSelection = $derived(options.some((option) => option.value === value));

	const onKeydown = (event: KeyboardEvent, index: number) => {
		let next = -1;
		if (event.key === 'ArrowRight' || event.key === 'ArrowDown')
			next = (index + 1) % options.length;
		else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp')
			next = (index - 1 + options.length) % options.length;
		if (next < 0) return;
		event.preventDefault();
		buttons[next]?.focus();
		onChange(options[next].value);
	};
</script>

<div
	role="radiogroup"
	aria-label={label}
	class={cn(
		'inline-flex h-9 shrink-0 overflow-hidden rounded-[10px] border-[1.5px] border-ink',
		mono ? 'font-mono text-[0.8125rem]' : 'text-[0.8125rem]',
		fill && 'flex w-full',
		className
	)}
>
	{#each options as option, i (option.value)}
		{@const selected = option.value === value}
		<!-- With nothing selected (a custom range) the first segment takes the tab stop. -->
		{@const tabStop = selected || (!hasSelection && i === 0)}
		<button
			bind:this={buttons[i]}
			type="button"
			role="radio"
			aria-checked={selected}
			aria-label={option.description}
			tabindex={tabStop ? 0 : -1}
			class={cn(
				'flex items-center justify-center px-2 whitespace-nowrap transition-colors focus-visible:-outline-offset-4',
				fill ? 'min-w-0 flex-1' : 'min-w-12',
				selected ? 'bg-ink font-semibold text-on-ink' : 'text-ink hover:bg-raised'
			)}
			onclick={() => onChange(option.value)}
			onkeydown={(e) => onKeydown(e, i)}
		>
			{option.label}
		</button>
	{/each}
</div>
