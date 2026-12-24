<script lang="ts">
	import { onMount } from 'svelte';
	import * as m from '$lib/paraglide/messages';
	import AppMark from '$lib/components/ledger/AppMark.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import { announcedRecapYear } from '$lib/recap/availability';
	import { recapService } from '$lib/services/recap-service.svelte';
	import { dismiss, isDismissed } from '$lib/stores/hints.svelte';
	import { today } from '$lib/utils/dates';

	const year = announcedRecapYear(today());
	const id = `recap-${year}`;
	let available = $state(false);

	onMount(async () => {
		if (year === null || isDismissed(id)) return;
		const recaps = await recapService.list();
		available = recaps.some((recap) => recap.year === year && !recap.preview);
	});
</script>

{#if available && year !== null && !isDismissed(id)}
	<aside
		class="flex flex-col gap-4 rounded-xl bg-recap-blue p-5 text-recap-paper sm:flex-row sm:items-center"
		aria-label={m.recap_title()}
	>
		<AppMark width={44} class="shrink-0" />
		<div class="min-w-0 flex-1">
			<p class="type-title">{m.recap_banner_title({ year })}</p>
			<p class="type-body-dense mt-1 opacity-85">{m.recap_banner_body()}</p>
		</div>
		<div class="flex items-center gap-2">
			<Button href="/recap/{year}" class="bg-recap-paper text-recap-ink hover:bg-recap-paper/90">
				{m.recap_banner_action()}
			</Button>
			<Button
				variant="ghost"
				class="text-recap-paper hover:bg-recap-paper/15 hover:text-recap-paper"
				onclick={() => dismiss(id)}
			>
				{m.recap_banner_dismiss()}
			</Button>
		</div>
	</aside>
{/if}
