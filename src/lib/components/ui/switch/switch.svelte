<script lang="ts">
	import { Switch as SwitchPrimitive } from 'bits-ui';
	import { cn, type WithoutChildrenOrChild } from '$lib/utils.js';

	let {
		ref = $bindable(null),
		class: className,
		checked = $bindable(false),
		...restProps
	}: WithoutChildrenOrChild<SwitchPrimitive.RootProps> = $props();
</script>

<SwitchPrimitive.Root
	bind:ref
	bind:checked
	data-slot="switch"
	class={cn(
		'group/switch peer inline-flex h-[1.625rem] w-11 shrink-0 items-center rounded-full border-[1.5px] border-ink px-[3px] transition-colors data-[state=checked]:bg-ink data-[state=unchecked]:bg-ground disabled:cursor-not-allowed disabled:border-hairline data-[state=checked]:disabled:border-ink-tertiary data-[state=checked]:disabled:bg-ink-tertiary',
		className
	)}
	{...restProps}
>
	<SwitchPrimitive.Thumb
		data-slot="switch-thumb"
		class={cn(
			'pointer-events-none block size-[17px] rounded-full transition-transform data-[state=checked]:translate-x-[18px] data-[state=checked]:bg-on-ink data-[state=unchecked]:translate-x-0 data-[state=unchecked]:bg-ink group-data-[disabled]/switch:data-[state=unchecked]:bg-ink-tertiary'
		)}
	/>
</SwitchPrimitive.Root>
