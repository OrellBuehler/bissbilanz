<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import OpenApp from '$lib/components/auth/OpenApp.svelte';
	import SignInFrame from '$lib/components/auth/SignInFrame.svelte';
	import FormField from '$lib/components/ledger/FormField.svelte';
	import OutlinedField from '$lib/components/ledger/OutlinedField.svelte';
	import { authRequest, type SignInResult } from '$lib/sign-in/client';
	import { failureMessage } from '$lib/sign-in/messages';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import * as m from '$lib/paraglide/messages';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	let recovery = $state(false);
	let code = $state('');
	let field = $state<HTMLInputElement | null>(null);
	let ready = $state(false);
	let busy = $state(false);
	let problem = $state<string | null>(null);
	let expired = $state(false);
	let appLink = $state<string | null>(null);

	onMount(() => {
		ready = true;
		field?.focus();
	});

	async function submit(event?: SubmitEvent) {
		event?.preventDefault();
		if (busy) return;
		busy = true;
		problem = null;
		const result = await authRequest<SignInResult>('POST', 'second-factor', { code });
		if (result.ok) {
			if (result.data.external) appLink = result.data.location;
			else window.location.href = result.data.location;
			return;
		}
		busy = false;
		if (result.failure === 'expired') {
			expired = true;
			return;
		}
		problem = failureMessage(result.failure);
		code = '';
		field?.focus();
	}

	const onInput = () => {
		if (!recovery && /^\d{6}$/.test(code.replace(/\s/g, ''))) void submit();
	};

	async function switchKind() {
		recovery = !recovery;
		code = '';
		problem = null;
		await tick();
		field?.focus();
	}
</script>

<svelte:head>
	<title>{m.signin_verify_seo()}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

{#if appLink}
	<OpenApp link={appLink} />
{:else if !data.pending || expired}
	<SignInFrame title={m.signin_2fa()} text={m.signin_verify_expired()}>
		<Button size="lg" href="/login">{m.signin_back()}</Button>
	</SignInFrame>
{:else}
	<SignInFrame
		title={m.signin_verify_title()}
		text={recovery ? m.signin_verify_recovery_text() : m.signin_verify_text()}
	>
		<form method="post" class="flex flex-col gap-4" onsubmit={submit}>
			{#if problem}
				<p role="alert" class="type-body-dense text-destructive" data-testid="signin-problem">
					{problem}
				</p>
			{/if}
			{#key recovery}
				<FormField id="signin-code" label={recovery ? m.signin_recovery_code() : m.signin_code()}>
					<OutlinedField
						id="signin-code"
						name="code"
						inputmode={recovery ? 'text' : 'numeric'}
						autocomplete={recovery ? 'off' : 'one-time-code'}
						autocapitalize={recovery ? 'characters' : 'off'}
						autocorrect="off"
						spellcheck={false}
						maxlength={32}
						required
						inputClass="num"
						bind:ref={field}
						bind:value={code}
						oninput={onInput}
					/>
				</FormField>
			{/key}
			<Button type="submit" size="lg" class="mt-1 w-full" disabled={!ready || busy}>
				{#if busy}<LoaderCircle class="animate-spin" />{/if}
				{m.signin_verify_submit()}
			</Button>
			<Button variant="link" class="min-h-11 self-start" onclick={switchKind}>
				{recovery ? m.signin_use_authenticator() : m.signin_use_recovery()}
			</Button>
		</form>
	</SignInFrame>
{/if}
