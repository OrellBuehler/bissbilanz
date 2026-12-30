<script lang="ts">
	import { untrack } from 'svelte';
	import * as Sentry from '@sentry/sveltekit';
	import { toast } from 'svelte-sonner';
	import ConfirmDialog from '$lib/components/auth/ConfirmDialog.svelte';
	import NumText from '$lib/components/ledger/NumText.svelte';
	import OutlinedField from '$lib/components/ledger/OutlinedField.svelte';
	import SectionHeader from '$lib/components/ledger/SectionHeader.svelte';
	import SettingRow from '$lib/components/ledger/SettingRow.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import * as RadioGroup from '$lib/components/ui/radio-group/index.js';
	import { ResponsiveModal } from '$lib/components/ui/responsive-modal/index.js';
	import { SecuritySettings } from '$lib/sign-in/security.svelte';
	import { formatNumber } from '$lib/utils/number';
	import Search from '@lucide/svelte/icons/search';
	import * as m from '$lib/paraglide/messages';
	import {
		AdminRequestError,
		fetchUsers,
		isUnexpectedFailure,
		mergeUsers,
		type AdminUserMerge,
		type AdminUserRow
	} from './admin-api';
	import { formatDate, signInText } from './format';
	import LoadFailed from './LoadFailed.svelte';

	type Props = {
		open: boolean;
		/** The account that stays. */
		user: AdminUserRow;
		onMerged: () => void;
	};

	let { open = $bindable(false), user, onMerged }: Props = $props();

	const security = new SecuritySettings();

	let query = $state('');
	let found = $state<AdminUserRow[] | null>(null);
	let failed = $state(false);
	let other = $state<AdminUserRow | null>(null);
	let prefer = $state<AdminUserMerge['prefer']>('this');
	let busy = $state(false);
	let problem = $state<string | null>(null);
	let sequence = 0;

	const accounts = $derived(
		other
			? [
					{ value: 'this' as const, label: m.admin_merge_this(), account: user },
					{ value: 'other' as const, label: m.admin_merge_other(), account: other }
				]
			: []
	);

	const effects = $derived(
		[
			m.admin_merge_effect_delete(),
			m.admin_merge_effect_devices(),
			m.admin_merge_effect_2fa(),
			[user, other].every((account) => account?.providers.includes('local'))
				? m.admin_merge_effect_username()
				: null
		].filter((effect) => effect !== null)
	);

	const day = (value: string | null) => (value ? formatDate(value) : m.admin_users_never());

	async function search(q: string) {
		const current = ++sequence;
		failed = false;
		try {
			const result = await fetchUsers({
				q,
				access: 'all',
				sort: 'lastActiveAt',
				order: 'desc',
				limit: 20,
				offset: 0
			});
			if (current === sequence) found = result.users.filter(({ id }) => id !== user.id);
		} catch (error) {
			if (current !== sequence) return;
			failed = true;
			if (isUnexpectedFailure(error)) Sentry.captureException(error);
		}
	}

	$effect(() => {
		if (!open) return;
		untrack(() => {
			// The two accounts of one person mostly carry the same name.
			query = user.name ?? '';
			found = null;
			other = null;
			problem = null;
		});
	});

	$effect(() => {
		if (!open) return;
		const q = query;
		const timer = setTimeout(() => void search(q), untrack(() => found) ? 300 : 0);
		return () => clearTimeout(timer);
	});

	function choose(account: AdminUserRow) {
		other = account;
		prefer = account.entryCount > user.entryCount ? 'other' : 'this';
		problem = null;
	}

	async function run() {
		if (busy || !other) return;
		busy = true;
		problem = null;
		try {
			if (!(await security.confirm())) return;
			await mergeUsers(user.id, { otherId: other.id, prefer });
			open = false;
			toast.success(m.admin_merge_done());
			onMerged();
		} catch (error) {
			if (isUnexpectedFailure(error)) Sentry.captureException(error);
			const isBusy = error instanceof AdminRequestError && error.status === 409;
			problem = isBusy ? m.admin_merge_busy() : m.signin_error_failed();
		} finally {
			busy = false;
		}
	}
</script>

{#snippet facts(account: AdminUserRow)}
	<span class="type-label break-words text-ink-secondary">
		{[account.email, signInText(account.providers)].filter(Boolean).join(' · ')}
	</span>
	<span class="type-label text-ink-secondary">
		<NumText
			text={m.admin_merge_facts({
				entries: formatNumber(account.entryCount),
				created: day(account.createdAt),
				active: day(account.lastActiveAt)
			})}
		/>
	</span>
{/snippet}

{#snippet mergeFooter()}
	<Button variant="outline" size="lg" disabled={busy} onclick={() => (other = null)}>
		{m.common_back()}
	</Button>
	<Button variant="destructive" size="lg" class="min-w-0 flex-1" disabled={busy} onclick={run}>
		{busy ? m.admin_merge_running() : m.admin_merge_action()}
	</Button>
{/snippet}

<ResponsiveModal
	bind:open={
		() => open && security.answer === null,
		(value) => {
			if (!busy) open = value;
		}
	}
	title={other ? m.admin_merge_title() : m.admin_merge_pick_title()}
	description={other ? m.admin_merge_text() : m.admin_merge_pick_text()}
	width="narrow"
	hideClose={busy}
	footer={other ? mergeFooter : undefined}
>
	{#if other}
		<div class="flex flex-col gap-6 pt-2">
			{#if problem}
				<p role="alert" class="type-body-dense text-destructive">{problem}</p>
			{/if}
			<section class="flex flex-col" aria-labelledby="merge-prefer">
				<SectionHeader id="merge-prefer" title={m.admin_merge_prefer()} />
				<p class="type-label pt-2.5 pb-1 text-ink-secondary">{m.admin_merge_prefer_text()}</p>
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
								{#if account.name}
									<span class="type-label break-words text-ink">{account.name}</span>
								{/if}
								{@render facts(account)}
							</span>
						</label>
					{/each}
				</RadioGroup.Root>
			</section>
			<section class="flex flex-col" aria-labelledby="merge-effects">
				<SectionHeader id="merge-effects" title={m.admin_merge_effects()} />
				<ul class="flex flex-col">
					{#each effects as effect (effect)}
						<li class="type-body-dense border-b border-hairline py-2.5 text-ink">{effect}</li>
					{/each}
				</ul>
			</section>
		</div>
	{:else}
		<div class="flex flex-col gap-2 pt-2">
			<OutlinedField
				icon={Search}
				bind:value={query}
				type="search"
				placeholder={m.admin_users_search()}
				label={m.admin_users_search()}
			/>
			{#if failed}
				<LoadFailed onRetry={() => search(query)} />
			{:else if !found}
				<p class="type-label py-6 text-ink-secondary" role="status">{m.favorites_loading()}</p>
			{:else}
				{#each found as account (account.id)}
					<SettingRow
						label={account.name || account.email || account.id}
						disabled={account.isAdmin}
						onclick={() => choose(account)}
						testid="admin-merge-user"
					>
						<span class="flex flex-col gap-0.5">
							{@render facts(account)}
							{#if account.isAdmin}
								<span class="type-label text-ink">{m.admin_merge_is_admin()}</span>
							{/if}
						</span>
					</SettingRow>
				{:else}
					<p class="type-label py-6 text-ink-secondary">{m.admin_users_empty()}</p>
				{/each}
			{/if}
		</div>
	{/if}
</ResponsiveModal>

<ConfirmDialog {security} />
