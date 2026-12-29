<script lang="ts">
	import { onMount } from 'svelte';
	import * as Sentry from '@sentry/sveltekit';
	import { toast } from 'svelte-sonner';
	import ProviderIcon from '$lib/components/auth/ProviderIcon.svelte';
	import FormField from '$lib/components/ledger/FormField.svelte';
	import NumText from '$lib/components/ledger/NumText.svelte';
	import OutlinedField from '$lib/components/ledger/OutlinedField.svelte';
	import SectionHeader from '$lib/components/ledger/SectionHeader.svelte';
	import SettingRow from '$lib/components/ledger/SettingRow.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import * as RadioGroup from '$lib/components/ui/radio-group/index.js';
	import { ResponsiveModal } from '$lib/components/ui/responsive-modal/index.js';
	import { clearCacheStorage, clearMirror } from '$lib/db';
	import { localizedPath } from '$lib/i18n';
	import { authRequest, type AuthFailure } from '$lib/sign-in/client';
	import type { AccountSummary, MergePreference, PendingMerge } from '$lib/sign-in/merge';
	import { failureMessage } from '$lib/sign-in/messages';
	import { syncQueue } from '$lib/stores/sync';
	import { shortDate } from '$lib/utils/ledger-dates';
	import { formatNumber } from '$lib/utils/number';
	import Merge from '@lucide/svelte/icons/merge';
	import * as m from '$lib/paraglide/messages';
	import { providerLabel } from './providers';
	import type { SecuritySettings } from './security.svelte';

	type Props = {
		security: SecuritySettings;
		/** Whether the provider signed in to a second account just now. */
		returned: boolean;
		connect: (provider: string) => void;
	};

	let { security, returned, connect }: Props = $props();

	let choosing = $state(false);
	let merge = $state<PendingMerge | null>(null);
	let prefer = $state<MergePreference>('this');
	let code = $state('');
	let busy = $state(false);
	let problem = $state<string | null>(null);

	const accounts = $derived(
		merge && !merge.needsCode
			? [
					{ value: 'this' as const, label: m.signin_merge_this(), account: merge.account },
					{ value: 'other' as const, label: m.signin_merge_other(), account: merge.other }
				]
			: []
	);

	const effects = $derived(
		merge && !merge.needsCode
			? [
					m.signin_merge_effect_delete(),
					m.signin_merge_effect_devices(),
					merge.takesSecondFactor ? m.signin_merge_effect_2fa() : null,
					merge.dropsUsername
						? m.signin_merge_effect_username({ username: merge.other.username ?? '' })
						: null
				].filter((effect) => effect !== null)
			: []
	);

	const signInNames = ({ providers, username }: AccountSummary) =>
		providers
			.map((provider) => (provider === 'local' ? (username ?? '') : providerLabel(provider)))
			.join(', ');

	const stats = ({ loggedDays, foods, recipes }: AccountSummary) =>
		m.signin_merge_stats({
			days: formatNumber(loggedDays),
			foods: formatNumber(foods),
			recipes: formatNumber(recipes)
		});

	function show(pending: PendingMerge | null) {
		if (pending && !pending.needsCode) prefer = pending.suggested;
		merge = pending;
	}

	/** The sign-in to the other account no longer counts, so there is nothing left to show. */
	function giveUp(failure: AuthFailure) {
		merge = null;
		const message = failureMessage(failure);
		if (message) toast.error(message);
		void security.load();
	}

	async function load() {
		const result = await authRequest<{ merge: PendingMerge | null }>('GET', 'merge');
		if (!result.ok) giveUp(result.failure);
		else if (result.data.merge) show(result.data.merge);
		else giveUp('expired');
	}

	async function sendCode(event: SubmitEvent) {
		event.preventDefault();
		if (busy) return;
		busy = true;
		problem = null;
		const result = await authRequest<{ merge: PendingMerge | null }>('POST', 'merge/code', {
			code
		});
		busy = false;
		code = '';
		if (result.ok) show(result.data.merge);
		else if (result.failure === 'expired' || result.failure === 'merge_admin') {
			giveUp(result.failure);
		} else problem = failureMessage(result.failure);
	}

	async function run() {
		if (busy) return;
		busy = true;
		problem = null;
		await syncQueue();
		const result = await security.change('POST', 'merge', { prefer });
		if (!result.ok) {
			busy = false;
			if (result.failure === 'expired') giveUp('expired');
			else problem = failureMessage(result.failure);
			return;
		}
		// Everything cached here predates the merge.
		await clearMirror().catch((err) => Sentry.captureException(err));
		await clearCacheStorage().catch((err) => Sentry.captureException(err));
		window.location.href = localizedPath('/settings/security?merged=1');
	}

	function cancel() {
		merge = null;
		code = '';
		problem = null;
		void authRequest('DELETE', 'merge');
	}

	onMount(() => {
		if (returned) void load();
	});
