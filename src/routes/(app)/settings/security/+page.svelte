<script lang="ts">
	import { onMount } from 'svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import * as m from '$lib/paraglide/messages';
	import ConfirmDialog from '$lib/components/auth/ConfirmDialog.svelte';
	import ConnectedAccounts from './ConnectedAccounts.svelte';
	import PasskeySection from './PasskeySection.svelte';
	import PasswordSection from './PasswordSection.svelte';
	import SecondFactorSection from './SecondFactorSection.svelte';
	import { SecuritySettings } from '$lib/sign-in/security.svelte';

	const security = new SecuritySettings();
	const status = $derived(security.status);

	onMount(() => {
		void security.load();
	});
</script>

<svelte:head>
	<title>{m.signin_security_row()}</title>
</svelte:head>

{#if status}
	<div class="flex max-w-2xl flex-col gap-8">
		<ConnectedAccounts {security} />
		{#if status.localAccounts || status.username}
			<PasswordSection {security} {status} />
		{/if}
		<PasskeySection {security} {status} />
		<SecondFactorSection {security} {status} />
	</div>
	<ConfirmDialog {security} />
{:else if security.failed}
	<div class="flex flex-col items-start gap-4">
		<p class="type-body text-ink-secondary">{m.signin_security_load_failed()}</p>
		<Button variant="outline" onclick={() => security.load()}>{m.signin_security_retry()}</Button>
	</div>
{/if}
