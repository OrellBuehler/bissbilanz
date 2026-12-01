<script lang="ts">
	import X from '@lucide/svelte/icons/x';
	import { cn } from '$lib/utils';
	import * as m from '$lib/paraglide/messages';
	import type { Component, Snippet } from 'svelte';
	import type { HTMLInputAttributes } from 'svelte/elements';

	type Props = Omit<HTMLInputAttributes, 'value'> & {
		value?: string | number | null;
		ref?: HTMLInputElement | null;
		/** Leading icon, e.g. Search. */
		icon?: Component<{ class?: string; strokeWidth?: number }>;
		/** Accessible name when there is no visible <label>. */
		label?: string;
		/** Trailing content inside the outline (a unit, a scan button). */
		trailing?: Snippet;
		/** Runs after a search field's clear button emptied it. */
		onclear?: () => void;
		class?: string;
		inputClass?: string;
	};

	let {
		value = $bindable(),
		ref = $bindable(null),
		icon: Icon,
		label,
		trailing,
		onclear,
		class: className,
		inputClass,
		type = 'text',
		...rest
	}: Props = $props();

	const isSearch = $derived(type === 'search');
	const hasValue = $derived(value !== undefined && value !== null && value !== '');

	const clear = () => {
		value = '';
		ref?.focus();
		onclear?.();
	};
</script>

<!-- A 48px field with a 1.5 ink outline and a leading icon; a search field brings its own clear button. -->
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
			// The browser's own clear button would sit beside ours.
			isSearch &&
				'[&::-webkit-search-cancel-button]:appearance-none [&::-webkit-search-decoration]:appearance-none',
			inputClass
		)}
		{...rest}
	/>
	{#if isSearch && hasValue}
		<button
			type="button"
			class="-mr-2 flex size-9 shrink-0 items-center justify-center rounded-md text-ink-secondary hover:text-ink"
			aria-label={m.ledger_clear_search()}
			onclick={clear}
		>
			<X class="size-4" />
		</button>
	{/if}
	{@render trailing?.()}
</label>