</script>

<SettingRow
	label={m.signin_merge_row()}
	description={m.signin_merge_row_desc()}
	icon={Merge}
	onclick={() => (choosing = true)}
/>

<ResponsiveModal
	bind:open={choosing}
	title={m.signin_merge_row()}
	description={m.signin_merge_start_text()}
	width="narrow"
>
	<div class="flex flex-col pt-2">
		{#each security.available as provider (provider)}
			<SettingRow
				label={m.signin_merge_provider({ provider: providerLabel(provider) })}
				onclick={() => {
					choosing = false;
					connect(provider);
				}}
			>
				{#snippet leading()}
					<ProviderIcon {provider} class="size-5 shrink-0" />
				{/snippet}
			</SettingRow>
		{/each}
	</div>
</ResponsiveModal>

{#snippet mergeFooter()}
	{#if merge?.needsCode}
		<Button type="submit" form="merge-code-form" size="lg" class="flex-1" disabled={busy}>
			{m.signin_verify_submit()}
		</Button>
	{:else}
		<Button size="lg" class="flex-1" disabled={busy} onclick={run}>
			{busy ? m.signin_merge_running() : m.signin_merge_action()}
		</Button>
	{/if}
{/snippet}

<ResponsiveModal
	bind:open={
		() => merge !== null && security.answer === null,
		(open) => {
			if (!open && !busy) cancel();
		}
	}
	title={merge?.needsCode ? m.signin_merge_code_title() : m.signin_merge_title()}
	description={merge?.needsCode
		? m.signin_merge_code_text()
		: m.signin_merge_text({ provider: providerLabel(merge?.provider ?? '') })}
	width="narrow"
	hideClose={busy}
	footer={mergeFooter}
>
	<div class="flex flex-col gap-6 pt-2">
		{#if problem}
			<p role="alert" class="type-body-dense text-destructive">{problem}</p>
		{/if}
		{#if merge?.needsCode}
			<form id="merge-code-form" onsubmit={sendCode}>
				<FormField id="merge-code" label={m.signin_code()}>
					<OutlinedField
						id="merge-code"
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
			</form>
		{:else if merge}
			<section class="flex flex-col" aria-labelledby="merge-prefer">
				<SectionHeader id="merge-prefer" title={m.signin_merge_prefer()} />
				<p class="type-label pt-2.5 pb-1 text-ink-secondary">{m.signin_merge_prefer_text()}</p>
				<RadioGroup.Root
					bind:value={prefer}
					class="gap-0"
					disabled={busy}
					aria-labelledby="merge-prefer"
				>
					{#each accounts as { value, label, account } (value)}
						<label
							class="flex min-h-15 cursor-pointer items-start gap-3 border-b border-hairline py-3 transition-colors hover:bg-raised"
						>
							<RadioGroup.Item {value} class="mt-1" />
							<span class="flex min-w-0 flex-1 flex-col gap-0.5">
								<span class="type-body text-ink">{label}</span>
								<span class="type-label break-words text-ink-secondary">
									{[signInNames(account), account.email].filter(Boolean).join(' · ')}
								</span>
								<span class="type-label text-ink-secondary"><NumText text={stats(account)} /></span>
								{#if account.lastDay}
									<span class="type-label text-ink-secondary">
										<NumText text={m.signin_merge_last({ date: shortDate(account.lastDay) })} />
									</span>
								{/if}
							</span>
						</label>
					{/each}
				</RadioGroup.Root>
			</section>
			<section class="flex flex-col" aria-labelledby="merge-effects">
				<SectionHeader id="merge-effects" title={m.signin_merge_effects()} />
				<ul class="flex flex-col">
					{#each effects as effect (effect)}
						<li class="type-body-dense border-b border-hairline py-2.5 text-ink">{effect}</li>
					{/each}
				</ul>
			</section>
		{/if}
	</div>
</ResponsiveModal>
