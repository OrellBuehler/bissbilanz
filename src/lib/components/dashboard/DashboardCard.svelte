<script lang="ts">
	import SectionHeader from '$lib/components/ledger/SectionHeader.svelte';
	import { cn } from '$lib/utils.js';
	import type { Snippet } from 'svelte';

	type Tone = 'neutral' | 'primary' | 'tertiary';

	type Props = {
		title: string;
		/** Ignored in Ledger (section headers are text only); kept for call sites. */
		Icon?: unknown;
		/** Ignored in Ledger; kept for call sites. */
		tone?: Tone;
		class?: string;
		contentClass?: string;
		headerRight?: Snippet;
		children: Snippet;
	};

	let {
		title,
		Icon: _Icon,
		tone: _tone,
		class: className,
		contentClass,
		headerRight,
		children
	}: Props = $props();
</script>

<!-- A dashboard widget is a Ledger group: an eyebrow on an ink rule, no card. -->
<section class={cn('flex flex-col', className)} aria-label={title}>
	<SectionHeader {title} trailing={headerRight} />
	<div class={cn('pt-3', contentClass)}>
		{@render children()}
	</div>
</section>
