<script lang="ts">
	import { toast } from 'svelte-sonner';
	import PasswordField from '$lib/components/auth/PasswordField.svelte';
	import UsernameField from '$lib/components/auth/UsernameField.svelte';
	import LedgerSection from '$lib/components/ledger/LedgerSection.svelte';
	import SettingRow from '$lib/components/ledger/SettingRow.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import { ResponsiveModal } from '$lib/components/ui/responsive-modal/index.js';
	import { authRequest } from '$lib/sign-in/client';
	import { failureMessage } from '$lib/sign-in/messages';
	import Plus from '@lucide/svelte/icons/plus';
	import * as m from '$lib/paraglide/messages';
	import RemoveDialog from './RemoveDialog.svelte';
	import type { SecuritySettings, SecurityStatus } from '$lib/sign-in/security.svelte';

	let { security, status }: { security: SecuritySettings; status: SecurityStatus } = $props();

	let editing = $state(false);
	let removing = $state(false);
	let username = $state('');
	let password = $state('');
	let busy = $state(false);
	let problem = $state<string | null>(null);

	const identity = $derived(security.identities.find(({ provider }) => provider === 'local'));

	async function edit() {
		if (!(await security.confirm())) return;
		username = '';
		password = '';
		problem = null;
		editing = true;
	}

	async function save(event: SubmitEvent) {
		event.preventDefault();
		if (busy) return;
		busy = true;
		problem = null;
		const result = await authRequest(
			'PUT',
			'security/password',
			status.username ? { password } : { username, password }
		);
		busy = false;
		if (!result.ok) {
			problem = failureMessage(result.failure);
			return;
		}
		editing = false;
		toast.success(m.signin_password_saved());
		await security.load();
	}

	async function remove() {
		if (!identity) return;
		const result = await security.change('DELETE', `identities/${identity.id}`);
		if (result.ok) toast.success(m.signin_password_removed());
		else {
			const message = failureMessage(result.failure);
			if (message) toast.error(message);
		}
		await security.load();
	}
</script>

<LedgerSection title={m.signin_password()} id="security-password">
	{#if status.username}
		<SettingRow label={m.signin_username()} value={status.username} />
		{#if status.localAccounts}
			<SettingRow label={m.signin_password_change()} onclick={edit} />
		{:else}
			<p class="type-label py-2.5 text-ink-secondary">{m.signin_password_off()}</p>
		{/if}
		{#if identity && security.canRemove(identity)}
			<SettingRow
				label={m.signin_password_remove()}
				tone="destructive"
				onclick={() => (removing = true)}
			/>
		{/if}
	{:else}
		<p class="type-label pt-2.5 pb-1 text-ink-secondary">{m.signin_password_none()}</p>
		<SettingRow label={m.signin_password_add()} tone="accent" icon={Plus} onclick={edit} />
	{/if}
</LedgerSection>

<ResponsiveModal
	bind:open={editing}
	title={status.username ? m.signin_password_change() : m.signin_password_add()}
	description={status.username ? m.signin_password_change_text() : undefined}
	width="narrow"
>
	<form id="password-form" class="flex flex-col gap-4 pt-2" onsubmit={save}>
		{#if problem}
			<p role="alert" class="type-body-dense text-destructive">{problem}</p>
		{/if}
		{#if status.username}
			<input
				type="text"
				name="username"
				autocomplete="username"
				value={status.username}
				readonly
				hidden
			/>
		{:else}
			<UsernameField id="password-username" isNew bind:value={username} />
		{/if}
		<PasswordField
			id="password-new"
			label={status.username ? m.signin_password_new() : m.signin_password()}
			isNew
			bind:value={password}
		/>
	</form>
	{#snippet footer()}
		<Button type="submit" form="password-form" size="lg" class="flex-1" disabled={busy}>
			{m.signin_save()}
		</Button>
	{/snippet}
</ResponsiveModal>

<RemoveDialog
	bind:open={removing}
	title={m.signin_password_remove()}
	text={m.signin_password_remove_text()}
	action={m.signin_remove()}
	onconfirm={remove}
/>
