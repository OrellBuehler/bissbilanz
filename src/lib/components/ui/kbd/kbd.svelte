<script lang="ts">
	import { cn, type WithElementRef } from '$lib/utils.js';
	import type { HTMLAttributes } from 'svelte/elements';

	let {
		ref = $bindable(null),
		class: className,
		children,
		...restProps
	}: WithElementRef<HTMLAttributes<HTMLElement>> = $props();
</script>

<kbd
	bind:this={ref}
	data-slot="kbd"
	class={cn(
		'num pointer-events-none inline-flex h-5 w-fit min-w-5 items-center justify-center gap-1 rounded-md bg-raised px-1 text-xs font-medium text-ink-secondary select-none',
		"[&_svg:not([class*='size-'])]:size-3",
		'[[data-slot=tooltip-content]_&]:bg-on-ink/20 [[data-slot=tooltip-content]_&]:text-on-ink',
		className
	)}
	{...restProps}
>
	{@render children?.()}
</kbd>
