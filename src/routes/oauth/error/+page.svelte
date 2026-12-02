<script lang="ts">
	import { page } from '$app/state';
	import { Button } from '$lib/components/ui/button';
	import AppMark from '$lib/components/ledger/AppMark.svelte';
	import CodeBlock from '$lib/components/settings/CodeBlock.svelte';
	import * as m from '$lib/paraglide/messages';

	const errorCode = $derived(page.url.searchParams.get('code') ?? 'unknown');
	const detail = $derived(page.url.searchParams.get('detail'));

	const errorMessages: Record<string, () => string> = {
		missing_params: m.oauth_error_missing_params,
		invalid_response_type: m.oauth_error_invalid_response_type,
		invalid_code_challenge_method: m.oauth_error_invalid_code_challenge_method,
		invalid_code_challenge: m.oauth_error_invalid_code_challenge,
		invalid_client: m.oauth_error_invalid_client,
		unregistered_redirect_uri: m.oauth_error_unregistered_redirect_uri,
		invalid_redirect_uri_format: m.oauth_error_invalid_redirect_uri_format,
		unknown: m.oauth_error_unknown
	};

	const message = $derived((errorMessages[errorCode] ?? errorMessages.unknown)());
</script>

<main
	class="flex min-h-dvh w-full items-center justify-center bg-ground px-6 pt-[max(3rem,env(safe-area-inset-top))] pb-[max(3rem,env(safe-area-inset-bottom))]"
>
	<div class="flex w-full max-w-md flex-col gap-8">
		<span class="text-ink"><AppMark width={40} label={m.app_title()} /></span>
		<div class="flex flex-col gap-3">
			<h1
				class="text-[1.875rem] leading-[1.1] font-semibold tracking-[-0.035em] text-balance text-ink"
			>
				{m.oauth_error_title()}
			</h1>
			<p class="text-[1.0625rem] text-ink-secondary">{m.oauth_error_description()}</p>
		</div>

		<div class="flex flex-col gap-4">
			<p class="type-body border-t-[1.5px] border-rule pt-4 text-ink">{message}</p>
			{#if detail}
				<CodeBlock value={detail} label={m.oauth_error_description()} />
			{/if}
			<p class="type-label text-ink-secondary">
				{m.oauth_error_code_label()} <code class="type-meta text-ink">{errorCode}</code>
			</p>
		</div>

		<Button href="/home" variant="outline" size="lg" class="w-full sm:w-auto sm:self-start">
			{m.oauth_error_go_home()}
		</Button>
	</div>
</main>
