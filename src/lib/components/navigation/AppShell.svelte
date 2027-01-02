<script lang="ts">
	import { page } from '$app/state';
	import LedgerRail from './LedgerRail.svelte';
	import LedgerTabBar from './LedgerTabBar.svelte';
	import FallbackTopBar from './FallbackTopBar.svelte';
	import MoreSheet from './MoreSheet.svelte';
	import LogFoodSheet from '$lib/components/entries/LogFoodSheet.svelte';
	import OfflineIndicator from '$lib/components/pwa/OfflineIndicator.svelte';
	import SyncErrorBanner from '$lib/components/pwa/SyncErrorBanner.svelte';
	import SyncConflictBanner from '$lib/components/pwa/SyncConflictBanner.svelte';
	import { openLogFood } from '$lib/stores/log-food.svelte';
	import { deLocalizeHref } from '$lib/paraglide/runtime';
	import * as m from '$lib/paraglide/messages';
	import type { Snippet } from 'svelte';

	let { children }: { children: Snippet } = $props();

	let moreOpen = $state(false);

	// "+" logs to the day Today is showing; anywhere else it logs to today.
	const logFoodFromShell = () => {
		const onToday = deLocalizeHref(page.url.pathname) === '/home';
		openLogFood({ date: onToday ? page.url.searchParams.get('date') : null });
	};

	/** What the strips above a page take from a screen that fills the window. */
	let stripsHeight = $state(0);
</script>

<!--
	Ledger shell. Phone: content column + the tab bar with the round "+".
	Desktop (md+): a text-only rail on the left, content in a readable column; a screen
	marked data-page-wide (the chat) gets everything beside the rail, without padding, from lg on.
	`children` renders once for both widths so page effects run once.
-->
<a
	href="#main"
	class="fixed top-3 -left-[9999px] z-[60] rounded-[10px] bg-ink px-4 py-2 text-sm font-semibold text-on-ink focus:left-3"
>
	{m.ledger_skip_to_content()}
</a>
<div class="min-h-dvh bg-ground md:flex" style:--strips-height="{stripsHeight}px">
	<LedgerRail onLogFood={logFoodFromShell} />
	<div class="flex min-w-0 flex-1 flex-col">
		<FallbackTopBar />
		<div bind:clientHeight={stripsHeight}>
			<OfflineIndicator />
			<SyncErrorBanner />
			<SyncConflictBanner />
		</div>
		<main
			id="main"
			tabindex="-1"
			class="mx-auto w-full max-w-[1120px] flex-1 px-6 pt-5 pb-[calc(6rem+env(safe-area-inset-bottom))] outline-none md:px-10 md:pt-8 md:pb-16 [body:has([data-page-action-bar])_&]:pb-0 md:[body:has([data-page-action-bar])_&]:pb-0 [body:has([data-page-header])_&]:pt-7 lg:[body:has([data-page-wide])_&]:max-w-none lg:[body:has([data-page-wide])_&]:p-0"
		>
			{@render children()}
		</main>
	</div>
</div>
<LedgerTabBar onLogFood={logFoodFromShell} onMore={() => (moreOpen = true)} {moreOpen} />
<MoreSheet bind:open={moreOpen} />
<LogFoodSheet />
