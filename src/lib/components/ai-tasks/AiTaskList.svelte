<script lang="ts">
	import AiTaskCard from '$lib/components/ai-tasks/AiTaskCard.svelte';
	import UnderlineTabs from '$lib/components/ledger/UnderlineTabs.svelte';
	import EmptyState from '$lib/components/ledger/EmptyState.svelte';
	import type { AiTask } from '$lib/services/ai-task-service.svelte';
	import { hasUnreadReply, isCorrectionActive } from '$lib/utils/claude-tasks';
	import * as m from '$lib/paraglide/messages';
	import ListPagination from '$lib/components/shared/ListPagination.svelte';

	type Props = {
		tasks: AiTask[];
		onEdit?: (task: AiTask) => void;
		onDismiss?: (id: string) => void | Promise<void>;
		onDelete: (id: string) => void;
		/** Something is listed above already, so nothing here is not "nothing yet". */
		quietWhenEmpty?: boolean;
	};

	let { tasks, onEdit, onDismiss, onDelete, quietWhenEmpty = false }: Props = $props();

	type TabId = 'pending' | 'completed' | 'dismissed';

	const pending = $derived(tasks.filter((t) => t.status === 'pending'));
	const dismissed = $derived(tasks.filter((t) => t.status === 'dismissed'));
	const completed = $derived(tasks.filter((t) => t.status === 'completed'));
	const dismissedNews = $derived(dismissed.some((t) => !t.acknowledgedAt));
	// A reply in progress or an answer not read yet keeps its task in view.
	const completedNews = $derived(
		completed.some((task) => isCorrectionActive(task) || hasUnreadReply(task))
	);

	const PER_PAGE = 10;
	let pages = $state<Record<TabId, number>>({ pending: 1, completed: 1, dismissed: 1 });
	const pageOf = (list: AiTask[], page: number) =>
		list.slice((page - 1) * PER_PAGE, page * PER_PAGE);

	let tab = $state<TabId>('pending');
	let picked = false;
	// News is not hidden behind a tab: with nothing pending, open the tab that has it.
	$effect(() => {
		if (picked || tasks.length === 0) return;
		picked = true;
		if (pending.length > 0) return;
		if (dismissedNews) tab = 'dismissed';
		else if (completedNews) tab = 'completed';
	});

	const tabs = $derived([
		{ id: 'pending', label: m.ai_tasks_pending_title(), count: pending.length },
		{ id: 'completed', label: m.ai_tasks_status_completed(), count: completed.length },
		{ id: 'dismissed', label: m.ai_tasks_status_dismissed(), count: dismissed.length }
	]);

	const lists = $derived<Record<TabId, AiTask[]>>({ pending, completed, dismissed });
	const emptyText: Record<TabId, () => string> = {
		pending: () => m.ai_tasks_pending_empty(),
		completed: () => m.ledger_settings_ai_completed_empty(),
		dismissed: () => m.ledger_settings_ai_dismissed_empty()
	};
</script>

{#if tasks.length === 0}
	{#if !quietWhenEmpty}
		<EmptyState title={m.ai_tasks_empty_title()} message={m.ai_tasks_empty_description()} />
	{/if}
{:else}
	<div class="flex flex-col">
		<UnderlineTabs
			{tabs}
			value={tab}
			onChange={(id) => (tab = id as TabId)}
			label={m.nav_ai_tasks()}
			idPrefix="ai-tasks"
		/>
		{#each tabs as t (t.id)}
			{@const id = t.id as TabId}
			{@const list = lists[id]}
			<div
				role="tabpanel"
				id="ai-tasks-panel-{id}"
				aria-labelledby="ai-tasks-tab-{id}"
				hidden={tab !== id}
				class="flex flex-col"
			>
				{#if tab === id}
					{#if list.length === 0}
						<p class="type-body-dense border-b border-hairline py-6 text-ink-secondary">
							{emptyText[id]()}
						</p>
					{:else}
						{#each pageOf(list, pages[id]) as task (task.id)}
							<AiTaskCard
								{task}
								onEdit={id === 'pending' ? onEdit : undefined}
								onDismiss={id === 'pending' ? onDismiss : undefined}
								{onDelete}
							/>
						{/each}
						<ListPagination
							count={list.length}
							perPage={PER_PAGE}
							bind:page={pages[id]}
							class="mt-4"
						/>
					{/if}
				{/if}
			</div>
		{/each}
	</div>
{/if}
