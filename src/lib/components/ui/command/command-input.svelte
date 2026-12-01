<script lang="ts">
	import { Command as CommandPrimitive } from 'bits-ui';
	import SearchIcon from '@lucide/svelte/icons/search';
	import { cn } from '$lib/utils.js';

	let {
		ref = $bindable(null),
		class: className,
		value = $bindable(''),
		...restProps
	}: CommandPrimitive.InputProps = $props();
</script>

<div
	class="flex h-11 items-center gap-2 border-b-[1.5px] border-ink ps-3 pe-8"
	data-slot="command-input-wrapper"
>
	<SearchIcon class="size-4 shrink-0 text-ink-secondary" />
	<CommandPrimitive.Input
		data-slot="command-input"
		class={cn(
			'flex h-10 w-full bg-transparent py-3 text-base text-ink outline-hidden placeholder:text-ink-secondary disabled:cursor-not-allowed disabled:text-ink-tertiary',
			className
		)}
		bind:ref
		{...restProps}
		bind:value
	/>
</div>
