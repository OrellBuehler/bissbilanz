<script lang="ts">
	import { cn } from '$lib/utils';
	import type { Snippet } from 'svelte';

	type Props = {
		/**
		 * `page`: sticks to the bottom of a screen; on a phone the shell hides the
		 * tab bar while it is on screen, as the mobile apps do on detail screens.
		 * `sheet`: the footer of a dialog or bottom sheet.
		 */
		placement?: 'page' | 'sheet';
		children: Snippet;
		class?: string;
	};

	let { placement = 'page', children, class: className }: Props = $props();
</script>

<!--
	Ground colour, hairline top border, 14/24 padding: a stepper + primary button.
	On a wide page the pair sits at the right edge at a readable width instead
	of a button stretched across the monitor.
-->
<div
	data-page-action-bar={placement === 'page' ? '' : undefined}
	class={cn(
		'flex items-center gap-2.5 border-t border-hairline bg-ground px-6 pt-3.5',
		placement === 'page'
			? 'sticky bottom-0 z-20 -mx-6 pb-[calc(14px+env(safe-area-inset-bottom))] md:mx-0 md:justify-end md:rounded-none md:px-0 md:pb-6 md:[&>button:last-child]:max-w-80'
			: 'shrink-0 pb-[calc(14px+env(safe-area-inset-bottom))] md:pb-6',
		className
	)}
>
	{@render children()}
</div>
