<script lang="ts">
	import { untrack } from 'svelte';
	import { page } from '$app/state';
	import * as Sentry from '@sentry/sveltekit';
	import { toast } from 'svelte-sonner';
	import * as Avatar from '$lib/components/ui/avatar/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import ScreenHeader from '$lib/components/ledger/ScreenHeader.svelte';
	import SectionHeader from '$lib/components/ledger/SectionHeader.svelte';
	import LedgerSection from '$lib/components/ledger/LedgerSection.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import SegmentedRange from '$lib/components/ledger/SegmentedRange.svelte';
	import NumText from '$lib/components/ledger/NumText.svelte';
	import LoadFailed from '$lib/components/admin/LoadFailed.svelte';
	import AccessDialog from '$lib/components/admin/AccessDialog.svelte';
	import ModelListEditor from '$lib/components/admin/ModelListEditor.svelte';
	import AccessHistory from '$lib/components/admin/AccessHistory.svelte';
	import MergeAccountsDialog from '$lib/components/admin/MergeAccountsDialog.svelte';
	import BudgetInput from '$lib/components/admin/BudgetInput.svelte';
	import RecentCallsTable from '$lib/components/admin/RecentCallsTable.svelte';
	import UserUsageChart from '$lib/components/admin/UserUsageChart.svelte';
	import {
		fetchUserDetail,
		AdminRequestError,
		isUnexpectedFailure,
		patchClaudeAccess,
		runOptimistic,
		type AdminClaudeAccessUpdate,
		type AdminUserDetail
	} from '$lib/components/admin/admin-api';
	import {
		formatDate,
		formatUsd,
		initialOf,
		listOf,
		modelListText,
		signInText
	} from '$lib/components/admin/format';
	import * as m from '$lib/paraglide/messages';

	const RANGES = [7, 30, 90];

	const id = $derived(page.params.id ?? '');

	let detail = $state<AdminUserDetail | null>(null);
	let days = $state(30);
	let failed = $state(false);
	let notFound = $state(false);
	let saving = $state(false);
	let dialogOpen = $state(false);
	let mergeOpen = $state(false);
	let defaultBudget = $state<number | null>(null);
	let sequence = 0;

	async function load(userId: string, range: number) {
		const current = ++sequence;
		failed = false;
		notFound = false;
		try {
			const result = await fetchUserDetail(userId, range);
			if (current !== sequence) return;
			detail = result;
			learnDefaultBudget(result.user.claude);
		} catch (error) {
			if (current !== sequence) return;
			if (error instanceof AdminRequestError && error.status === 404) {
				notFound = true;
				return;
			}
			failed = true;
			if (isUnexpectedFailure(error)) Sentry.captureException(error);
		}
	}

	function learnDefaultBudget(claude: {
		monthlyBudgetUsd: number | null;
		effectiveBudgetUsd: number;
	}) {
		if (claude.monthlyBudgetUsd === null) defaultBudget = claude.effectiveBudgetUsd;
	}

	$effect(() => {
		const userId = id;
		untrack(() => {
			detail = null;
			defaultBudget = null;
			void load(userId, days);
		});
	});

	function changeRange(value: string) {
		days = Number(value);
		void load(id, days);
	}

	async function save(body: AdminClaudeAccessUpdate, apply: () => void, rollback: () => void) {
		if (!detail || saving) return false;
		saving = true;
		try {
			const access = await runOptimistic({
				apply,
				rollback,
				request: () => patchClaudeAccess(id, body)
			});
			detail.user.claude.enabled = access.enabled;
			detail.user.claude.monthlyBudgetUsd = access.monthlyBudgetUsd;
			detail.user.claude.effectiveBudgetUsd = access.effectiveBudgetUsd;
			detail.user.claude.note = access.note;
			detail.user.claude.model = access.model;
			detail.user.claude.fallbackModels = access.fallbackModels;
			detail.user.claude.effectiveModel = access.effectiveModel;
			detail.user.claude.taskModel = access.taskModel;
			detail.user.claude.taskFallbackModels = access.taskFallbackModels;
			detail.user.claude.effectiveTaskModel = access.effectiveTaskModel;
			learnDefaultBudget(detail.user.claude);
			toast.success(m.admin_saved(), { duration: 1500 });
			void load(id, days);
			return true;
		} catch (error) {
			if (isUnexpectedFailure(error)) Sentry.captureException(error);
			toast.error(m.admin_save_failed());
			return false;
		} finally {
			saving = false;
		}
	}

	async function confirmAccess(note: string | null) {
		if (!detail) return;
		const ok = await save(
			{ enabled: !detail.user.claude.enabled, note },
			() => {},
			() => {}
		);
		if (ok) dialogOpen = false;
	}

	async function saveBudget(monthlyBudgetUsd: number | null) {
		if (!detail) return;
		const claude = detail.user.claude;
		const previous = claude.monthlyBudgetUsd;
		await save(
			{ monthlyBudgetUsd },
			() => (claude.monthlyBudgetUsd = monthlyBudgetUsd),
			() => (claude.monthlyBudgetUsd = previous)
		);
	}

	// The editor holds the draft, so a refused list stays there to be corrected.
	const saveModels = ([model = null, ...fallbackModels]: (string | null)[]) =>
		save(
			{ model, fallbackModels: fallbackModels as string[] },
			() => {},
			() => {}
		);

	const saveTaskModels = ([taskModel = null, ...taskFallbackModels]: (string | null)[]) =>
		save(
			{ taskModel, taskFallbackModels: taskFallbackModels as string[] },
			() => {},
			() => {}
		);

	// 7d / 30d / 90d, as on Insights; the spoken label keeps "Last 30 days".
	const rangeShort: Record<number, () => string> = {
		7: () => m.ledger_range_7_short(),
		30: () => m.ledger_range_30_short(),
		90: () => m.ledger_range_90_short()
	};
	const rangeOptions = $derived(
		RANGES.map((range) => ({
			value: String(range),
			label: rangeShort[range](),
			description: m.admin_user_usage_range({ days: range })
		}))
	);
