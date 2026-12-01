<script lang="ts">
	import { cn } from '$lib/utils';
	import type { Snippet } from 'svelte';
	import type { HTMLAttributes } from 'svelte/elements';

	type Props = HTMLAttributes<HTMLDivElement> & {
		/** Bleed 16px past the list edges, as in the mockups (default). */
		bleed?: boolean;
		children: Snippet;
	};

	let { bleed = true, children, class: className, ...rest }: Props = $props();
</script>

<!-- The one filled surface in Ledger: a raised block, radius 12. -->
<div
	class={cn(
		'flex flex-col gap-3.5 rounded-xl bg-raised px-4 pt-3.5 pb-4',
		bleed && '-mx-4',
		className
	)}
	{...rest}
>
	{@render children()}
</div>
