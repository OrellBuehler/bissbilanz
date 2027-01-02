<script lang="ts">
	import { instantDateLabel } from '$lib/utils/ledger-dates';
	import { Button, buttonVariants } from '$lib/components/ui/button';
	import { Input } from '$lib/components/ui/input';
	import * as AlertDialog from '$lib/components/ui/alert-dialog/index.js';
	import LedgerSection from '$lib/components/ledger/LedgerSection.svelte';
	import SettingsSubheader from '$lib/components/settings/SettingsSubheader.svelte';
	import CodeBlock from '$lib/components/settings/CodeBlock.svelte';
	import NumText from '$lib/components/ledger/NumText.svelte';
	import Check from '@lucide/svelte/icons/check';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import Copy from '@lucide/svelte/icons/copy';
	import Link2 from '@lucide/svelte/icons/link-2';
	import Unlink from '@lucide/svelte/icons/unlink';
	import QrCode from '$lib/components/shared/QrCode.svelte';
	import { CHATGPT_URL, claudeInstallUrl } from '$lib/mcp-connect';
	import { cn } from '$lib/utils';
	import { authRequest } from '$lib/sign-in/client';
	import { failureMessage } from '$lib/sign-in/messages';
	import { toast } from 'svelte-sonner';
	import * as m from '$lib/paraglide/messages';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	// Each starts as loaded; an answer to a change replaces it.
	let apps = $derived(data.apps);
	let redirectUris = $derived(data.redirectUris);
	let clientSecret = $derived(data.clientSecret);
	let busy = $state(false);

	let chatgptCopied = $state(false);
	let newRedirectUri = $state('');
	let advancedOpen = $state(false);
	let clientsOpen = $state(false);

	let revokeClientId = $state('');
	let revokeOpen = $state(false);

	let codeCommand = $derived(`claude mcp add --transport http bissbilanz ${data.serverUrl}`);
	let claudeLink = $derived(claudeInstallUrl(data.serverUrl));
	let connectedNames = $derived(
		apps.map((client) => client.clientName ?? m.mcp_client_name_fallback())
	);

	async function copyServerUrl() {
		try {
			await navigator.clipboard.writeText(data.serverUrl);
			chatgptCopied = true;
			setTimeout(() => (chatgptCopied = false), 2000);
		} catch (err) {
			console.error('Failed to copy:', err);
		}
	}

	const askRevoke = (clientId: string) => {
		revokeClientId = clientId;
		revokeOpen = true;
	};

	async function change<T>(
		method: 'POST' | 'DELETE',
		path: string,
		body: unknown,
		apply: (answer: T) => void
	) {
		if (busy) return;
		busy = true;
		const result = await authRequest<T>(method, `mcp-client/${path}`, body);
		busy = false;
		if (result.ok) apply(result.data);
		else toast.error(failureMessage(result.failure) ?? m.signin_error_failed());
	}

	const confirmRevoke = () => {
		revokeOpen = false;
		void change<{ apps: typeof apps }>(
			'DELETE',
			`apps?clientId=${encodeURIComponent(revokeClientId)}`,
			undefined,
			(answer) => (apps = answer.apps)
		);
	};

	const regenerateSecret = () =>
		change<{ clientSecret: string }>(
			'POST',
			'secret',
			undefined,
			(answer) => (clientSecret = answer.clientSecret)
		);

	const addRedirectUri = (event: SubmitEvent) => {
		event.preventDefault();
		void change<{ redirectUris: string[] }>(
			'POST',
			'redirect-uris',
			{ redirectUri: newRedirectUri },
			(answer) => {
				redirectUris = answer.redirectUris;
				newRedirectUri = '';
			}
		);
	};

	const removeRedirectUri = (uri: string) =>
		change<{ redirectUris: string[] }>(
			'DELETE',
			`redirect-uris?uri=${encodeURIComponent(uri)}`,
			undefined,
			(answer) => (redirectUris = answer.redirectUris)
		);

	const chatgptSteps = [
		m.mcp_chatgpt_step_1,
		m.mcp_chatgpt_step_2,
		m.mcp_chatgpt_step_3,
		m.mcp_chatgpt_step_4
	];

	const capabilities = [
		m.mcp_capability_1,
		m.mcp_capability_2,
		m.mcp_capability_3,
		m.mcp_capability_4,
		m.mcp_capability_5,
		m.mcp_capability_6,
		m.mcp_capability_7,
		m.mcp_capability_8
	];
</script>

<svelte:head>
	<title>{m.mcp_page_title()}</title>
</svelte:head>

