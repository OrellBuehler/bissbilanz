<script lang="ts">
	import SectionHeader from '$lib/components/ledger/SectionHeader.svelte';
	import * as m from '$lib/paraglide/messages';

	let { title }: { title: string } = $props();
</script>

<section class="flex min-w-0 flex-col gap-2.5" aria-label={title}>
	<SectionHeader {title} level={3} />
	<p class="type-body-dense text-ink-secondary">{m.insights_card_unavailable()}</p>
</section>
