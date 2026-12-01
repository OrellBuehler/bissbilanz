<script lang="ts">
	import { cn, type WithElementRef } from '$lib/utils.js';
	import type { HTMLSelectAttributes } from 'svelte/elements';
	import ChevronDownIcon from '@lucide/svelte/icons/chevron-down';

	let {
		ref = $bindable(null),
		value = $bindable(),
		class: className,
		children,
		...restProps
	}: WithElementRef<HTMLSelectAttributes> = $props();
</script>

<div class="group/native-select relative w-fit" data-slot="native-select-wrapper">
	<select
		bind:value
		bind:this={ref}
		data-slot="native-select"
		class={cn(
			'h-11 w-full min-w-0 appearance-none rounded-[10px] border-[1.5px] border-ink bg-ground px-3.5 pe-10 text-sm text-ink transition-colors disabled:pointer-events-none disabled:cursor-not-allowed disabled:border-hairline disabled:text-ink-tertiary',
			'aria-invalid:border-destructive',
			className
		)}
		{...restProps}
	>
		{@render children?.()}
	</select>
	<ChevronDownIcon
		class="pointer-events-none absolute end-3.5 top-1/2 size-4 -translate-y-1/2 text-ink-secondary select-none group-has-[select:disabled]/native-select:text-ink-tertiary"
		aria-hidden="true"
		data-slot="native-select-icon"
	/>
</div>
