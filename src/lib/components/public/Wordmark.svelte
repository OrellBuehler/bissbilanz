<script lang="ts">
	import AppMark from '$lib/components/ledger/AppMark.svelte';
	import { cn } from '$lib/utils';
	import * as m from '$lib/paraglide/messages';

	type Props = {
		/** Mark width in px; the name scales with it. */
		size?: 'default' | 'large';
		href?: string;
		class?: string;
	};

	let { size = 'default', href, class: className }: Props = $props();
</script>

{#snippet content()}
	<AppMark width={size === 'large' ? 40 : 26} />
	<span
		class={cn(
			'font-semibold tracking-[-0.035em]',
			size === 'large' ? 'text-[1.75rem] leading-none' : 'text-[1.0625rem]'
		)}>{m.app_title()}</span
	>
{/snippet}

<!-- The logo mark with the name set in Geist. -->
{#if href}
	<a
		{href}
		class={cn(
			'inline-flex items-center rounded-md text-ink',
			size === 'large' ? 'gap-3.5' : 'gap-2.5',
			className
		)}
	>
		{@render content()}
	</a>
{:else}
	<span
		class={cn(
			'inline-flex items-center text-ink',
			size === 'large' ? 'gap-3.5' : 'gap-2.5',
			className
		)}
	>
		{@render content()}
	</span>
{/if}
