<script lang="ts">
	import { onMount } from 'svelte';
	import * as m from '$lib/paraglide/messages';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import LedgerSection from '$lib/components/ledger/LedgerSection.svelte';
	import { recapService, type RecapSummary } from '$lib/services/recap-service.svelte';

	let { class: className }: { class?: string } = $props();
	let recaps = $state.raw<RecapSummary[]>([]);

	onMount(async () => {
		recaps = await recapService.list();
	});
</script>

{#if recaps.length > 0}
	<LedgerSection title={m.recap_section_title()} class={className}>
		{#each recaps as recap (recap.year)}
			<LedgerRow
				href="/recap/{recap.year}"
				labelSize="body"
				density="comfortable"
				ariaLabel={m.recap_story_label({ year: recap.year })}
				value={recap.preview ? m.recap_section_preview() : m.recap_banner_action()}
				valueFont="text"
				chevron
			>
				{#snippet labelContent()}<span class="num">{recap.year}</span>{/snippet}
			</LedgerRow>
		{/each}
	</LedgerSection>
{/if}
