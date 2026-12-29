<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { goto } from '$lib/i18n';
	import { Button } from '$lib/components/ui/button/index.js';
	import ProviderIcon from '$lib/components/auth/ProviderIcon.svelte';
	import LedgerSection from '$lib/components/ledger/LedgerSection.svelte';
	import SettingRow from '$lib/components/ledger/SettingRow.svelte';
	import Unlink from '@lucide/svelte/icons/unlink';
	import Plus from '@lucide/svelte/icons/plus';
	import { toast } from 'svelte-sonner';
	import { failureMessage } from '$lib/sign-in/messages';
	import * as m from '$lib/paraglide/messages';
	import MergeAccounts from './MergeAccounts.svelte';
	import { providerLabel as label } from './providers';
	import type { Identity, SecuritySettings } from './security.svelte';

	let { security }: { security: SecuritySettings } = $props();

	const LINK_TOAST_ID = 'connected-accounts-link-outcome';

	const identities = $derived(security.identities.filter(({ provider }) => provider !== 'local'));
	const unlinked = $derived(
		security.available.filter((p) => !identities.some((i) => i.provider === p))
	);

	async function connect(provider: string) {
		if (!(await security.confirm())) return;
		window.location.href = `/api/auth/login?provider=${encodeURIComponent(provider)}&link=1`;
	}

	async function disconnect(identity: Identity) {
		const result = await security.change('DELETE', `identities/${identity.id}`);
		if (result.ok) {
			toast.success(m.connected_accounts_disconnected({ provider: label(identity.provider) }));
		} else {
			const message = failureMessage(result.failure);
			if (message) toast.error(message);
		}
		await security.load();
	}

	const LINK_ERRORS: Record<string, () => string> = {
		confirmation_required: m.signin_error_confirmation_required,
		already_linked: m.signin_merge_same
	};

	// The link flow returns here from the provider with its outcome in the URL.
	const outcome = page.url.searchParams;
	const linked = outcome.get('linked');
	const linkError = outcome.get('link_error');
	const foundSecondAccount = outcome.has('merge');
	const merged = outcome.has('merged');

	onMount(() => {
		// A stable id collapses repeats into one toast if the outcome is handled twice.
		const once = { id: LINK_TOAST_ID };
		if (linked) toast.success(m.connected_accounts_connected({ provider: label(linked) }), once);
		if (merged) toast.success(m.signin_merge_done(), once);
		if (linkError) toast.error((LINK_ERRORS[linkError] ?? m.connected_accounts_error)(), once);
		// Drop the outcome params so a reload does not re-toast.
		if (linked || linkError || foundSecondAccount || merged) {
			void goto(page.url.pathname, { replace: true, reset: false });
		}
	});
</script>

{#if identities.length > 0 || unlinked.length > 0}
	<LedgerSection title={m.connected_accounts()} id="security-providers">
		<p class="type-label pt-2.5 pb-1 text-ink-secondary">{m.connected_accounts_description()}</p>
		<ul class="flex flex-col">
			{#each identities as identity (identity.id)}
				{@const removable = security.canRemove(identity)}
				{@const action = m.ledger_settings_disconnect_provider({
					provider: label(identity.provider)
				})}
				<li class="flex min-h-12 items-center gap-3 border-b border-hairline py-2">
					<ProviderIcon provider={identity.provider} class="size-5 shrink-0" />
					<div class="flex min-w-0 flex-1 flex-col gap-0.5">
						<p class="type-body text-ink">{label(identity.provider)}</p>
						{#if identity.email}
							<p class="type-label break-all text-ink-secondary">{identity.email}</p>
						{/if}
					</div>
					<Button
						variant="ghost"
						size="icon"
						class="-mr-2.5 text-ink-secondary hover:text-destructive"
						disabled={!removable}
						aria-label={action}
						title={removable ? action : m.connected_accounts_last_error()}
						onclick={() => disconnect(identity)}
					>
						<Unlink class="size-[18px]" />
					</Button>
				</li>
			{/each}
		</ul>
		{#each unlinked as provider (provider)}
			<SettingRow
				label={m.connected_accounts_connect({ provider: label(provider) })}
				icon={Plus}
				onclick={() => connect(provider)}
			>
				{#snippet leading()}
					<ProviderIcon {provider} class="size-5 shrink-0" />
				{/snippet}
			</SettingRow>
		{/each}
		{#if security.available.length > 0}
			<MergeAccounts {security} returned={foundSecondAccount} {connect} />
		{/if}
	</LedgerSection>
{/if}
