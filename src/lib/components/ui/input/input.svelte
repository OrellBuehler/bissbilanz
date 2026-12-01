<script lang="ts">
	import type { HTMLInputAttributes, HTMLInputTypeAttribute } from 'svelte/elements';
	import { cn, type WithElementRef } from '$lib/utils.js';

	type InputType = Exclude<HTMLInputTypeAttribute, 'file'>;

	type Props = WithElementRef<
		Omit<HTMLInputAttributes, 'type'> &
			({ type: 'file'; files?: FileList } | { type?: InputType; files?: undefined })
	>;

	let {
		ref = $bindable(null),
		value = $bindable(),
		type,
		files = $bindable(),
		class: className,
		'data-slot': dataSlot = 'input',
		...restProps
	}: Props = $props();
</script>

{#if type === 'file'}
	<input
		bind:this={ref}
		data-slot={dataSlot}
		class={cn(
			'border-ink placeholder:text-ink-secondary flex h-11 w-full min-w-0 rounded-[10px] border-[1.5px] bg-ground px-3 pt-2 text-sm text-ink disabled:cursor-not-allowed disabled:border-hairline disabled:text-ink-tertiary file:mr-3 file:border-0 file:bg-transparent file:text-sm file:font-semibold file:text-ink',
			'aria-invalid:border-destructive',
			className
		)}
		type="file"
		bind:files
		bind:value
		{...restProps}
	/>
{:else}
	<input
		bind:this={ref}
		data-slot={dataSlot}
		class={cn(
			'border-ink placeholder:text-ink-secondary flex h-11 w-full min-w-0 rounded-[10px] border-[1.5px] bg-ground px-3.5 text-base text-ink disabled:cursor-not-allowed disabled:border-hairline disabled:text-ink-tertiary',
			'aria-invalid:border-destructive',
			className
		)}
		{type}
		bind:value
		{...restProps}
	/>
{/if}
