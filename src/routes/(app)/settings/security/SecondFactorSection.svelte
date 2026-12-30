<script lang="ts">
	import { toast } from 'svelte-sonner';
	import FormField from '$lib/components/ledger/FormField.svelte';
	import LedgerSection from '$lib/components/ledger/LedgerSection.svelte';
	import OutlinedField from '$lib/components/ledger/OutlinedField.svelte';
	import SettingRow from '$lib/components/ledger/SettingRow.svelte';
	import CodeBlock from '$lib/components/settings/CodeBlock.svelte';
	import QrCode from '$lib/components/shared/QrCode.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import { ResponsiveModal } from '$lib/components/ui/responsive-modal/index.js';
	import { authRequest, type AuthFailure } from '$lib/sign-in/client';
	import { failureMessage } from '$lib/sign-in/messages';
	import * as m from '$lib/paraglide/messages';
	import RecoveryCodes from './RecoveryCodes.svelte';
	import RemoveDialog from './RemoveDialog.svelte';
	import type { SecuritySettings, SecurityStatus } from '$lib/sign-in/security.svelte';

	let { security, status }: { security: SecuritySettings; status: SecurityStatus } = $props();

	let open = $state(false);
	let setup = $state<{ secret: string; uri: string } | null>(null);
	let codes = $state<string[] | null>(null);
	let code = $state('');
	let problem = $state<string | null>(null);
	let busy = $state(false);
	let turningOff = $state(false);
	let renewing = $state(false);

	const report = (failure: AuthFailure) => {
		const message = failureMessage(failure);
		if (message) toast.error(message);
	};

	async function start() {
		if (busy) return;
		busy = true;
		const result = await security.change<{ secret: string; uri: string }>('POST', 'security/totp');
		busy = false;
		if (!result.ok) return report(result.failure);
		setup = result.data;
		codes = null;
		code = '';
		problem = null;
		open = true;
	}

	async function enable(event: SubmitEvent) {
		event.preventDefault();
		if (busy) return;
		busy = true;
		problem = null;
		const result = await authRequest<{ recoveryCodes: string[] }>('POST', 'security/totp/enable', {
			code
		});
		busy = false;
		if (!result.ok) {
			problem = failureMessage(result.failure);
			return;
		}
		codes = result.data.recoveryCodes;
		await security.load();
	}

	async function renew() {
		const result = await security.change<{ recoveryCodes: string[] }>(
			'POST',
			'security/recovery-codes'
		);
		if (!result.ok) return report(result.failure);
		setup = null;
		codes = result.data.recoveryCodes;
		open = true;
		await security.load();
	}

	async function turnOff() {
		const result = await security.change('DELETE', 'security/totp');
		if (result.ok) toast.success(m.signin_2fa_turned_off());
		else report(result.failure);
		await security.load();
	}

	// A key of 32 characters is easier to type in groups of four.
	const grouped = $derived(setup?.secret.match(/.{1,4}/g)?.join(' ') ?? '');
</script>

<LedgerSection
	title={m.signin_2fa()}
	id="security-2fa"
	status={status.secondFactor.enabled ? m.signin_2fa_on() : m.signin_2fa_off()}
	statusTone={status.secondFactor.enabled ? 'positive' : 'secondary'}
>
	<p class="type-label pt-2.5 pb-1 text-ink-secondary">{m.signin_2fa_desc()}</p>
	{#if status.secondFactor.enabled}
		<SettingRow
			label={m.signin_recovery()}
			description={m.signin_recovery_desc()}
			value={m.signin_recovery_left({ count: status.secondFactor.recoveryCodesLeft })}
		/>
		<SettingRow label={m.signin_recovery_new()} onclick={() => (renewing = true)} />
		<SettingRow
			label={m.signin_2fa_turn_off()}
			tone="destructive"
			onclick={() => (turningOff = true)}
		/>
	{:else}
		<SettingRow label={m.signin_2fa_set_up()} tone="accent" {busy} onclick={start} />
	{/if}
</LedgerSection>

<ResponsiveModal
	bind:open
	title={codes ? m.signin_recovery() : m.signin_2fa_setup_title()}
	width="narrow"
	hideClose={codes !== null}
>
	{#if codes}
		<RecoveryCodes {codes} />
	{:else if setup}
		<form id="totp-form" class="flex flex-col gap-5 pt-1" onsubmit={enable}>
			<p class="type-body-dense text-ink">{m.signin_2fa_scan()}</p>
			<div class="self-start overflow-hidden rounded-[10px] border border-hairline">
				<QrCode value={setup.uri} label={m.signin_2fa_qr()} class="block size-48" />
			</div>
			<Button variant="link" class="min-h-11 self-start md:hidden" href={setup.uri}>
				{m.signin_2fa_open_app()}
			</Button>
			<div class="flex flex-col gap-2">
				<p class="type-label font-medium text-ink">{m.signin_2fa_secret()}</p>
				<CodeBlock value={grouped} label={m.signin_2fa_secret()} />
			</div>
			<FormField id="totp-code" label={m.signin_2fa_enter_code()}>
				<OutlinedField
					id="totp-code"
					inputmode="numeric"
					autocomplete="one-time-code"
					maxlength={7}
					required
					inputClass="num"
					bind:value={code}
				/>
			</FormField>
			{#if problem}
				<p role="alert" class="type-body-dense text-destructive">{problem}</p>
			{/if}
		</form>
	{/if}
	{#snippet footer()}
		{#if codes}
			<Button size="lg" class="flex-1" onclick={() => (open = false)}>{m.signin_done()}</Button>
		{:else}
			<Button type="submit" form="totp-form" size="lg" class="flex-1" disabled={busy}>
				{m.signin_2fa_turn_on()}
			</Button>
		{/if}
	{/snippet}
</ResponsiveModal>

<RemoveDialog
	bind:open={turningOff}
	title={m.signin_2fa_turn_off()}
	text={m.signin_2fa_turn_off_text()}
	action={m.signin_2fa_turn_off_action()}
	onconfirm={turnOff}
/>
<RemoveDialog
	bind:open={renewing}
	title={m.signin_recovery_new()}
	text={m.signin_recovery_new_text()}
	action={m.signin_recovery_new_action()}
	onconfirm={renew}
/>
