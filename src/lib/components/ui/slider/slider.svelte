<script lang="ts">
	import { Slider as SliderPrimitive } from 'bits-ui';
	import { cn, type WithoutChildrenOrChild } from '$lib/utils.js';

	let {
		ref = $bindable(null),
		value = $bindable(),
		orientation = 'horizontal',
		class: className,
		id,
		...restProps
	}: WithoutChildrenOrChild<SliderPrimitive.RootProps> = $props();
</script>

<!--
Discriminated Unions + Destructing (required for bindable) do not
get along, so we shut typescript up by casting `value` to `never`.
-->
<SliderPrimitive.Root
	bind:ref
	bind:value={value as never}
	data-slot="slider"
	{orientation}
	class={cn(
		'relative flex w-full touch-none items-center select-none data-[disabled]:cursor-not-allowed data-[orientation=horizontal]:min-h-6 data-[orientation=vertical]:h-full data-[orientation=vertical]:min-h-44 data-[orientation=vertical]:w-auto data-[orientation=vertical]:min-w-6 data-[orientation=vertical]:flex-col',
		className
	)}
	{...restProps}
>
	{#snippet children({ thumbs })}
		<span
			data-orientation={orientation}
			data-slot="slider-track"
			class={cn(
				'relative grow overflow-hidden rounded-[2px] bg-hairline data-[orientation=horizontal]:h-1 data-[orientation=horizontal]:w-full data-[orientation=vertical]:h-full data-[orientation=vertical]:w-1'
			)}
		>
			<SliderPrimitive.Range
				data-slot="slider-range"
				class={cn(
					'absolute bg-ink data-[disabled]:bg-ink-tertiary data-[orientation=horizontal]:h-full data-[orientation=vertical]:w-full'
				)}
			/>
		</span>
		{#each thumbs as thumb (thumb)}
			<SliderPrimitive.Thumb
				data-slot="slider-thumb"
				index={thumb}
				id={thumbs.length === 1 ? id : undefined}
				class="block shrink-0 rounded-[1px] bg-ink after:absolute after:-inset-x-[11px] after:-inset-y-[3px] after:content-[''] data-[disabled]:pointer-events-none data-[disabled]:bg-ink-tertiary data-[orientation=horizontal]:h-[18px] data-[orientation=horizontal]:w-[3px] data-[orientation=vertical]:h-[3px] data-[orientation=vertical]:w-[18px] data-[orientation=vertical]:after:-inset-x-[3px] data-[orientation=vertical]:after:-inset-y-[11px]"
			/>
		{/each}
	{/snippet}
</SliderPrimitive.Root>
