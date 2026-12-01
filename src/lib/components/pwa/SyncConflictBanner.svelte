<script lang="ts">
	import { getSyncState, clearSyncConflicts } from '$lib/stores/sync-state.svelte';
	import Info from '@lucide/svelte/icons/info';
	import StatusStrip from './StatusStrip.svelte';
	import NumText from '$lib/components/ledger/NumText.svelte';
	import * as m from '$lib/paraglide/messages';

	const sync = getSyncState();
</script>

{#if sync.conflicts.length > 0}
	<StatusStrip icon={Info} tone="secondary">
		<span class="line-clamp-2">
			<NumText text={m.sync_conflict_banner({ count: sync.conflicts.length })} /> — {sync
				.conflicts[0]}
		</span>
		{#snippet actions()}
			<button
				type="button"
				class="type-label h-9 rounded-md px-2 font-semibold text-ink transition-colors hover:bg-raised"
				onclick={clearSyncConflicts}
			>
				{m.sync_conflict_dismiss()}
			</button>
		{/snippet}
	</StatusStrip>
{/if}
