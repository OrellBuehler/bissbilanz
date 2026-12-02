<script lang="ts">
	import { cn, type WithElementRef } from '$lib/utils.js';
	import type { HTMLAttributes } from 'svelte/elements';

	let {
		ref = $bindable(null),
		class: className,
		children,
		...restProps
	}: WithElementRef<HTMLAttributes<HTMLDivElement>> = $props();
</script>

<div
	bind:this={ref}
	data-slot="card-header"
	data-section-header
	class={cn(
		'@container/card-header grid auto-rows-min grid-rows-[auto_auto] items-end gap-x-3 gap-y-1 border-b-[1.5px] border-rule pb-2 has-data-[slot=card-action]:grid-cols-[1fr_auto]',
		className
	)}
	{...restProps}
>
	{@render children?.()}
</div>
