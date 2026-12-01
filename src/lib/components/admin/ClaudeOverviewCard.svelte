<script lang="ts">
	import { onMount } from 'svelte';
	import * as Sentry from '@sentry/sveltekit';
	import { toast } from 'svelte-sonner';
	import * as AlertDialog from '$lib/components/ui/alert-dialog/index.js';
	import { buttonVariants } from '$lib/components/ui/button/index.js';
	import { Label } from '$lib/components/ui/label/index.js';
	import { Switch } from '$lib/components/ui/switch/index.js';
	import SectionHeader from '$lib/components/ledger/SectionHeader.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import HeroNumber from '$lib/components/ledger/HeroNumber.svelte';
	import NumText from '$lib/components/ledger/NumText.svelte';
	import MonoText from '$lib/components/shared/MonoText.svelte';
	import LoadFailed from './LoadFailed.svelte';
	import * as m from '$lib/paraglide/messages';
	import {
		fetchClaudeOverview,
		isUnexpectedFailure,
		patchKillSwitch,
		runOptimistic,
		type AdminClaudeOverview
	} from './admin-api';
	import { formatUsd } from './format';

	let { onLoad }: { onLoad?: (overview: AdminClaudeOverview) => void } = $props();

	let overview = $state<AdminClaudeOverview | null>(null);
	let failed = $state(false);
	let saving = $state(false);
	let confirmOpen = $state(false);

	async function load() {
		failed = false;
		try {
			overview = await fetchClaudeOverview();
			onLoad?.(overview);
		} catch (error) {
			failed = true;
			if (isUnexpectedFailure(error)) Sentry.captureException(error);
		}
	}

	async function setEnabled(enabled: boolean) {
		if (!overview || saving) return;
		const current = overview;
		const previous = current.enabled;
		saving = true;
		try {
			await runOptimistic({
				apply: () => (current.enabled = enabled),
				rollback: () => (current.enabled = previous),
				request: () => patchKillSwitch(enabled)
			});
			toast.success(m.admin_saved(), { duration: 1500 });
		} catch (error) {
			if (isUnexpectedFailure(error)) Sentry.captureException(error);
			toast.error(m.admin_save_failed());
		} finally {
			saving = false;
		}
	}

	function requestEnabled(enabled: boolean) {
		if (enabled) void setEnabled(true);
		else confirmOpen = true;
	}

	onMount(load);

	const ratio = $derived(
		overview && overview.globalBudgetUsd > 0 ? overview.monthSpendUsd / overview.globalBudgetUsd : 0
	);
	const runStats = $derived(
		overview
			? [
					{ label: m.admin_claude_runs_queued(), value: overview.runs.queued },
					{ label: m.admin_claude_runs_running(), value: overview.runs.running },
					{ label: m.admin_claude_runs_retrying(), value: overview.runs.retryWait },
					{ label: m.admin_claude_runs_blocked(), value: overview.runs.blocked },
					{ label: m.admin_claude_runs_proposed(), value: overview.runs.proposed },
					{ label: m.admin_claude_runs_dismissed(), value: overview.runs.dismissedThisMonth }
				]
			: []
	);
</script>

<!-- Claude overview as a Ledger group: key status, the month's spend as a figure, runs, top users. -->
<section
	class="flex flex-col"
	data-testid="admin-claude-card"
	aria-labelledby="admin-claude-heading"
