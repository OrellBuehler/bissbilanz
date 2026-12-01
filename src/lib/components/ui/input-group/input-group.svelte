<script lang="ts">
	import { cn, type WithElementRef } from '$lib/utils.js';
	import type { HTMLAttributes } from 'svelte/elements';

	let {
		ref = $bindable(null),
		class: className,
		children,
		...props
	}: WithElementRef<HTMLAttributes<HTMLDivElement>> = $props();
</script>

<div
	bind:this={ref}
	data-slot="input-group"
	role="group"
	class={cn(
		'group/input-group relative flex w-full items-center rounded-[10px] border-[1.5px] border-ink bg-ground transition-colors',
		'h-11 has-[>textarea]:h-auto',

		// Variants based on alignment.
		'has-[>[data-align=inline-start]]:[&>input]:ps-2',
		'has-[>[data-align=inline-end]]:[&>input]:pe-2',
		'has-[>[data-align=block-start]]:h-auto has-[>[data-align=block-start]]:flex-col has-[>[data-align=block-start]]:[&>input]:pb-3',
		'has-[>[data-align=block-end]]:h-auto has-[>[data-align=block-end]]:flex-col has-[>[data-align=block-end]]:[&>input]:pt-3',

		// Focus state.
		'has-[[data-slot=input-group-control]:focus-visible]:outline-2 has-[[data-slot=input-group-control]:focus-visible]:outline-offset-2 has-[[data-slot=input-group-control]:focus-visible]:outline-ring',

		// Error state.
		'has-[[data-slot][aria-invalid=true]]:border-destructive',

		className
	)}
	{...props}
>
	{@render children?.()}
</div>
