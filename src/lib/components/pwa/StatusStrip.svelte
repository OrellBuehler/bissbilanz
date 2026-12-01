<script lang="ts">
	import { cn } from '$lib/utils';
	import type { Component, Snippet } from 'svelte';

	type Props = {
		/** Colours the icon only; the text stays ink so it keeps its contrast. */
		tone?: 'ink' | 'secondary' | 'warning' | 'destructive';
		icon?: Component<{ class?: string; strokeWidth?: number }>;
		/** Spins the icon (a sync in progress). */
		spin?: boolean;
		actions?: Snippet;
		children: Snippet;
		class?: string;
		role?: 'status' | 'alert';
	};

	let {
		tone = 'ink',
		icon: Icon,
		spin = false,
		actions,
		children,
		class: className,
		role = 'status'
	}: Props = $props();

	const iconTone = $derived(
		{
			ink: 'text-ink',
			secondary: 'text-ink-secondary',
			warning: 'text-warning',
			destructive: 'text-destructive'
		}[tone]
	);
</script>

<!-- A calm status line under the top of the screen: ground, hairline, a coloured glyph. -->
<div {role} class={cn('border-b border-hairline bg-ground', className)}>
	<div
		class="mx-auto flex min-h-10 w-full max-w-[1120px] items-center gap-2.5 px-6 py-1.5 md:px-10"
	>
		{#if Icon}
			<Icon class={cn('size-4 shrink-0', iconTone, spin && 'animate-spin')} strokeWidth={2} />
		{/if}
		<p class="type-label min-w-0 flex-1 text-ink">{@render children()}</p>
		{#if actions}
			<div class="-mr-2 flex shrink-0 items-center">{@render actions()}</div>
		{/if}
	</div>
</div>
