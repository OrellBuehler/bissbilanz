<script lang="ts">
	import { Checkbox as CheckboxPrimitive } from 'bits-ui';
	import CheckIcon from '@lucide/svelte/icons/check';
	import MinusIcon from '@lucide/svelte/icons/minus';
	import { cn, type WithoutChildrenOrChild } from '$lib/utils.js';

	let {
		ref = $bindable(null),
		checked = $bindable(false),
		indeterminate = $bindable(false),
		class: className,
		...restProps
	}: WithoutChildrenOrChild<CheckboxPrimitive.RootProps> = $props();
</script>

<CheckboxPrimitive.Root
	bind:ref
	data-slot="checkbox"
	class={cn(
		'peer flex size-5 shrink-0 items-center justify-center rounded-[4px] border-[1.5px] border-ink-secondary bg-ground text-on-ink transition-colors data-[state=checked]:border-ink data-[state=checked]:bg-ink data-[state=indeterminate]:border-ink data-[state=indeterminate]:bg-ink aria-invalid:border-destructive disabled:cursor-not-allowed disabled:border-hairline data-[state=checked]:disabled:border-ink-tertiary data-[state=checked]:disabled:bg-ink-tertiary data-[state=indeterminate]:disabled:border-ink-tertiary data-[state=indeterminate]:disabled:bg-ink-tertiary',
		className
	)}
	bind:checked
	bind:indeterminate
	{...restProps}
>
	{#snippet children({ checked, indeterminate })}
		<div data-slot="checkbox-indicator" class="text-current transition-none">
			{#if checked}
				<CheckIcon class="size-3.5" strokeWidth={3} />
			{:else if indeterminate}
				<MinusIcon class="size-3.5" strokeWidth={3} />
			{/if}
		</div>
	{/snippet}
</CheckboxPrimitive.Root>
