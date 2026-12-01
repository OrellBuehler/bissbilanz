<script lang="ts">
	import Plus from '@lucide/svelte/icons/plus';
	import ChartLine from '@lucide/svelte/icons/chart-line';
	import ScreenHeader from '$lib/components/ledger/ScreenHeader.svelte';
	import HeaderAction from '$lib/components/ledger/HeaderAction.svelte';
	import SleepTabContent from '$lib/components/sleep/SleepTabContent.svelte';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import { sleepService } from '$lib/services/sleep-service.svelte';
	import { computeSleepStats } from '$lib/utils/sleep-stats';
	import { headerDayLabel } from '$lib/utils/ledger-dates';
	import * as m from '$lib/paraglide/messages';
	import type { DexieSleepEntry } from '$lib/db/types';

	const live = useLiveQuery(() => sleepService.entries(), [] as DexieSleepEntry[]);
	const lastNight = $derived(computeSleepStats(live.value).lastNight);
	let logOpen = $state(false);
</script>

<svelte:head>
	<title>{m.sleep_page_title()}</title>
</svelte:head>

<div class="flex flex-col gap-6">
	<ScreenHeader
		title={m.nav_sleep()}
		eyebrow={lastNight
			? `${m.sleep_stats_last_night()} · ${headerDayLabel(lastNight.entryDate)}`
			: undefined}
	>
		{#snippet actions()}
			<HeaderAction
				label={m.sleep_log()}
				icon={Plus}
				tone="accent"
				onclick={() => (logOpen = true)}
			/>
			<HeaderAction label={m.insights_tab_sleep()} icon={ChartLine} href="/insights?tab=sleep" />
		{/snippet}
	</ScreenHeader>

	<SleepTabContent mode="page" bind:logOpen />
</div>
