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
	import MonoText from '$lib/components/shared/MonoText.svelte';
	import LoadFailed from '$lib/components/admin/LoadFailed.svelte';
	import AccessDialog from '$lib/components/admin/AccessDialog.svelte';
	import ModelSelect from '$lib/components/admin/ModelSelect.svelte';
	import AccessHistory from '$lib/components/admin/AccessHistory.svelte';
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
		modelLabel,
		modelLabels,
		providerLabel
	} from '$lib/components/admin/format';
	import * as m from '$lib/paraglide/messages';

	const RANGES = [7, 30, 90];
	const DEFAULT_MODEL = 'default';
	const SAME_AS_CHAT = 'same';

	const id = $derived(page.params.id ?? '');

	let detail = $state<AdminUserDetail | null>(null);
	let days = $state(30);
	let failed = $state(false);
	let notFound = $state(false);
	let saving = $state(false);
	let dialogOpen = $state(false);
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
			detail.user.claude.effectiveModel = access.effectiveModel;
			detail.user.claude.taskModel = access.taskModel;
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

	async function saveModel(value: string) {
		if (!detail) return;
		const claude = detail.user.claude;
		const model = value === DEFAULT_MODEL ? null : value;
		if (model === claude.model) return;
		const previous = claude.model;
		await save(
			{ model },
			() => (claude.model = model),
			() => (claude.model = previous)
		);
	}

	async function saveTaskModel(value: string) {
		if (!detail) return;
		const claude = detail.user.claude;
		const taskModel = value === SAME_AS_CHAT ? null : value;
		if (taskModel === (claude.taskModel ?? null)) return;
		const previous = claude.taskModel ?? null;
		await save(
			{ taskModel },
			() => (claude.taskModel = taskModel),
			() => (claude.taskModel = previous)
		);
	}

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
	lg up, then daily usage with a range control, recent calls and the history.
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
		{@const { models, defaultModel } = detail}
		{@const labels = modelLabels(detail)}
		{@const selectedModel =
			models.find((model) => model.id === user.claude.model)?.id ?? DEFAULT_MODEL}
		{@const selectedTaskModel =
			models.find((model) => model.id === user.claude.taskModel)?.id ?? SAME_AS_CHAT}
		{@const defaultOption = models.find((model) => model.id === defaultModel)}
		{@const chatModel = models.find((model) => model.id === user.claude.effectiveModel)}
		{@const defaultModelText = m.admin_user_model_default({
			model: modelLabel(labels, defaultModel)
		})}
		{@const sameAsChatText = m.admin_user_task_model_same({
			model: modelLabel(labels, user.claude.effectiveModel)
		})}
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
									{user.providers.map(providerLabel).join(' · ')}
								</span>
							{/snippet}
						</LedgerRow>
					{/if}
					{#if user.isAdmin}
						<LedgerRow label={m.ledger_foods_admin_role()} value={m.nav_admin()} valueTone="ink" />
					{/if}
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
								>· <MonoText text={m.admin_users_calls({ count: user.claude.monthCalls })} /></span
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
				<div class="flex flex-col gap-2 border-b border-hairline py-3">
					<p class="type-body-dense text-ink">{m.admin_user_model()}</p>
					<ModelSelect
						value={selectedModel}
						fallbackValue={DEFAULT_MODEL}
						fallbackText={defaultModelText}
						fallbackModel={defaultOption}
						{models}
						{labels}
						label={m.admin_user_model()}
						disabled={saving}
						testid="admin-user-model"
						onValueChange={saveModel}
					/>
				</div>
				<div class="flex flex-col gap-2 border-b border-hairline py-3">
					<p class="type-body-dense text-ink">{m.admin_user_task_model()}</p>
					<ModelSelect
						value={selectedTaskModel}
						fallbackValue={SAME_AS_CHAT}
						fallbackText={sameAsChatText}
						fallbackModel={chatModel}
						{models}
						{labels}
						label={m.admin_user_task_model()}
						disabled={saving}
						testid="admin-user-task-model"
						onValueChange={saveTaskModel}
					/>
				</div>
				<div class="flex flex-col gap-1 border-b border-hairline py-3">
					<p class="type-body-dense text-ink">{m.admin_user_note()}</p>
					<p class="type-label break-words text-ink-secondary">{user.claude.note || '—'}</p>
				</div>
			</LedgerSection>
		</div>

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
			<AccessHistory entries={detail.auditLog} {defaultBudget} models={labels} {defaultModel} />
		</LedgerSection>

		<AccessDialog
			bind:open={dialogOpen}
			grant={!user.claude.enabled}
			note={user.claude.note}
			{saving}
			onConfirm={confirmAccess}
		/>
	{/if}
</div>
