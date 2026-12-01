<script lang="ts">
	import * as m from '$lib/paraglide/messages';
	import MonoText from '$lib/components/shared/MonoText.svelte';
	import type { AdminUserDetail } from './admin-api';
	import { formatDateTime, formatUsd, modelLabel, type ModelLabel } from './format';

	type Entry = AdminUserDetail['auditLog'][number];

	let {
		entries,
		defaultBudget,
		models,
		defaultModel
	}: {
		entries: Entry[];
		defaultBudget: number | null;
		models: ModelLabel[];
		defaultModel: string;
	} = $props();

	const actionLabels: Record<string, () => string> = {
		'claude_access.grant': () => m.admin_audit_claude_access_grant(),
		'claude_access.revoke': () => m.admin_audit_claude_access_revoke(),
		'claude_access.update': () => m.admin_audit_claude_access_update(),
		'admin.grant': () => m.admin_audit_admin_grant(),
		'admin.revoke': () => m.admin_audit_admin_revoke(),
		'settings.claude_enabled': () => m.admin_audit_settings_claude_enabled()
	};

	const budgetText = (value: unknown) =>
		typeof value === 'number'
			? formatUsd(value)
			: defaultBudget === null
				? '—'
				: m.admin_users_budget_default({ amount: formatUsd(defaultBudget) });

	const modelText = (value: unknown) =>
		typeof value === 'string'
			? modelLabel(models, value)
			: m.admin_user_model_default({ model: modelLabel(models, defaultModel) });

	const taskModelText = (value: unknown, chatModel: unknown) =>
		typeof value === 'string'
			? modelLabel(models, value)
			: m.admin_user_task_model_same({ model: modelText(chatModel) });

	function details(entry: Entry): string[] {
		const before = entry.before ?? {};
		const after = entry.after ?? {};
		const lines: string[] = [];
		if (!('monthlyBudgetUsd' in after)) return lines;
		if (before.monthlyBudgetUsd !== after.monthlyBudgetUsd) {
			lines.push(m.admin_audit_budget({ value: budgetText(after.monthlyBudgetUsd) }));
		}
		if ('model' in after && before.model !== after.model) {
			lines.push(m.admin_audit_model({ value: modelText(after.model) }));
		}
		if ((before.taskModel ?? null) !== (after.taskModel ?? null)) {
			lines.push(m.admin_audit_task_model({ value: taskModelText(after.taskModel, after.model) }));
		}
		if (before.note !== after.note && typeof after.note === 'string' && after.note) {
			lines.push(m.admin_audit_note({ value: after.note }));
		}
		return lines;
	}
</script>

{#if entries.length === 0}
	<p class="type-label py-4 text-ink-secondary">{m.admin_user_history_empty()}</p>
{:else}
	<!-- The audit log as ledger rows: action and time, who did it, what changed. -->
	<ol class="flex flex-col" data-testid="admin-audit-list">
		{#each entries as entry (entry.id)}
			<li class="flex flex-col gap-0.5 border-b border-hairline py-3">
				<div class="flex flex-wrap items-baseline justify-between gap-x-3">
					<span class="type-body-dense font-medium text-ink"
						>{actionLabels[entry.action]?.() ?? entry.action}</span
					>
					<span class="type-meta text-ink-secondary">{formatDateTime(entry.createdAt)}</span>
				</div>
				<div class="type-label text-ink-secondary">{entry.actorLabel}</div>
				{#each details(entry) as line (line)}
					<div class="type-label text-ink"><MonoText text={line} /></div>
				{/each}
			</li>
		{/each}
	</ol>
{/if}
