<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { Button } from '$lib/components/ui/button/index.js';
	import ProviderIcon from '$lib/components/auth/ProviderIcon.svelte';
	import SettingsSubheader from '$lib/components/settings/SettingsSubheader.svelte';
	import Unlink from '@lucide/svelte/icons/unlink';
	import Plus from '@lucide/svelte/icons/plus';
	import { toast } from 'svelte-sonner';
	import * as m from '$lib/paraglide/messages';

	type Identity = {
		id: string;
		provider: string;
		email: string | null;
		createdAt: string | null;
	};

	const LINK_TOAST_ID = 'connected-accounts-link-outcome';

	let identities = $state<Identity[]>([]);
	let available = $state<string[]>([]);
	let loading = $state(true);

	const providerLabels: Record<string, () => string> = {
		infomaniak: m.provider_infomaniak,
		google: m.provider_google,
		apple: m.provider_apple
	};

	const label = (provider: string) => providerLabels[provider]?.() ?? provider;

	const unlinked = $derived(available.filter((p) => !identities.some((i) => i.provider === p)));
	const isLastIdentity = $derived(identities.length <= 1);

	async function load() {
		try {
			const response = await fetch('/api/auth/identities');
			if (!response.ok) return;
			const data = await response.json();
			identities = data.identities;
			available = data.available;
		} finally {
			loading = false;
		}
	}

	async function disconnect(identity: Identity) {
		const response = await fetch(`/api/auth/identities/${identity.id}`, { method: 'DELETE' });
		if (!response.ok) {
			toast.error(
				response.status === 409 ? m.connected_accounts_last_error() : m.connected_accounts_error()
			);
			return;
		}
		identities = identities.filter((i) => i.id !== identity.id);
		toast.success(m.connected_accounts_disconnected({ provider: label(identity.provider) }));
	}

	onMount(() => {
		// The link flow returns here from the provider with its outcome in the URL.
		const linked = page.url.searchParams.get('linked');
		const linkError = page.url.searchParams.get('link_error');
		// A stable id collapses repeats into one toast if the outcome is handled twice.
		if (linked)
			toast.success(m.connected_accounts_connected({ provider: label(linked) }), {
				id: LINK_TOAST_ID
			});
		if (linkError) toast.error(m.connected_accounts_conflict(), { id: LINK_TOAST_ID });
		// Drop the outcome params so a reload does not re-toast.
		if (linked || linkError) {
			goto(page.url.pathname, { replace: true, reset: false });
		}

		load();
	});
</script>

<SettingsSubheader
	title={m.connected_accounts()}
	description={m.connected_accounts_description()}
/>
{#if !loading}
	<ul class="flex flex-col">
		{#each identities as identity (identity.id)}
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
					disabled={isLastIdentity}
					aria-label={m.ledger_settings_disconnect_provider({ provider: label(identity.provider) })}
					title={isLastIdentity
						? m.connected_accounts_last_error()
						: m.ledger_settings_disconnect_provider({ provider: label(identity.provider) })}
					onclick={() => disconnect(identity)}
				>
					<Unlink class="size-[18px]" />
				</Button>
			</li>
		{/each}
		{#each unlinked as provider (provider)}
			<li class="flex min-h-12 items-center border-b border-hairline">
				<a
					href={`/api/auth/login?provider=${provider}&link=1`}
					class="-mx-2 flex min-w-0 flex-1 items-center gap-3 self-stretch rounded-md px-2 py-3 transition-colors hover:bg-raised"
				>
					<ProviderIcon {provider} class="size-5 shrink-0" />
					<span class="type-body min-w-0 flex-1 text-ink">
						{m.connected_accounts_connect({ provider: label(provider) })}
					</span>
					<Plus class="size-[22px] shrink-0 text-ledger-accent" strokeWidth={2.2} />
				</a>
			</li>
		{/each}
	</ul>
{/if}
