<script lang="ts">
	import { cn } from '$lib/utils';
	import SectionHeader, { type SectionStatusTone } from './SectionHeader.svelte';
	import type { Snippet } from 'svelte';

	type Props = {
		title: string;
		total?: string | number;
		status?: string;
		statusTone?: SectionStatusTone;
		level?: 2 | 3 | 4;
		trailing?: Snippet;
		/** Space between the header rule and the content (0 for rows that start at the rule). */
		gap?: 'none' | 'tight' | 'loose';
		id?: string;
		class?: string;
		children: Snippet;
	};

	let {
		title,
		total,
		status,
		statusTone,
		level,
		trailing,
		gap = 'none',
		id,
		class: className,
		children
	}: Props = $props();

	const headingId = $derived(id ? `${id}-heading` : undefined);
</script>

<!-- A Ledger group: section header on an ink rule, then ledger rows. No card. -->
<section
	{id}
	aria-labelledby={headingId}
	class={cn('flex flex-col', gap === 'tight' && 'gap-2.5', gap === 'loose' && 'gap-4', className)}
>
	<SectionHeader {title} {total} {status} {statusTone} {level} {trailing} id={headingId} />
	{@render children()}
</section>
