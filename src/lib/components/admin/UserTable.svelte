<script lang="ts">
	import { untrack } from 'svelte';
	import * as Sentry from '@sentry/sveltekit';
	import { toast } from 'svelte-sonner';
	import * as Avatar from '$lib/components/ui/avatar/index.js';
	import { Button } from '$lib/components/ui/button/index.js';
	import * as Select from '$lib/components/ui/select/index.js';
	import { Switch } from '$lib/components/ui/switch/index.js';
	import * as Table from '$lib/components/ui/table/index.js';
	import ListPagination from '$lib/components/shared/ListPagination.svelte';
	import NumText from '$lib/components/ledger/NumText.svelte';
	import OutlinedField from '$lib/components/ledger/OutlinedField.svelte';
	import SectionHeader from '$lib/components/ledger/SectionHeader.svelte';
	import LoadFailed from './LoadFailed.svelte';
	import ArrowDown from '@lucide/svelte/icons/arrow-down';
	import ArrowUp from '@lucide/svelte/icons/arrow-up';
	import ArrowUpDown from '@lucide/svelte/icons/arrow-up-down';
	import Search from '@lucide/svelte/icons/search';
	import * as m from '$lib/paraglide/messages';
	import {
		fetchUsers,
		isUnexpectedFailure,
		patchClaudeAccess,
		runOptimistic,
		type AdminClaudeAccessUpdate,
		type AdminUserAccessFilter,
		type AdminUserRow,
		type AdminUserSort
	} from './admin-api';
	import BudgetInput from './BudgetInput.svelte';
	import {
		formatDate,
		formatUsd,
		initialOf,
		listOf,
		modelListText,
		providerLabel,
		type ModelLabel
	} from './format';

	let { defaultBudget, models }: { defaultBudget: number | null; models: ModelLabel[] } = $props();

	const PER_PAGE = 25;

	let qInput = $state('');
	let q = $state('');
	let access = $state<NonNullable<AdminUserAccessFilter>>('all');
	let sort = $state<NonNullable<AdminUserSort>>('createdAt');
	let order = $state<'asc' | 'desc'>('desc');
	let page = $state(1);

	let rows = $state<AdminUserRow[]>([]);
	let total = $state(0);
	let loading = $state(true);
	let failed = $state(false);
	let saving = $state<string[]>([]);
	let sequence = 0;

	const accessOptions = $derived([
		{ value: 'all', label: m.admin_users_filter_all() },
		{ value: 'enabled', label: m.admin_users_filter_enabled() },
		{ value: 'disabled', label: m.admin_users_filter_disabled() }
	]);

	const sortOptions = $derived([
		{ value: 'createdAt', label: m.admin_users_col_created() },
		{ value: 'lastActiveAt', label: m.admin_users_col_last_active() },
		{ value: 'name', label: m.admin_users_col_user() },
		{ value: 'entryCount', label: m.admin_users_col_entries() },
		{ value: 'monthSpendUsd', label: m.admin_users_col_spend() }
	]);

	async function load(params: {
		q: string;
		access: typeof access;
		sort: typeof sort;
		order: typeof order;
		page: number;
	}) {
		const current = ++sequence;
		loading = true;
		failed = false;
		try {
			const result = await fetchUsers({
				q: params.q,
				access: params.access,
				sort: params.sort,
				order: params.order,
				limit: PER_PAGE,
				offset: (params.page - 1) * PER_PAGE
			});
			if (current !== sequence) return;
			rows = result.users;
			total = result.total;
		} catch (error) {
			if (current !== sequence) return;
			failed = true;
			if (isUnexpectedFailure(error)) Sentry.captureException(error);
		} finally {
			if (current === sequence) loading = false;
		}
	}

	$effect(() => {
		const value = qInput;
		const timer = setTimeout(() => {
			if (q !== value) {
				q = value;
				page = 1;
			}
		}, 300);
		return () => clearTimeout(timer);
	});

	$effect(() => {
		const params = { q, access, sort, order, page };
		untrack(() => void load(params));
	});

	function changeAccessFilter(value: string) {
		access = value as typeof access;
		page = 1;
	}

	function changeSort(value: string) {
		sort = value as typeof sort;
		page = 1;
	}

	function toggleSort(column: typeof sort) {
		if (sort === column) {
			order = order === 'asc' ? 'desc' : 'asc';
		} else {
			sort = column;
			order = column === 'name' ? 'asc' : 'desc';
		}
		page = 1;
	}

	function flipOrder() {
		order = order === 'asc' ? 'desc' : 'asc';
		page = 1;
	}

	async function update(
		row: AdminUserRow,
		body: AdminClaudeAccessUpdate,
		apply: () => void,
		rollback: () => void
	) {
		if (saving.includes(row.id)) return;
		saving = [...saving, row.id];
		try {
			const updated = await runOptimistic({
				apply,
				rollback,
				request: () => patchClaudeAccess(row.id, body)
			});
			row.claude.enabled = updated.enabled;
			row.claude.monthlyBudgetUsd = updated.monthlyBudgetUsd;
			row.claude.effectiveBudgetUsd = updated.effectiveBudgetUsd;
			row.claude.note = updated.note;
			toast.success(m.admin_saved(), { duration: 1500 });
		} catch (error) {
			if (isUnexpectedFailure(error)) Sentry.captureException(error);
			toast.error(m.admin_save_failed());
		} finally {
			saving = saving.filter((id) => id !== row.id);
		}
	}

	function setEnabled(row: AdminUserRow, enabled: boolean) {
		const previous = row.claude.enabled;
		return update(
			row,
			{ enabled },
			() => (row.claude.enabled = enabled),
			() => (row.claude.enabled = previous)
		);
	}

	function setBudget(row: AdminUserRow, monthlyBudgetUsd: number | null) {
		const previous = row.claude.monthlyBudgetUsd;
		return update(
			row,
			{ monthlyBudgetUsd },
			() => (row.claude.monthlyBudgetUsd = monthlyBudgetUsd),
			() => (row.claude.monthlyBudgetUsd = previous)
		);
	}

	const displayName = (row: AdminUserRow) => row.name || row.email || row.id;

	const sortIcon = (column: typeof sort) =>
		sort !== column ? ArrowUpDown : order === 'asc' ? ArrowUp : ArrowDown;
