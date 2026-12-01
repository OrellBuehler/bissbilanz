<script lang="ts">
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import * as m from '$lib/paraglide/messages';
	import NutriScoreBadge from './NutriScoreBadge.svelte';
	import NovaGroupBadge from './NovaGroupBadge.svelte';
	import AdditivesList from './AdditivesList.svelte';

	type Props = {
		nutriScore?: 'a' | 'b' | 'c' | 'd' | 'e' | null;
		novaGroup?: 1 | 2 | 3 | 4 | null;
		additives?: string[] | null;
		ingredientsText?: string | null;
	};

	let {
		nutriScore = null,
		novaGroup = null,
		additives = null,
		ingredientsText = null
	}: Props = $props();

	const hasData = $derived(nutriScore || novaGroup || (additives && additives.length > 0));
</script>

<!-- Quality facts as ledger rows; callers put them under a section header. -->
{#if hasData || ingredientsText}
	<div class="flex flex-col">
		{#if nutriScore}
			<LedgerRow label={m.quality_nutriscore()} density="default">
				{#snippet valueContent()}<NutriScoreBadge score={nutriScore} />{/snippet}
			</LedgerRow>
		{/if}
		{#if novaGroup}
			<LedgerRow label={m.quality_nova()} density="default">
				{#snippet valueContent()}<NovaGroupBadge group={novaGroup} />{/snippet}
			</LedgerRow>
		{/if}
		{#if additives && additives.length > 0}
			<div class="flex flex-col gap-2 border-b border-hairline py-2.5">
				<p class="type-body-dense text-ink">
					{m.quality_additives()} <span class="num text-ink-secondary">{additives.length}</span>
				</p>
				<AdditivesList {additives} />
			</div>
		{/if}
		{#if ingredientsText}
			<div class="flex flex-col gap-1 border-b border-hairline py-2.5">
				<p class="type-body-dense text-ink">{m.quality_ingredients()}</p>
				<p class="type-label text-ink-secondary">{ingredientsText}</p>
			</div>
		{/if}
	</div>
{/if}
