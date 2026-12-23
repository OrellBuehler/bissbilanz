<script lang="ts">
	import { browser } from '$app/env';
	import { onMount } from 'svelte';
	import { getSyncState } from '$lib/stores/sync-state.svelte';
	import WifiOff from '@lucide/svelte/icons/wifi-off';
	import Loader2 from '@lucide/svelte/icons/loader-2';
	import StatusStrip from './StatusStrip.svelte';
	import * as m from '$lib/paraglide/messages';

	let online = $state(browser ? navigator.onLine : true);
	const sync = getSyncState();

	// Most passes find nothing to send or finish at once; a strip that comes and goes for them
	// would push the page down and back.
	const SHOW_SYNC_AFTER_MS = 1000;
	const sending = $derived(sync.isSyncing && sync.pendingCount > 0);
	let slowSync = $state(false);
	$effect(() => {
		if (!sending) return;
		const timer = setTimeout(() => (slowSync = true), SHOW_SYNC_AFTER_MS);
		return () => {
			clearTimeout(timer);
			slowSync = false;
		};
	});

	onMount(() => {
		const goOnline = () => (online = true);
		const goOffline = () => (online = false);
		window.addEventListener('online', goOnline);
		window.addEventListener('offline', goOffline);
		return () => {
			window.removeEventListener('online', goOnline);
			window.removeEventListener('offline', goOffline);
		};
	});
</script>

{#if !online}
	<StatusStrip icon={WifiOff} tone="warning">
		{m.pwa_offline()}
		{#if sync.pendingCount > 0}
			<span class="num text-ink-secondary">({sync.pendingCount})</span>
		{/if}
	</StatusStrip>
{:else if slowSync}
	<StatusStrip icon={Loader2} tone="secondary" spin>
		<span class="text-ink-secondary">{m.pwa_syncing()}</span>
	</StatusStrip>
{/if}
