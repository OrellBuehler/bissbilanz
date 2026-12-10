<script lang="ts">
	import { login } from '$lib/stores/auth.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import AppMark from '$lib/components/ledger/AppMark.svelte';
	import ProviderIcon from '$lib/components/auth/ProviderIcon.svelte';
	import Seo from '$lib/components/Seo.svelte';
	import * as m from '$lib/paraglide/messages';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const providerLabels: Record<string, () => string> = {
		infomaniak: m.auth_login_infomaniak,
		google: m.auth_login_google,
		apple: m.auth_login_apple
	};

	const linkClass =
		'text-ledger-accent underline decoration-1 underline-offset-[3px] hover:decoration-2';
</script>

<Seo title={m.seo_login_title()} description={m.seo_login_description()} path="/login" noindex />

<!--
	Sign-in as on the mobile apps: the mark, the name, one calm line, then the
	providers as equal outlined buttons (Sign in with Apple stays as prominent as
	the others), the account hint and the legal links.
-->
<main
	class="flex min-h-dvh w-full items-center justify-center bg-ground px-6 pt-[max(3rem,env(safe-area-inset-top))] pb-[max(3rem,env(safe-area-inset-bottom))]"
>
	<div class="flex w-full max-w-sm flex-col gap-10">
		<div class="flex flex-col gap-5 text-ink">
			<a href="/" class="self-start rounded-md" aria-label={m.app_title()}>
				<AppMark width={52} />
			</a>
			<div class="flex flex-col gap-2">
				<h1 class="text-[2.25rem] leading-[1.05] font-semibold tracking-[-0.04em] text-ink">
					{m.app_title()}
				</h1>
				<p class="text-[1.0625rem] text-ink-secondary">{m.app_tagline()}</p>
			</div>
		</div>

		{#if data.signupClosed}
			<p role="alert" class="type-body-dense text-destructive">{m.login_signup_closed()}</p>
		{/if}

		<div class="flex flex-col gap-3">
			{#each data.providers as provider (provider)}
				<Button variant="outline" size="lg" class="relative w-full" onclick={() => login(provider)}>
					<ProviderIcon {provider} class="absolute left-5 size-5" />
					<span>{providerLabels[provider]?.() ?? provider}</span>
				</Button>
			{/each}
		</div>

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
	</div>
</main>
