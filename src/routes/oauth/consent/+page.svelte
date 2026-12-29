<script lang="ts">
	import { enhance } from '$app/forms';
	import { Button } from '$lib/components/ui/button';
	import AppMark from '$lib/components/ledger/AppMark.svelte';
	import SectionHeader from '$lib/components/ledger/SectionHeader.svelte';
	import Check from '@lucide/svelte/icons/check';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import * as m from '$lib/paraglide/messages';
	import type { PageData, SubmitFunction } from './$types';

	let { data }: { data: PageData } = $props();

	const permissions = [
		m.oauth_consent_permission_1,
		m.oauth_consent_permission_2,
		m.oauth_consent_permission_3,
		m.oauth_consent_permission_4
	];

	let sending = $state(false);
	let failed = $state(false);

	// The way back leads to the client's own site. Chrome and Safari apply the
	// form-action policy to the redirect of a plain form and would stop there.
	const answer: SubmitFunction = () => {
		sending = true;
		failed = false;
		return ({ result }) => {
			if (result.type === 'redirect') window.location.href = result.location;
			else failed = true;
			sending = false;
		};
	};
</script>

<!--
	Consent as a ledger: who is asking and where it redirects (mono hosts), what it
	may do, then Deny (outlined) and Approve (solid ink) side by side.
-->
<main
	class="flex min-h-dvh w-full justify-center bg-ground px-6 pt-[max(3rem,env(safe-area-inset-top))] pb-[max(3rem,env(safe-area-inset-bottom))] sm:items-center"
>
	<div class="flex w-full max-w-md flex-col gap-8">
		<div class="flex flex-col gap-5">
			<span class="text-ink"><AppMark width={40} label={m.app_title()} /></span>
			<div class="flex flex-col gap-2">
				<h1
					class="text-[1.875rem] leading-[1.1] font-semibold tracking-[-0.035em] text-balance text-ink"
				>
					{m.oauth_consent_title()}
				</h1>
				<p class="text-[1.0625rem] text-ink-secondary">{m.oauth_consent_desc()}</p>
			</div>
		</div>

		<section class="flex flex-col" aria-labelledby="consent-request">
			<p id="consent-request" class="type-body pb-3 text-ink">
				<strong class="font-semibold">{data.clientName ?? m.oauth_consent_default_app()}</strong>
				{m.oauth_consent_requesting_access()}
			</p>
			<dl class="flex flex-col border-t-[1.5px] border-rule">
				{#if data.clientHost}
					<div
						class="flex min-h-10 items-center justify-between gap-4 border-b border-hairline py-2"
					>
						<dt class="type-body-dense shrink-0 text-ink-secondary">
							{m.oauth_consent_client_host()}
						</dt>
						<dd class="type-row-value text-right break-all text-ink">{data.clientHost}</dd>
					</div>
				{/if}
				<div class="flex min-h-10 items-center justify-between gap-4 border-b border-hairline py-2">
					<dt class="type-body-dense shrink-0 text-ink-secondary">
						{m.oauth_consent_redirect_host()}
					</dt>
					<dd class="type-row-value text-right break-all text-ink">{data.redirectHost}</dd>
				</div>
			</dl>
			{#if data.loopbackRedirect}
				<p class="type-label flex items-start gap-2 pt-3 text-warning">
					<TriangleAlert class="mt-0.5 size-4 shrink-0" />
					<span>{m.oauth_consent_loopback_warning()}</span>
				</p>
			{/if}
		</section>

		<section class="flex flex-col" aria-labelledby="consent-permissions">
			<SectionHeader title={m.ledger_settings_consent_permissions()} id="consent-permissions" />
			<ul class="flex flex-col">
				{#each permissions as permission, i (i)}
					<li class="flex min-h-11 items-start gap-3 border-b border-hairline py-2.5">
						<Check class="mt-0.5 size-[18px] shrink-0 text-ink-secondary" strokeWidth={2} />
						<span class="type-body-dense text-ink">{permission()}</span>
					</li>
				{/each}
			</ul>
			<p
				class="type-label pt-4 text-ink-secondary [&_a]:text-ledger-accent [&_a]:underline [&_a]:underline-offset-[3px] [&_a:hover]:text-ledger-accent"
			>
				{@html m.oauth_consent_footer()}
			</p>
		</section>

		<div class="flex flex-col gap-3">
			{#if failed}
				<p class="type-label text-destructive" role="alert">{m.oauth_consent_failed()}</p>
			{/if}
			<div class="flex gap-2.5">
				<form method="POST" action="?/deny" use:enhance={answer} class="flex-1">
					<input type="hidden" name="client_id" value={data.clientId} />
					<input type="hidden" name="redirect_uri" value={data.redirectUri} />
					<input type="hidden" name="state" value={data.state} />
					<Button type="submit" variant="outline" size="lg" class="w-full" disabled={sending}>
						{m.oauth_consent_deny()}
					</Button>
				</form>

				<form method="POST" action="?/approve" use:enhance={answer} class="flex-1">
					<input type="hidden" name="client_id" value={data.clientId} />
					<input type="hidden" name="redirect_uri" value={data.redirectUri} />
					<input type="hidden" name="state" value={data.state} />
					<input type="hidden" name="code_challenge" value={data.codeChallenge} />
					<input type="hidden" name="code_challenge_method" value={data.codeChallengeMethod} />
					<Button type="submit" size="lg" class="w-full" disabled={sending}
						>{m.oauth_consent_approve()}</Button
					>
				</form>
			</div>
		</div>
	</div>
</main>
