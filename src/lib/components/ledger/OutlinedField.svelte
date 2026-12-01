<script lang="ts">
	import { cn } from '$lib/utils';
	import type { Component, Snippet } from 'svelte';
	import type { HTMLInputAttributes } from 'svelte/elements';

	type Props = Omit<HTMLInputAttributes, 'value'> & {
		value?: string | number | null;
		ref?: HTMLInputElement | null;
		/** Leading icon, e.g. Search. */
		icon?: Component<{ class?: string; strokeWidth?: number }>;
		/** Accessible name when there is no visible <label>. */
		label?: string;
		/** Trailing content inside the outline (a clear button, a unit). */
		trailing?: Snippet;
		class?: string;
		inputClass?: string;
	};

	let {
		value = $bindable(),
		ref = $bindable(null),
		icon: Icon,
		label,
		trailing,
		class: className,
		inputClass,
		type = 'text',
		...rest
	}: Props = $props();
</script>

<!-- A 48px field with a 1.5 ink outline and a leading icon. -->
<label
	class={cn(
		'flex h-12 min-w-0 items-center gap-2.5 rounded-[10px] border-[1.5px] border-ink bg-ground px-3.5 text-ink focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring',
		className
	)}
>
	{#if Icon}
		<Icon class="size-[18px] shrink-0" strokeWidth={2} />
	{/if}
	<input
		bind:this={ref}
		bind:value
		{type}
		aria-label={label}
		class={cn(
			'min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-ink-secondary focus-visible:outline-none',
			inputClass
		)}
		{...rest}
	/>
	{@render trailing?.()}
</label>