</script>

{#snippet userCell(row: AdminUserRow)}
	<div class="flex min-w-0 items-center gap-3">
		<Avatar.Root class="size-9 shrink-0">
			{#if row.avatarUrl}
				<Avatar.Image src={row.avatarUrl} alt={row.name ?? row.email ?? ''} />
			{/if}
			<Avatar.Fallback>{initialOf(row)}</Avatar.Fallback>
		</Avatar.Root>
		<div class="flex min-w-0 flex-col gap-0.5">
			<a
				href="/admin/users/{row.id}"
				class="type-body-dense truncate font-medium text-ink hover:underline"
				data-testid="admin-user-link"
			>
				{row.name || row.email || row.id}
			</a>
			{#if row.name && row.email}
				<span class="type-label truncate text-ink-secondary">{row.email}</span>
			{/if}
		</div>
		{#if row.isAdmin}
			<span
				class="type-label shrink-0 rounded-[6px] border border-hairline px-1.5 py-0.5 font-medium text-ink"
				>{m.nav_admin()}</span
			>
		{/if}
	</div>
{/snippet}

{#snippet providerList(row: AdminUserRow)}
	{#if row.providers.length > 0}
		<p class="type-label text-ink-secondary">{row.providers.map(providerLabel).join(' · ')}</p>
	{/if}
	{#if row.claude.enabled && models.length > 0}
		<p class="type-label text-ink-secondary" data-testid="admin-user-models">
			{m.admin_users_models({
				models:
					modelListText(models, listOf(row.claude.model, row.claude.fallbackModels)) ||
					m.admin_audit_models_default()
			})}
		</p>
	{/if}
{/snippet}

{#snippet accessSwitch(row: AdminUserRow)}
	<Switch
		aria-label={m.admin_users_access_for({ user: displayName(row) })}
		disabled={saving.includes(row.id)}
		bind:checked={() => row.claude.enabled, (value) => void setEnabled(row, value)}
	/>
{/snippet}

{#snippet budgetField(row: AdminUserRow, className: string)}
	<BudgetInput
		value={row.claude.monthlyBudgetUsd}
		{defaultBudget}
		label={m.admin_users_budget_for({ user: displayName(row) })}
		disabled={saving.includes(row.id)}
		class={className}
		onSave={(value) => setBudget(row, value)}
	/>
{/snippet}

{#snippet spend(row: AdminUserRow)}
	<span class="type-row-value text-ink">{formatUsd(row.claude.monthSpendUsd)}</span>
	<span class="type-label block text-ink-secondary">
		<NumText text={m.admin_users_calls({ count: row.claude.monthCalls })} />
	</span>
{/snippet}

{#snippet sortHeader(column: typeof sort, label: string, align: 'left' | 'right' = 'left')}
	{@const Icon = sortIcon(column)}
	<button
		type="button"
		class="type-eyebrow -mx-2 inline-flex min-h-9 items-center gap-1 rounded-md px-2 py-1 hover:bg-raised {sort ===
		column
			? 'text-ink'
			: 'text-ink-secondary'} {align === 'right' ? 'ml-auto text-right' : 'text-left'}"
		aria-label="{m.admin_users_sort_by()}: {label}"
		onclick={() => toggleSort(column)}
	>
		{label}
		<Icon class="size-3.5 {sort === column ? '' : 'opacity-50'}" />
	</button>
{/snippet}

<!-- The user list as a Ledger group: search and filters, ledger rows on a phone, a Ledger table from xl up. -->
<section class="flex flex-col" data-testid="admin-user-list" aria-labelledby="admin-users-heading">
	<SectionHeader id="admin-users-heading" title={m.admin_users_title()} {total} />

	<div class="flex flex-col gap-2 pt-4 pb-2 sm:flex-row sm:flex-wrap">
		<OutlinedField
			class="min-w-0 sm:min-w-64 sm:flex-1"
			icon={Search}
			bind:value={qInput}
			type="search"
			placeholder={m.admin_users_search()}
			label={m.admin_users_search()}
		/>
		<Select.Root type="single" value={access} onValueChange={changeAccessFilter}>
			<Select.Trigger class="h-12 w-full sm:w-56" aria-label={m.admin_users_col_access()}>
				<span>{accessOptions.find((o) => o.value === access)?.label}</span>
			</Select.Trigger>
			<Select.Content>
				{#each accessOptions as option (option.value)}
					<Select.Item value={option.value}>{option.label}</Select.Item>
				{/each}
			</Select.Content>
		</Select.Root>
		<div class="flex gap-2 xl:hidden">
			<Select.Root type="single" value={sort} onValueChange={changeSort}>
				<Select.Trigger class="h-12 flex-1 sm:w-48" aria-label={m.admin_users_sort_by()}>
					<span>{sortOptions.find((o) => o.value === sort)?.label}</span>
				</Select.Trigger>
				<Select.Content>
					{#each sortOptions as option (option.value)}
						<Select.Item value={option.value}>{option.label}</Select.Item>
					{/each}
				</Select.Content>
			</Select.Root>
			<Button
				variant="outline"
				size="icon"
				class="size-12"
				aria-label={m.admin_users_sort_order()}
				onclick={flipOrder}
			>
				{#if order === 'asc'}
					<ArrowUp class="size-4" />
				{:else}
					<ArrowDown class="size-4" />
				{/if}
			</Button>
		</div>
	</div>

	{#if failed}
		<LoadFailed onRetry={() => load({ q, access, sort, order, page })} />
	{:else if loading && rows.length === 0}
		<p class="type-label py-6 text-ink-secondary" role="status">{m.favorites_loading()}</p>
	{:else if rows.length === 0}
		<p class="type-label py-6 text-ink-secondary">{m.admin_users_empty()}</p>
	{:else}
		<ul
			class="grid gap-x-14 transition-opacity md:grid-cols-2 xl:hidden"
			class:opacity-60={loading}
		>
			{#each rows as row (row.id)}
				<li
					class="flex flex-col gap-2.5 border-b border-hairline py-3.5"
					data-testid="admin-user-card"
				>
					<div class="flex items-center justify-between gap-3">
						{@render userCell(row)}
						{@render accessSwitch(row)}
					</div>
					{@render providerList(row)}
					<dl class="grid grid-cols-2 gap-x-4 gap-y-2.5">
						<div class="flex flex-col gap-0.5">
							<dt class="text-xs text-ink-secondary">{m.admin_users_col_created()}</dt>
							<dd class="type-row-value text-ink">
								{row.createdAt ? formatDate(row.createdAt) : m.admin_users_never()}
							</dd>
						</div>
						<div class="flex flex-col gap-0.5">
							<dt class="text-xs text-ink-secondary">{m.admin_users_col_last_active()}</dt>
							<dd class="type-row-value text-ink">
								{row.lastActiveAt ? formatDate(row.lastActiveAt) : m.admin_users_never()}
							</dd>
						</div>
						<div class="flex flex-col gap-0.5">
							<dt class="text-xs text-ink-secondary">{m.admin_users_col_entries()}</dt>
							<dd class="type-row-value text-ink">{row.entryCount}</dd>
						</div>
						<div class="flex flex-col gap-0.5">
							<dt class="text-xs text-ink-secondary">{m.admin_users_col_open_tasks()}</dt>
							<dd class="type-row-value text-ink">{row.openAiTaskCount}</dd>
						</div>
						<div class="flex flex-col gap-0.5">
							<dt class="text-xs text-ink-secondary">{m.admin_users_col_spend()}</dt>
							<dd>{@render spend(row)}</dd>
						</div>
						<div class="flex flex-col gap-1">
							<dt class="text-xs text-ink-secondary">{m.admin_users_col_budget()}</dt>
							<dd>{@render budgetField(row, 'h-10 w-full max-w-44 px-3 text-sm')}</dd>
						</div>
					</dl>
				</li>
			{/each}
		</ul>

		<div class="hidden xl:block" class:opacity-60={loading}>
			<Table.Root>
				<Table.Header>
					<Table.Row class="hover:[&>th]:bg-transparent">
						<Table.Head>{@render sortHeader('name', m.admin_users_col_user())}</Table.Head>
						<Table.Head>{@render sortHeader('createdAt', m.admin_users_col_created())}</Table.Head>
						<Table.Head>
							{@render sortHeader('lastActiveAt', m.admin_users_col_last_active())}
						</Table.Head>
						<Table.Head class="text-right">
							{@render sortHeader('entryCount', m.admin_users_col_entries(), 'right')}
						</Table.Head>
						<Table.Head class="w-20 text-right whitespace-normal"
							>{m.admin_users_col_open_tasks()}</Table.Head
						>
						<Table.Head>{m.admin_users_col_access()}</Table.Head>
						<Table.Head class="w-28 text-right whitespace-normal">
							{@render sortHeader('monthSpendUsd', m.admin_users_col_spend(), 'right')}
						</Table.Head>
						<Table.Head class="text-right">{m.admin_users_col_budget()}</Table.Head>
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each rows as row (row.id)}
						<Table.Row data-testid="admin-user-row">
							<Table.Cell class="max-w-72 py-3">
								<div class="flex flex-col gap-1">
									{@render userCell(row)}
									{@render providerList(row)}
								</div>
							</Table.Cell>
							<Table.Cell class="type-row-value">
								{row.createdAt ? formatDate(row.createdAt) : m.admin_users_never()}
							</Table.Cell>
							<Table.Cell class="type-row-value">
								{row.lastActiveAt ? formatDate(row.lastActiveAt) : m.admin_users_never()}
							</Table.Cell>
							<Table.Cell class="type-row-value text-right">{row.entryCount}</Table.Cell>
							<Table.Cell class="type-row-value text-right">{row.openAiTaskCount}</Table.Cell>
							<Table.Cell>{@render accessSwitch(row)}</Table.Cell>
							<Table.Cell class="text-right">{@render spend(row)}</Table.Cell>
							<Table.Cell class="text-right">
								<div class="flex justify-end">
									{@render budgetField(row, 'h-10 w-44 px-3 text-right text-sm')}
								</div>
							</Table.Cell>
						</Table.Row>
					{/each}
				</Table.Body>
			</Table.Root>
		</div>

		<ListPagination count={total} perPage={PER_PAGE} bind:page />
	{/if}
</section>
