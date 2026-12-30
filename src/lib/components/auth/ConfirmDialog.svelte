<script lang="ts">
	import { browserSupportsWebAuthn } from '@simplewebauthn/browser';
	import PasswordField from '$lib/components/auth/PasswordField.svelte';
	import FormField from '$lib/components/ledger/FormField.svelte';
	import OutlinedField from '$lib/components/ledger/OutlinedField.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import { ResponsiveModal } from '$lib/components/ui/responsive-modal/index.js';
	import { authRequest, confirmWithPasskey, type AuthResult } from '$lib/sign-in/client';
	import { failureMessage } from '$lib/sign-in/messages';
	import FingerprintPattern from '@lucide/svelte/icons/fingerprint-pattern';
	import * as m from '$lib/paraglide/messages';
	import type { SecuritySettings } from '$lib/sign-in/security.svelte';

	let { security }: { security: SecuritySettings } = $props();

	let password = $state('');
	let code = $state('');
	let busy = $state(false);
	let problem = $state<string | null>(null);

	const methods = $derived(security.status?.confirmation.methods ?? []);
	const byCode = $derived(methods.includes('code'));
	const byPassword = $derived(methods.includes('password'));
	const byPasskey = $derived(methods.includes('passkey') && browserSupportsWebAuthn());

	async function confirm(run: () => Promise<AuthResult<unknown>>) {
		if (busy) return;
		busy = true;
		problem = null;
		const result = await run();
		busy = false;
		if (result.ok) {
			password = '';
			code = '';
			security.answer?.(true);
			return;
		}
		problem =
			result.failure === 'invalid_credentials'
				? m.signin_error_wrong_password()
				: failureMessage(result.failure);
	}

	const submit = (event: SubmitEvent) => {
		event.preventDefault();
		void confirm(() => authRequest('POST', 'security/confirm', byCode ? { code } : { password }));
	};
</script>

<ResponsiveModal
	bind:open={
		() => security.answer !== null,
		(open) => {
			if (!open) security.answer?.(false);
		}
	}
	title={m.signin_confirm_title()}
	description={m.signin_confirm_text()}
	width="narrow"
>
	<div class="flex flex-col gap-4 pt-2">
		{#if problem}
			<p role="alert" class="type-body-dense text-destructive">{problem}</p>
		{/if}
		{#if byCode || byPassword}
			<form class="flex flex-col gap-4" onsubmit={submit}>
				{#if byCode}
					<FormField id="confirm-code" label={m.signin_code()} hint={m.signin_verify_text()}>
						<OutlinedField
							id="confirm-code"
							autocomplete="one-time-code"
							autocapitalize="characters"
							autocorrect="off"
							spellcheck={false}
							maxlength={32}
							required
							inputClass="num"
							bind:value={code}
						/>
					</FormField>
				{:else}
					<!-- Tells password managers whose password this is. -->
					<input
						type="text"
						name="username"
						autocomplete="username"
						value={security.status?.username ?? ''}
						readonly
						hidden
					/>
					<PasswordField id="confirm-password" bind:value={password} />
				{/if}
				<Button type="submit" size="lg" disabled={busy}>{m.signin_confirm_action()}</Button>
			</form>
		{/if}
		{#if byPasskey}
			<Button
				variant={byCode || byPassword ? 'outline' : 'default'}
				size="lg"
				disabled={busy}
				onclick={() => confirm(confirmWithPasskey)}
			>
				<FingerprintPattern class="size-5" />
				{m.signin_confirm_passkey()}
			</Button>
		{/if}
	</div>
</ResponsiveModal>
