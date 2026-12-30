<script lang="ts">
	import { browserSupportsWebAuthn } from '@simplewebauthn/browser';
	import type { PublicKeyCredentialCreationOptionsJSON } from '@simplewebauthn/browser';
	import { toast } from 'svelte-sonner';
	import { PASSKEY_NAME_MAX_LENGTH } from '$lib/auth-rules';
	import FormField from '$lib/components/ledger/FormField.svelte';
	import LedgerSection from '$lib/components/ledger/LedgerSection.svelte';
	import OutlinedField from '$lib/components/ledger/OutlinedField.svelte';
	import SettingRow from '$lib/components/ledger/SettingRow.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import { ResponsiveModal } from '$lib/components/ui/responsive-modal/index.js';
	import { authRequest, createPasskey, type AuthFailure } from '$lib/sign-in/client';
	import { failureMessage } from '$lib/sign-in/messages';
	import { instantDateLabel } from '$lib/utils/ledger-dates';
	import Plus from '@lucide/svelte/icons/plus';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import * as m from '$lib/paraglide/messages';
	import RemoveDialog from './RemoveDialog.svelte';
	import type {
		PasskeySummary,
		SecuritySettings,
		SecurityStatus
	} from '$lib/sign-in/security.svelte';

	let { security, status }: { security: SecuritySettings; status: SecurityStatus } = $props();

	let selected = $state<PasskeySummary | null>(null);
	let editing = $state(false);
	let removing = $state(false);
	let name = $state('');
	let busy = $state(false);

	const supported = browserSupportsWebAuthn();

	const caption = (passkey: PasskeySummary) =>
		passkey.lastUsedAt
			? m.signin_passkey_used({
					date: instantDateLabel(passkey.createdAt),
					used: instantDateLabel(passkey.lastUsedAt)
				})
			: m.signin_passkey_created({ date: instantDateLabel(passkey.createdAt) });

	const report = (failure: AuthFailure) => {
		const message = failureMessage(failure);
		if (message) toast.error(message);
	};

	async function add() {
		if (busy) return;
		busy = true;
		const options = await security.change<PublicKeyCredentialCreationOptionsJSON>(
			'POST',
			'security/passkeys/options'
		);
		const added = options.ok ? await createPasskey(options.data) : options;
		busy = false;
		if (added.ok) toast.success(m.signin_passkey_added());
		else report(added.failure);
		await security.load();
	}

	const edit = (passkey: PasskeySummary) => {
		selected = passkey;
		name = passkey.name;
		editing = true;
	};

	async function rename(event: SubmitEvent) {
		event.preventDefault();
		if (!selected || !name.trim()) return;
		const result = await authRequest('PATCH', `security/passkeys/${selected.id}`, { name });
		if (!result.ok) return report(result.failure);
		editing = false;
		await security.load();
	}

	async function remove() {
		if (!selected) return;
		editing = false;
		const result = await security.change('DELETE', `security/passkeys/${selected.id}`);
		if (result.ok) toast.success(m.signin_passkey_removed());
		else report(result.failure);
		await security.load();
	}
</script>

<LedgerSection title={m.signin_passkeys()} id="security-passkeys">
	<p class="type-label pt-2.5 pb-1 text-ink-secondary">{m.signin_passkeys_desc()}</p>
	{#each status.passkeys as passkey (passkey.id)}
		<SettingRow
			label={passkey.name}
			description={caption(passkey)}
			onclick={() => edit(passkey)}
			testid="passkey-row"
		/>
	{/each}
	{#if !status.passkeysAvailable}
		<p class="type-label py-2.5 text-ink-secondary">{m.signin_passkeys_unavailable()}</p>
	{:else if !supported}
		<p class="type-label py-2.5 text-ink-secondary">{m.signin_passkeys_unsupported()}</p>
	{:else}
		<SettingRow
			label={m.signin_passkey_add()}
			tone="accent"
			icon={Plus}
			{busy}
			onclick={add}
			testid="add-passkey"
		/>
	{/if}
</LedgerSection>

<ResponsiveModal bind:open={editing} title={m.signin_passkey_edit()} width="narrow">
	<form id="passkey-form" class="flex flex-col gap-4 pt-2" onsubmit={rename}>
		<FormField id="passkey-name" label={m.signin_passkey_name()}>
			<OutlinedField
				id="passkey-name"
				maxlength={PASSKEY_NAME_MAX_LENGTH}
				autocomplete="off"
				required
				bind:value={name}
			/>
		</FormField>
	</form>
	{#snippet footer()}
		<Button
			variant="destructive"
			size="icon-lg"
			aria-label={m.signin_passkey_remove()}
			onclick={() => (removing = true)}
		>
			<Trash2 class="size-5" />
		</Button>
		<Button type="submit" form="passkey-form" size="lg" class="flex-1">{m.signin_save()}</Button>
	{/snippet}
</ResponsiveModal>

<RemoveDialog
	bind:open={removing}
	title={m.signin_passkey_remove()}
	text={m.signin_passkey_remove_text({ name: selected?.name ?? '' })}
	action={m.signin_remove()}
	onconfirm={remove}
/>