</script>

<!--
	One user as Ledger groups: the account and Claude access side by side from
	lg up, then the model lists of the chat and of AI tasks, daily usage with a range control, recent calls and the history.
-->
<div class="flex flex-col gap-[22px]">
	{#if failed}
		<ScreenHeader title={m.admin_users_title()} backHref="/admin" backLabel={m.admin_title()} />
		<LoadFailed onRetry={() => load(id, days)} />
	{:else if notFound}
		<ScreenHeader title={m.admin_users_title()} backHref="/admin" backLabel={m.admin_title()} />
		<p class="type-label py-6 text-ink-secondary">{m.admin_users_empty()}</p>
	{:else if !detail}
		<ScreenHeader title={m.admin_users_title()} backHref="/admin" backLabel={m.admin_title()} />
		<p class="type-label py-6 text-ink-secondary" role="status">{m.favorites_loading()}</p>
	{:else}
		{@const user = detail.user}
		{@const { models } = detail}
		{@const defaultModels = detail.defaultModels ?? [detail.defaultModel]}
		{@const chatModels = listOf(user.claude.model, user.claude.fallbackModels)}
		{@const taskModels = listOf(user.claude.taskModel, user.claude.taskFallbackModels)}
		<ScreenHeader
			backHref="/admin"
			backLabel={m.admin_title()}
			eyebrow={m.admin_users_title()}
			title={user.name || user.email || user.id}
		>
			{#snippet actions()}
				<Avatar.Root class="mr-3 size-10">
					{#if user.avatarUrl}
						<Avatar.Image src={user.avatarUrl} alt="" />
					{/if}
					<Avatar.Fallback>{initialOf(user)}</Avatar.Fallback>
				</Avatar.Root>
			{/snippet}
			{#if user.name && user.email}
				<p class="type-label -mt-2 truncate pl-9 text-ink-secondary">{user.email}</p>
			{/if}
		</ScreenHeader>

		<div class="grid items-start gap-x-14 gap-y-[22px] lg:grid-cols-2">
			<LedgerSection id="admin-user-account" title={m.ledger_account()}>
				<div data-testid="admin-user-header" class="contents">
					<LedgerRow
						label={m.admin_users_col_created()}
						value={user.createdAt ? formatDate(user.createdAt) : m.admin_users_never()}
					/>
					<LedgerRow
						label={m.admin_users_col_last_active()}
						value={user.lastActiveAt ? formatDate(user.lastActiveAt) : m.admin_users_never()}
					/>
					<LedgerRow label={m.admin_users_col_entries()} value={user.entryCount} />
					<LedgerRow label={m.admin_users_col_open_tasks()} value={user.openAiTaskCount} />
					{#if user.providers.length > 0}
						<LedgerRow label={m.ledger_foods_admin_sign_in()}>
							{#snippet valueContent()}
								<span class="type-label text-right text-ink-secondary">
									{signInText(user.providers)}
								</span>
							{/snippet}
						</LedgerRow>
					{/if}
					{#if user.isAdmin}
						<LedgerRow label={m.ledger_foods_admin_role()} value={m.nav_admin()} valueTone="ink" />
					{/if}
					<LedgerRow label={m.admin_merge_row()} class="min-h-14">
						{#snippet valueContent()}
							<Button variant="outline" size="sm" onclick={() => (mergeOpen = true)}>
								{m.admin_merge_action()}
							</Button>
						{/snippet}
					</LedgerRow>
				</div>
			</LedgerSection>

			<LedgerSection id="admin-user-claude" title={m.admin_claude_title()}>
				<LedgerRow label={m.admin_users_col_access()} class="min-h-14">
					{#snippet valueContent()}
						<span class="flex items-center gap-3">
							<span
								class="type-label {user.claude.enabled
									? 'font-medium text-positive'
									: 'text-ink-secondary'}"
							>
								{user.claude.enabled
									? m.admin_users_filter_enabled()
									: m.admin_users_filter_disabled()}
							</span>
							<Button
								variant={user.claude.enabled ? 'destructive' : 'default'}
								size="sm"
								disabled={saving}
								onclick={() => (dialogOpen = true)}
							>
								{user.claude.enabled ? m.admin_user_revoke() : m.admin_user_grant()}
							</Button>
						</span>
					{/snippet}
				</LedgerRow>
				<LedgerRow label={m.admin_users_col_spend()}>
					{#snippet valueContent()}
						<span class="type-row-value text-right text-ink">
							{formatUsd(user.claude.monthSpendUsd)}
							<span class="text-ink-secondary"
								>· <NumText text={m.admin_users_calls({ count: user.claude.monthCalls })} /></span
							>
						</span>
					{/snippet}
				</LedgerRow>
				<LedgerRow label={m.admin_users_col_budget()} class="min-h-14">
					{#snippet valueContent()}
						<BudgetInput
							value={user.claude.monthlyBudgetUsd}
							{defaultBudget}
							disabled={saving}
							class="h-10 w-44 px-3 text-right text-sm"
							onSave={saveBudget}
						/>
					{/snippet}
				</LedgerRow>
				<div class="flex flex-col gap-1 border-b border-hairline py-3">
					<p class="type-body-dense text-ink">{m.admin_user_note()}</p>
					<p class="type-label break-words text-ink-secondary">{user.claude.note || '—'}</p>
				</div>
			</LedgerSection>
		</div>

		<section class="mt-2 flex flex-col" aria-label={m.admin_claude_models()}>
			<p class="type-label pb-4 text-ink-secondary">{m.admin_model_list_hint()}</p>
			<div class="grid items-start gap-x-14 gap-y-[22px] lg:grid-cols-2">
				<LedgerSection id="admin-user-models" title={m.admin_user_model()}>
					<ModelListEditor
						label={m.admin_user_model()}
						value={chatModels}
						inherited={{
							text: m.admin_model_list_default({ models: modelListText(models, defaultModels) }),
							resetLabel: m.admin_model_list_use_default()
						}}
						{models}
						disabled={saving}
						testid="admin-user-model"
						onSave={saveModels}
					/>
				</LedgerSection>
				<LedgerSection id="admin-user-task-models" title={m.admin_user_task_model()}>
					<ModelListEditor
						label={m.admin_user_task_model()}
						value={taskModels}
						inherited={{
							text: m.admin_model_list_same({
								models: modelListText(models, chatModels.length > 0 ? chatModels : defaultModels)
							}),
							resetLabel: m.admin_model_list_use_chat()
						}}
						{models}
						disabled={saving}
						testid="admin-user-task-model"
						onSave={saveTaskModels}
					/>
				</LedgerSection>
			</div>
		</section>

		<section class="mt-2 flex flex-col gap-4" aria-labelledby="admin-user-usage-heading">
			<SectionHeader id="admin-user-usage-heading" title={m.admin_user_usage_title()}>
				{#snippet trailing()}
					<SegmentedRange
						options={rangeOptions}
						value={String(days)}
						onChange={changeRange}
						label={m.admin_user_usage_title()}
						class="mb-1.5"
					/>
				{/snippet}
			</SectionHeader>
			<UserUsageChart usage={detail.dailyUsage} />
		</section>

		<LedgerSection id="admin-user-calls" title={m.admin_user_calls_title()} class="mt-2">
			<RecentCallsTable calls={detail.recentCalls} />
		</LedgerSection>

		<LedgerSection id="admin-user-history" title={m.admin_user_history_title()} class="mt-2">
			<AccessHistory entries={detail.auditLog} {defaultBudget} {models} />
		</LedgerSection>

		<AccessDialog
			bind:open={dialogOpen}
			grant={!user.claude.enabled}
			note={user.claude.note}
			{saving}
			onConfirm={confirmAccess}
		/>
		<MergeAccountsDialog bind:open={mergeOpen} {user} onMerged={() => load(id, days)} />
	{/if}
</div>
