<script lang="ts">
	import { logout } from '$lib/stores/auth.svelte';
	import { getSyncState } from '$lib/stores/sync-state.svelte';
	import * as AlertDialog from '$lib/components/ui/alert-dialog/index.js';
	import { buttonVariants } from '$lib/components/ui/button/index.js';
	import { cn } from '$lib/utils';
	import * as m from '$lib/paraglide/messages';

	type Props = { class?: string };

	let { class: className }: Props = $props();

	const sync = getSyncState();

	let confirmOpen = $state(false);
	let resolveConfirm: ((proceed: boolean) => void) | null = null;

	// logout() asks before discarding changes that have not synced yet.
	function confirmDiscard(): Promise<boolean> {
		confirmOpen = true;
		return new Promise((resolve) => {
			resolveConfirm = resolve;
		});
	}

	function settle(proceed: boolean) {
		confirmOpen = false;
		resolveConfirm?.(proceed);
		resolveConfirm = null;
	}

	// The dialog can also close via outside click/Escape: settle as cancelled.
	$effect(() => {
		if (!confirmOpen && resolveConfirm) settle(false);
	});
</script>

<button
	type="button"
	class={cn(
		'type-label inline-flex h-9 items-center rounded-md text-ink-secondary transition-colors hover:text-ink',
		className
	)}
	onclick={() => logout(confirmDiscard)}
>
	{m.ledger_sign_out()}
</button>

<AlertDialog.Root bind:open={confirmOpen}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title class="text-left">{m.auth_logout_confirm_title()}</AlertDialog.Title>
			<AlertDialog.Description>
				{m.auth_logout_confirm_desc({ count: sync.pendingCount })}
			</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel onclick={() => settle(false)}>{m.cancel()}</AlertDialog.Cancel>
			<AlertDialog.Action
				class={buttonVariants({ variant: 'destructive' })}
				onclick={(e) => {
					e.preventDefault();
					settle(true);
				}}
			>
				{m.auth_logout_confirm_action()}
			</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
