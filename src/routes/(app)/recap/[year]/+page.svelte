<script lang="ts">
	import { afterNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import * as m from '$lib/paraglide/messages';
	import RecapNotice from '$lib/components/recap/RecapNotice.svelte';
	import RecapStory from '$lib/components/recap/RecapStory.svelte';
	import { goto } from '$lib/i18n';
	import { MIN_LOGGED_DAYS } from '$lib/recap/relevance';
	import { canShareImages, shareImage } from '$lib/recap/share-image';
	import { recapService, type LoadedRecap } from '$lib/services/recap-service.svelte';
	import { dismiss } from '$lib/stores/hints.svelte';

	const year = $derived(Number(page.params.year));
	let result = $state.raw<LoadedRecap | null>(null);
	let inApp = false;

	afterNavigate(({ from }) => {
		if (from) inApp = true;
	});

	const close = () => (inApp ? history.back() : void goto('/insights'));

	async function load() {
		result = null;
		result = await recapService.get(year);
		if (result.kind === 'ready' && !result.preview) dismiss(`recap-${year}`);
	}
	onMount(load);
</script>

<svelte:head>
	<title>{m.recap_story_label({ year })} – Bissbilanz</title>
</svelte:head>

{#if result?.kind === 'ready'}
	{@const { recap, shareItems, preview } = result}
	<RecapStory
		{recap}
		{shareItems}
		unfinished={preview}
		saveOnly={!canShareImages()}
		explainStill
		onclose={close}
		onshare={shareImage}
		onshareitems={(items) => {
			if (!preview) void recapService.saveShareItems(year, items);
		}}
	/>
{:else if result?.kind === 'missing'}
	<RecapNotice
		title={m.recap_missing_title()}
		body={m.recap_missing_body({ days: MIN_LOGGED_DAYS })}
		onclose={close}
	/>
{:else if result?.kind === 'failed'}
	<RecapNotice
		title={m.recap_failed_title()}
		body={m.recap_failed_body()}
		action={{ label: m.recap_retry(), run: load }}
		onclose={close}
	/>
{:else}
	<RecapNotice title={m.recap_loading()} onclose={close} />
{/if}
