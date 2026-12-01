<script lang="ts">
	import SectionHeader, {
		type SectionStatusTone
	} from '$lib/components/ledger/SectionHeader.svelte';
	import { cn } from '$lib/utils.js';
	import type { Snippet } from 'svelte';

	type Tone = 'neutral' | 'primary' | 'tertiary';

	type Props = {
		title: string;
		/** Ignored in Ledger (section headers are text only); kept for call sites. */
		Icon?: unknown;
		/** Ignored in Ledger; kept for call sites. */
		tone?: Tone;
		/** A mono total on the header's right. */
		total?: string | number;
		/** A short status on the header's right ("Personal best"). */
		status?: string;
		statusTone?: SectionStatusTone;
		class?: string;
		contentClass?: string;
		/** Header actions (SectionAction); text goes in `total` or `status`. */
		headerRight?: Snippet;
		children: Snippet;
	};

	let {
		title,
		Icon: _Icon,
		tone: _tone,
		total,
		status,
		statusTone,
		class: className,
		contentClass,
		headerRight,
		children
	}: Props = $props();
</script>

<!-- A dashboard widget is a Ledger group: an eyebrow on an ink rule, no card. -->
<section class={cn('flex flex-col', className)} aria-label={title}>
	<SectionHeader {title} {total} {status} {statusTone} trailing={headerRight} />
	<div class={cn('pt-3', contentClass)}>
		{@render children()}
	</div>
</section>
