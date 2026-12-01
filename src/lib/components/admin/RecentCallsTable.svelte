<script lang="ts">
	import * as Table from '$lib/components/ui/table/index.js';
	import { cn } from '$lib/utils';
	import * as m from '$lib/paraglide/messages';
	import type { AdminUserDetail } from './admin-api';
	import { formatDateTime, formatUsd } from './format';

	type Call = AdminUserDetail['recentCalls'][number];

	let { calls }: { calls: Call[] } = $props();

	const statusLabels: Record<string, () => string> = {
		succeeded: () => m.admin_call_status_succeeded(),
		failed: () => m.admin_call_status_failed(),
		reserved: () => m.admin_call_status_reserved(),
		abandoned: () => m.admin_call_status_abandoned()
	};

	const taskStatusLabels: Record<string, () => string> = {
		pending: () => m.ai_tasks_status_pending(),
		completed: () => m.ai_tasks_status_completed(),
		dismissed: () => m.ai_tasks_status_dismissed()
	};

	const statusLabel = (status: string) => statusLabels[status]?.() ?? status;
	const taskStatusLabel = (status: string) => taskStatusLabels[status]?.() ?? status;

	// Status as text: quiet when it went through, the destructive colour when it did not.
	const statusTone = (status: string) =>
		status === 'succeeded'
			? 'text-ink-secondary'
			: status === 'reserved'
				? 'text-ink'
				: 'text-destructive';

	const tokens = (call: Call) =>
		m.admin_user_tokens({
			input: call.inputTokens,
			output: call.outputTokens,
			cached: call.cacheReadInputTokens + call.cacheCreationInputTokens
		});
</script>

{#if calls.length === 0}
	<p class="type-label py-4 text-ink-secondary">{m.admin_user_calls_empty()}</p>
{:else}
	<!-- Ledger rows on a phone, a Ledger table from xl up. -->
	<ul class="flex flex-col xl:hidden">
		{#each calls as call (call.id)}
			<li class="flex flex-col gap-1 border-b border-hairline py-3" data-testid="admin-call-card">
				<div class="flex items-baseline justify-between gap-3">
					<span class="type-meta text-ink-secondary">{formatDateTime(call.createdAt)}</span>
					<span class={cn('type-label font-medium', statusTone(call.status))}>
						{statusLabel(call.status)}
					</span>
				</div>
				<div class="flex items-baseline justify-between gap-3">
					<span class="type-body-dense min-w-0 truncate text-ink"
						>{call.feature} <span class="type-meta text-ink-secondary">· {call.model}</span></span
					>
					<span class="type-row-value shrink-0 font-semibold text-ink"
						>{formatUsd(call.costUsd)}</span
					>
				</div>
				<div class="type-meta text-ink-secondary">{tokens(call)}</div>
				{#if call.aiTaskStatus}
					<div class="type-label text-ink-secondary">
						{m.admin_user_col_task()}: {taskStatusLabel(call.aiTaskStatus)}
					</div>
				{/if}
				{#if call.errorCode}
					<div class="type-meta text-destructive">{call.errorCode}</div>
				{/if}
			</li>
		{/each}
	</ul>

	<div class="hidden xl:block">
		<Table.Root>
			<Table.Header>
				<Table.Row class="hover:[&>th]:bg-transparent">
					<Table.Head>{m.admin_user_col_time()}</Table.Head>
					<Table.Head>{m.admin_user_col_feature()}</Table.Head>
					<Table.Head>{m.admin_user_col_model()}</Table.Head>
					<Table.Head>{m.admin_user_col_status()}</Table.Head>
					<Table.Head>{m.admin_user_col_tokens()}</Table.Head>
					<Table.Head class="text-right">{m.admin_user_col_cost()}</Table.Head>
					<Table.Head>{m.admin_user_col_task()}</Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each calls as call (call.id)}
					<Table.Row data-testid="admin-call-row">
						<Table.Cell class="type-row-value">{formatDateTime(call.createdAt)}</Table.Cell>
						<Table.Cell>{call.feature}</Table.Cell>
						<Table.Cell class="type-meta text-ink-secondary">{call.model}</Table.Cell>
						<Table.Cell>
							<div class="flex flex-col items-start gap-0.5">
								<span class={cn('type-label font-medium', statusTone(call.status))}>
									{statusLabel(call.status)}
								</span>
								{#if call.errorCode}
									<span class="type-meta text-destructive">{call.errorCode}</span>
								{/if}
							</div>
						</Table.Cell>
						<Table.Cell class="type-meta text-ink-secondary">{tokens(call)}</Table.Cell>
						<Table.Cell class="type-row-value text-right">{formatUsd(call.costUsd)}</Table.Cell>
						<Table.Cell class="type-label text-ink-secondary">
							{call.aiTaskStatus ? taskStatusLabel(call.aiTaskStatus) : '—'}
						</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
	</div>
{/if}