<!-- A section header that opens and closes its section: eyebrow on the ink rule. -->
{#snippet disclosureHeader(title: string, id: string, open: boolean, toggle: () => void)}
	<h2 class="flex" data-section-header>
		<button
			type="button"
			{id}
			aria-expanded={open}
			class="flex min-h-11 flex-1 items-end justify-between gap-3 border-b-[1.5px] border-rule pb-2 text-left"
			onclick={toggle}
		>
			<span class="type-eyebrow min-w-0 text-ink">{title}</span>
			<ChevronDown
				class={cn(
					'size-[18px] shrink-0 text-ink-secondary transition-transform',
					!open && '-rotate-90'
				)}
				aria-hidden="true"
			/>
		</button>
	</h2>
{/snippet}

<div class="grid items-start gap-x-14 gap-y-8 xl:grid-cols-2">
	<div class="flex min-w-0 flex-col gap-8">
		<p class="type-body max-w-prose text-ink-secondary">{m.mcp_page_description()}</p>

		<LedgerSection title={m.ledger_settings_status()} id="mcp-status-section">
			<div
				class="flex min-h-14 items-center gap-3 border-b border-hairline py-3"
				role="status"
				data-testid="mcp-status"
			>
				{#if connectedNames.length > 0}
					<Link2 class="size-5 shrink-0 text-positive" strokeWidth={2} />
					<span class="type-body font-semibold break-words text-ink">
						{m.mcp_status_connected({ names: connectedNames.join(', ') })}
					</span>
				{:else}
					<Unlink class="size-5 shrink-0 text-ink-secondary" strokeWidth={2} />
					<span class="type-body font-semibold text-ink">{m.mcp_status_none()}</span>
				{/if}
			</div>
		</LedgerSection>

		<LedgerSection title={m.mcp_claude_title()} id="mcp-claude" gap="loose">
			<p class="type-body pt-1 text-ink">{m.mcp_claude_desc()}</p>
			<Button
				href={claudeLink}
				target="_blank"
				rel="noopener"
				size="lg"
				class="w-full sm:w-auto sm:self-start"
			>
				{m.mcp_claude_button()}
				<ExternalLink class="size-[18px]" />
			</Button>
		</LedgerSection>

		<LedgerSection title={m.mcp_chatgpt_title()} id="mcp-chatgpt" gap="loose">
			<p class="type-body pt-1 text-ink">{m.mcp_chatgpt_desc()}</p>
			<ol class="flex flex-col gap-3">
				{#each chatgptSteps as step, i (i)}
					<li class="flex gap-4">
						<span class="type-row-value-large w-4 shrink-0 pt-px text-ink-secondary">{i + 1}</span>
						<span class="type-body text-ink">{step()}</span>
					</li>
				{/each}
			</ol>
			<div class="flex flex-col gap-2.5 sm:flex-row">
				<Button href={CHATGPT_URL} target="_blank" rel="noopener" class="w-full sm:w-auto">
					{m.mcp_chatgpt_open()}
					<ExternalLink class="size-[18px]" />
				</Button>
				<Button variant="outline" class="w-full sm:w-auto" onclick={copyServerUrl}>
					{#if chatgptCopied}
						<Check class="size-[18px] text-positive" />
					{:else}
						<Copy class="size-[18px]" />
					{/if}
					{chatgptCopied ? m.mcp_copied() : m.mcp_copy_server_url()}
				</Button>
			</div>
			<p class="type-label text-ink-secondary">{m.mcp_gemini_unavailable()}</p>
		</LedgerSection>

		<LedgerSection title={m.mcp_desktop_title()} id="mcp-desktop" gap="loose">
			<p class="type-body pt-1 text-ink-secondary">{m.mcp_desktop_desc()}</p>
			<div class="flex flex-col gap-2">
				<p class="type-eyebrow text-ink-secondary" id="mcp-server-url-label">
					{m.mcp_server_url_label()}
				</p>
				<CodeBlock value={data.serverUrl} label={m.mcp_server_url_label()} />
			</div>
			<div class="self-start overflow-hidden rounded-[10px] border border-hairline">
				<QrCode value={claudeLink} label={m.mcp_qr_label()} class="block size-48" />
			</div>
		</LedgerSection>
	</div>

	<div class="flex min-w-0 flex-col gap-8">
		<LedgerSection title={m.mcp_connected_apps()} id="mcp-connected">
			<p class="type-label pt-2.5 pb-1 text-ink-secondary">{m.mcp_connected_apps_desc()}</p>
			{#if apps.length > 0}
				<ul class="flex flex-col">
					{#each apps as client (client.clientId)}
						<li class="flex min-h-14 items-center gap-3 border-b border-hairline py-2">
							<div class="flex min-w-0 flex-1 flex-col gap-0.5">
								<p class="type-body break-words text-ink">
									{client.clientName ?? m.mcp_client_name_fallback()}
								</p>
								{#if client.approvedAt}
									<p class="type-label text-ink-secondary">
										<NumText
											text={m.mcp_approved_at({
												date: instantDateLabel(client.approvedAt)
											})}
										/>
									</p>
								{/if}
							</div>
							<button
								type="button"
								class="type-action -mr-3 inline-flex h-11 shrink-0 items-center rounded-lg px-3 text-destructive transition-colors hover:bg-raised"
								onclick={() => askRevoke(client.clientId)}
							>
								{m.mcp_revoke()}
							</button>
						</li>
					{/each}
				</ul>
			{:else}
				<p class="type-body-dense py-3 text-ink-secondary">
					{m.mcp_no_connected_apps()}
				</p>
			{/if}
		</LedgerSection>

		<section class="flex flex-col" aria-labelledby="mcp-clients-heading">
			{@render disclosureHeader(
				m.mcp_clients_toggle(),
				'mcp-clients-heading',
				clientsOpen,
				() => (clientsOpen = !clientsOpen)
			)}
			{#if clientsOpen}
				<div class="flex flex-col gap-3">
					<SettingsSubheader title={m.mcp_connect_code_heading()} />
					<CodeBlock value={codeCommand} label={m.mcp_connect_code_heading()} />
					<p class="type-label text-ink-secondary">{m.mcp_connect_code_desc()}</p>
					<SettingsSubheader
						title={m.mcp_connect_other_heading()}
						description={m.mcp_connect_other_desc()}
					/>
				</div>
			{/if}
		</section>

		<LedgerSection title={m.mcp_setup_capabilities_title()} id="mcp-capabilities">
			<ul class="flex flex-col">
				{#each capabilities as capability, i (i)}
					<li class="flex min-h-11 items-start gap-3 border-b border-hairline py-2.5">
						<Check class="mt-0.5 size-[18px] shrink-0 text-ink-secondary" strokeWidth={2} />
						<span class="type-body-dense text-ink">{capability()}</span>
					</li>
				{/each}
			</ul>
		</LedgerSection>

		<section class="flex flex-col" aria-labelledby="mcp-advanced-heading">
			{@render disclosureHeader(
				m.mcp_advanced_title(),
				'mcp-advanced-heading',
				advancedOpen,
				() => (advancedOpen = !advancedOpen)
			)}
			<p class="type-label pt-2.5 text-ink-secondary">{m.mcp_advanced_desc()}</p>
			{#if advancedOpen}
				<div class="flex flex-col gap-3">
					<SettingsSubheader
						title={m.mcp_credentials_title()}
						description={m.mcp_credentials_desc()}
					/>
					<div class="flex flex-col gap-2">
						<p class="type-eyebrow text-ink-secondary">{m.mcp_client_id_label()}</p>
						<CodeBlock value={data.clientId} label={m.mcp_client_id_label()} />
					</div>
					<div class="flex flex-col gap-2">
						<p class="type-eyebrow text-ink-secondary">{m.mcp_client_secret_label()}</p>
						{#if clientSecret}
							<CodeBlock value={clientSecret} label={m.mcp_client_secret_label()} />
							<p class="type-label text-warning">{m.mcp_client_secret_warning()}</p>
						{:else}
							<p class="type-label text-ink-secondary">{m.mcp_client_secret_hidden()}</p>
						{/if}
					</div>

					<SettingsSubheader
						title={m.mcp_regenerate_title()}
						description={m.mcp_regenerate_desc()}
					/>
					<Button
						variant="destructive"
						class="w-full sm:w-auto sm:self-start"
						disabled={busy}
						onclick={regenerateSecret}
					>
						{m.mcp_regenerate_button()}
					</Button>

					<SettingsSubheader
						title={m.mcp_redirect_uris_title()}
						description={m.mcp_redirect_uris_desc()}
					/>
					<form method="post" class="flex gap-2" onsubmit={addRedirectUri}>
						<Input
							type="url"
							placeholder={m.mcp_redirect_uri_placeholder()}
							aria-label={m.mcp_redirect_uris_title()}
							bind:value={newRedirectUri}
							class="min-w-0 flex-1 font-mono text-sm"
						/>
						<Button type="submit" variant="outline" disabled={busy || !newRedirectUri}>
							{m.mcp_add()}
						</Button>
					</form>

					{#if redirectUris.length > 0}
						<div class="flex flex-col">
							<p class="type-eyebrow border-b border-hairline pb-2 text-ink-secondary">
								{m.mcp_redirect_uris_registered_label()}
							</p>
							<ul class="flex flex-col">
								{#each redirectUris as uri (uri)}
									<li class="flex min-h-12 items-center gap-3 border-b border-hairline">
										<code class="type-row-value min-w-0 flex-1 py-2 break-all text-ink">{uri}</code>
										<button
											type="button"
											class="type-action -mr-3 inline-flex h-11 shrink-0 items-center rounded-lg px-3 text-destructive transition-colors hover:bg-raised"
											onclick={() => removeRedirectUri(uri)}
										>
											{m.mcp_remove()}
										</button>
									</li>
								{/each}
							</ul>
						</div>
					{:else}
						<p class="type-label border-b border-hairline pb-3 text-warning">
							{m.mcp_redirect_uris_empty()}
						</p>
					{/if}
				</div>
			{/if}
		</section>
	</div>
</div>

<AlertDialog.Root bind:open={revokeOpen}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title class="text-left">{m.mcp_revoke()}</AlertDialog.Title>
			<AlertDialog.Description>{m.mcp_revoke_confirm()}</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{m.cancel()}</AlertDialog.Cancel>
			<AlertDialog.Action
				class={buttonVariants({ variant: 'destructive' })}
				onclick={(e) => {
					e.preventDefault();
					confirmRevoke();
				}}
			>
				{m.mcp_revoke()}
			</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
