<script lang="ts">
	import { getSyncState, setFailedCount, dismissSyncError } from '$lib/stores/sync-state.svelte';
	import { retryFailed, discardFailed, countFailed } from '$lib/stores/offline-queue';
	import { syncQueue } from '$lib/stores/sync';
	import { outbox } from '$lib/outbox/outbox.svelte';
	import { login } from '$lib/stores/auth.svelte';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import StatusStrip from './StatusStrip.svelte';
	import NumText from '$lib/components/ledger/NumText.svelte';
	import * as m from '$lib/paraglide/messages';

	const sync = getSyncState();

	const actionBase =
		'type-label h-9 rounded-md px-2 font-semibold transition-colors hover:bg-raised';
	const actionClass = `${actionBase} text-ink`;

	async function retry() {
		await retryFailed();
		setFailedCount(await countFailed());
		await syncQueue();
	}

	async function discard() {
		await discardFailed();
		setFailedCount(0);
	}
</script>

{#if sync.authRequired}
	<StatusStrip icon={TriangleAlert} tone="destructive" role="alert">
		<NumText text={m.sync_auth_required({ count: sync.pendingCount + outbox.items.length })} />
		{#snippet actions()}
			<button type="button" class={actionClass} onclick={() => login()}>
				{m.auth_login()}
			</button>
		{/snippet}
	</StatusStrip>
{/if}

{#if sync.failedCount > 0}
	<StatusStrip icon={TriangleAlert} tone="destructive" role="alert">
		<NumText text={m.sync_failed_banner({ count: sync.failedCount })} />
		{#snippet actions()}
			<button type="button" class={actionClass} onclick={retry}>
				{m.sync_failed_retry()}
			</button>
			<button type="button" class="{actionBase} text-destructive" onclick={discard}>
				{m.sync_failed_discard()}
			</button>
		{/snippet}
	</StatusStrip>
{/if}

{#each sync.errors as error (error)}
	<StatusStrip icon={TriangleAlert} tone="warning">
		<span class="line-clamp-2">{error}</span>
		{#snippet actions()}
			<button type="button" class={actionClass} onclick={() => dismissSyncError(error)}>
				{m.sync_conflict_dismiss()}
			</button>
		{/snippet}
	</StatusStrip>
{/each}