>
	<SectionHeader id="admin-claude-heading" title={m.admin_claude_title()} />
	{#if failed}
		<LoadFailed onRetry={load} />
	{:else if !overview}
		<p class="type-label py-6 text-ink-secondary" role="status">{m.favorites_loading()}</p>
	{:else}
		<p class="type-label flex flex-wrap gap-x-4 gap-y-1 pt-3">
			<span class={overview.configured ? 'text-positive' : 'font-medium text-destructive'}>
				{overview.configured ? m.admin_claude_configured() : m.admin_claude_not_configured()}
			</span>
			<span class={overview.openRouterConfigured ? 'text-positive' : 'text-ink-secondary'}>
				{overview.openRouterConfigured
					? m.admin_claude_openrouter_configured()
					: m.admin_claude_openrouter_not_configured()}
			</span>
		</p>

		<div class="pt-5 pb-2" data-testid="admin-claude-spend">
			<HeroNumber
				value={formatUsd(overview.monthSpendUsd)}
				size="figure"
				tone={ratio >= 0.9 ? 'destructive' : 'accent'}
				progress={overview.globalBudgetUsd > 0 ? Math.min(1, ratio) : null}
				progressLabel={m.admin_claude_title()}
				progressText={m.admin_claude_month_spend({
					spent: formatUsd(overview.monthSpendUsd),
					budget: formatUsd(overview.globalBudgetUsd)
				})}
				leftCaption={callsCaption}
				rightCaption={reservationsCaption}
			>
				{#snippet aside()}
					<span class="type-unit text-ink">
						<NumText
							format={(value) => m.ledger_foods_admin_of_budget({ budget: value })}
							value={formatUsd(overview?.globalBudgetUsd ?? 0)}
						/>
					</span>
				{/snippet}
			</HeroNumber>
		</div>

		<LedgerRow labelSize="body" class="min-h-14">
			{#snippet labelContent()}
				<Label for="admin-claude-kill-switch" class="type-body font-normal text-ink">
					{m.admin_claude_kill_switch()}
				</Label>
			{/snippet}
			{#snippet valueContent()}
				<Switch
					id="admin-claude-kill-switch"
					disabled={saving}
					bind:checked={() => overview?.enabled ?? false, requestEnabled}
				/>
			{/snippet}
		</LedgerRow>
		<LedgerRow label={m.admin_claude_model()}>
			{#snippet valueContent()}
				<span class="type-meta truncate text-ink-secondary" data-testid="admin-claude-model">
					{overview?.model}
				</span>
			{/snippet}
		</LedgerRow>

		<SectionHeader title={m.admin_claude_runs_title()} level={3} class="mt-7" />
		<dl class="grid grid-cols-3 gap-x-3.5 gap-y-4 pt-3 sm:grid-cols-6">
			{#each runStats as stat (stat.label)}
				<div class="flex min-w-0 flex-col gap-1">
					<dt class="text-xs break-words hyphens-auto text-ink-secondary">{stat.label}</dt>
					<dd class="type-value text-ink">{stat.value}</dd>
				</div>
			{/each}
		</dl>

		<SectionHeader title={m.admin_claude_top_users()} level={3} class="mt-7" />
		{#if overview.topUsers.length === 0}
			<p class="type-label py-3 text-ink-secondary">{m.admin_claude_top_users_empty()}</p>
		{:else}
			{#each overview.topUsers as user, index (user.userId ?? `deleted-${index}`)}
				<LedgerRow
					label={user.userId ? user.name || user.email || user.userId : '—'}
					href={user.userId ? `/admin/users/${user.userId}` : undefined}
				>
					{#snippet valueContent()}
						<span class="type-row-value text-right text-ink">
							{formatUsd(user.spendUsd)}
							<span class="text-ink-secondary"
								>· <MonoText text={m.admin_users_calls({ count: user.calls })} /></span
							>
						</span>
					{/snippet}
				</LedgerRow>
			{/each}
		{/if}
	{/if}
</section>

{#snippet callsCaption()}
	{#if overview}<MonoText text={m.admin_users_calls({ count: overview.monthCalls })} />{/if}
{/snippet}

{#snippet reservationsCaption()}
	{#if overview && overview.openReservations > 0}
		<MonoText text={m.admin_claude_open_reservations({ count: overview.openReservations })} />
	{/if}
{/snippet}

<AlertDialog.Root bind:open={confirmOpen}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title class="text-left">{m.admin_claude_kill_switch()}</AlertDialog.Title>
			<AlertDialog.Description>
				{m.admin_claude_kill_switch_confirm_off()}
			</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{m.cancel()}</AlertDialog.Cancel>
			<AlertDialog.Action
				class={buttonVariants({ variant: 'destructive' })}
				onclick={() => {
					confirmOpen = false;
					void setEnabled(false);
				}}
			>
				{m.admin_claude_kill_switch_stop()}
			</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
