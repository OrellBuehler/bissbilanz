<script lang="ts">
	import { onMount } from 'svelte';
	import { browserSupportsWebAuthn } from '@simplewebauthn/browser';
	import { login } from '$lib/stores/auth.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import OpenApp from '$lib/components/auth/OpenApp.svelte';
	import PasswordField from '$lib/components/auth/PasswordField.svelte';
	import ProviderIcon from '$lib/components/auth/ProviderIcon.svelte';
	import SignInFrame from '$lib/components/auth/SignInFrame.svelte';
	import UsernameField from '$lib/components/auth/UsernameField.svelte';
	import Seo from '$lib/components/Seo.svelte';
	import {
		authRequest,
		signInWithPasskey,
		type AuthResult,
		type SignInResult
	} from '$lib/sign-in/client';
	import { failureMessage } from '$lib/sign-in/messages';
	import FingerprintPattern from '@lucide/svelte/icons/fingerprint-pattern';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import * as m from '$lib/paraglide/messages';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const providerLabels: Record<string, () => string> = {
		infomaniak: m.auth_login_infomaniak,
		google: m.auth_login_google,
		apple: m.auth_login_apple
	};

	let creating = $state(false);
	let username = $state('');
	let password = $state('');
	let busy = $state<'form' | 'passkey' | null>(null);
	let problem = $state<string | null>(null);
	let appLink = $state<string | null>(null);
	let browserHasPasskeys = $state(true);

	const passkeys = $derived(data.passkeys && browserHasPasskeys);
	const origin = $derived({ app: data.app ?? undefined, redirect: data.returnTo });

	onMount(() => {
		browserHasPasskeys = browserSupportsWebAuthn();
	});

	async function signIn(way: 'form' | 'passkey', run: () => Promise<AuthResult<SignInResult>>) {
		if (busy) return;
		busy = way;
		problem = null;
		const result = await run();
		if (!result.ok) {
			problem = failureMessage(result.failure);
			busy = null;
		} else if (result.data.external) {
			appLink = result.data.location;
		} else {
			window.location.href = result.data.location;
		}
	}

	const submit = (event: SubmitEvent) => {
		event.preventDefault();
		void signIn('form', () =>
			authRequest('POST', creating ? 'local/register' : 'local/login', {
				username,
				password,
				...origin
			})
		);
	};

	const switchForm = () => {
		creating = !creating;
		problem = null;
	};

	const linkClass =
		'text-ledger-accent underline decoration-1 underline-offset-[3px] hover:decoration-2';
</script>

<!-- Back from the next page out of the browser's cache: the buttons work again. -->
<svelte:window onpageshow={(event) => event.persisted && (busy = null)} />

<Seo title={m.seo_login_title()} description={m.seo_login_description()} path="/login" noindex />

{#if appLink}
	<OpenApp link={appLink} />
{:else}
	<!--
		The providers are equal outlined buttons (Sign in with Apple stays as prominent as
		the others). On a server with accounts of its own, their form comes first.
	-->
	<SignInFrame title={m.app_title()} text={m.app_tagline()} size="brand">
		{#if data.appExpired}
			<p role="alert" class="type-body-dense text-destructive">{m.signin_app_expired()}</p>
		{:else}
			{#if data.signupClosed || problem}
				<p role="alert" class="type-body-dense text-destructive" data-testid="signin-problem">
					{problem ?? m.login_signup_closed()}
				</p>
			{/if}

			<div class="flex flex-col gap-6">
				{#if data.localAccounts.enabled}
					<form method="post" class="flex flex-col gap-4" onsubmit={submit}>
						<UsernameField id="signin-username" isNew={creating} bind:value={username} />
						<PasswordField id="signin-password" isNew={creating} bind:value={password} />
						<Button type="submit" size="lg" class="mt-1 w-full" disabled={busy !== null}>
							{#if busy === 'form'}<LoaderCircle class="animate-spin" />{/if}
							{creating ? m.signin_create() : m.signin_submit()}
						</Button>
						{#if data.localAccounts.signup}
							<Button variant="link" class="min-h-11 self-start" onclick={switchForm}>
								{creating ? m.signin_to_sign_in() : m.signin_to_create()}
							</Button>
						{/if}
					</form>

					{#if passkeys || data.providers.length > 0}
						<div class="flex items-center gap-3" aria-hidden="true">
							<span class="h-px flex-1 bg-hairline"></span>
							<span class="type-label text-ink-secondary">{m.signin_or()}</span>
							<span class="h-px flex-1 bg-hairline"></span>
						</div>
					{/if}
				{/if}

				<div class="flex flex-col gap-3">
					{#each data.providers as provider (provider)}
						<Button
							variant="outline"
							size="lg"
							class="relative w-full max-[359px]:pl-12"
							onclick={() => login(provider, data.returnTo)}
						>
							<ProviderIcon {provider} class="absolute left-5 size-5" />
							<span>{providerLabels[provider]?.() ?? provider}</span>
						</Button>
					{/each}
					{#if passkeys}
						<Button
							variant="outline"
							size="lg"
							class="relative w-full max-[359px]:pl-12"
							disabled={busy !== null}
							onclick={() => signIn('passkey', () => signInWithPasskey(origin))}
						>
							{#if busy === 'passkey'}
								<LoaderCircle class="absolute left-5 size-5 animate-spin" />
							{:else}
								<FingerprintPattern class="absolute left-5 size-5" />
							{/if}
							<span>{m.signin_with_passkey()}</span>
						</Button>
					{/if}
				</div>
			</div>
		{/if}

		<div class="flex flex-col gap-4">
			<p class="type-label text-ink-secondary">{m.login_account_hint()}</p>
			<nav
				aria-label={m.ledger_settings_footer_nav()}
				class="type-label flex flex-wrap gap-x-4 gap-y-1"
			>
				<a href="/privacy" class={linkClass}>{m.landing_footer_privacy()}</a>
				<a href="/help" class={linkClass}>{m.landing_footer_help()}</a>
				<a href="/support" class={linkClass}>{m.landing_footer_support()}</a>
			</nav>
		</div>
	</SignInFrame>
{/if}
