<script lang="ts">
	import { cn, type WithElementRef, type WithoutChildren } from '$lib/utils.js';
	import type { HTMLTextareaAttributes } from 'svelte/elements';

	let {
		ref = $bindable(null),
		value = $bindable(),
		class: className,
		'data-slot': dataSlot = 'textarea',
		...restProps
	}: WithoutChildren<WithElementRef<HTMLTextareaAttributes>> = $props();
</script>

<textarea
	bind:this={ref}
	data-slot={dataSlot}
	class={cn(
		'border-ink placeholder:text-ink-secondary aria-invalid:border-destructive flex field-sizing-content min-h-20 w-full rounded-[10px] border-[1.5px] bg-ground px-3.5 py-2.5 text-base text-ink disabled:cursor-not-allowed disabled:border-hairline disabled:text-ink-tertiary',
		className
	)}
	bind:value
	{...restProps}></textarea>
