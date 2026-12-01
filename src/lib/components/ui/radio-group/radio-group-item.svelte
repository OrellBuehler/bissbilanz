<script lang="ts">
	import { RadioGroup as RadioGroupPrimitive } from 'bits-ui';
	import { cn, type WithoutChildrenOrChild } from '$lib/utils.js';

	let {
		ref = $bindable(null),
		class: className,
		...restProps
	}: WithoutChildrenOrChild<RadioGroupPrimitive.ItemProps> = $props();
</script>

<RadioGroupPrimitive.Item
	bind:ref
	data-slot="radio-group-item"
	class={cn(
		'group aspect-square size-5 shrink-0 rounded-full border-[1.5px] border-ink bg-ground transition-colors aria-invalid:border-destructive disabled:cursor-not-allowed disabled:border-hairline',
		className
	)}
	{...restProps}
>
	{#snippet children({ checked })}
		<div data-slot="radio-group-indicator" class="relative flex items-center justify-center">
			{#if checked}
				<span
					class="absolute start-1/2 top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-ink group-disabled:bg-ink-tertiary"
				></span>
			{/if}
		</div>
	{/snippet}
</RadioGroupPrimitive.Item>
