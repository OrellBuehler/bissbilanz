<script lang="ts">
	import { onMount } from 'svelte';
	import * as Sentry from '@sentry/sveltekit';
	import { Button } from '$lib/components/ui/button/index.js';
	import ScreenHeader from '$lib/components/ledger/ScreenHeader.svelte';
	import HeaderAction from '$lib/components/ledger/HeaderAction.svelte';
	import AiTaskCaptureModal from '$lib/components/ai-tasks/AiTaskCaptureModal.svelte';
	import AiTaskList from '$lib/components/ai-tasks/AiTaskList.svelte';
	import AiTaskWaiting from '$lib/components/ai-tasks/AiTaskWaiting.svelte';
	import Plus from '@lucide/svelte/icons/plus';
	import Bell from '@lucide/svelte/icons/bell';
	import Plug from '@lucide/svelte/icons/plug';
	import { api } from '$lib/api/client';
	import {
		aiTaskService,
		type AiTask,
		type WaitingTask
	} from '$lib/services/ai-task-service.svelte';
	import { preferencesService } from '$lib/services/preferences-service.svelte';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import { toast } from 'svelte-sonner';
	import * as m from '$lib/paraglide/messages';
	import HintCard from '$lib/components/help/HintCard.svelte';
	import { isDismissed } from '$lib/stores/hints.svelte';
	import { activeProcessor, hasActiveClaudeWork } from '$lib/utils/claude-tasks';

	let captureOpen = $state(false);
	let editOpen = $state(false);
	let editingTask = $state<AiTask | null>(null);

	const editTask = (task: AiTask) => {
		editingTask = task;
		editOpen = true;
	};

	let waitingOpen = $state(false);
	let editingWaiting = $state.raw<WaitingTask | null>(null);

	const editWaiting = (task: WaitingTask) => {
		editingWaiting = task;
		waitingOpen = true;
	};
	let mcpConnected = $state<boolean | null>(null);
	let notificationPermission = $state<NotificationPermission | 'unsupported'>('unsupported');

	const cachedPrefs = useLiveQuery(() => preferencesService.preferences(), undefined);
	const aiTaskProcessor = $derived(activeProcessor(cachedPrefs.value, cachedPrefs.value?.claude));
	const autoLog = $derived(cachedPrefs.value?.aiTaskAutoLog ?? false);
	const pageDescription = $derived(
		aiTaskProcessor === 'device'
			? m.ai_tasks_page_description_device()
			: aiTaskProcessor === 'claude'
				? m.ai_tasks_page_description_claude()
				: m.ai_tasks_page_description()
	);

	const loadMcpStatus = async () => {
		try {
			const { data } = await api.GET('/api/mcp/status');
			if (data) mcpConnected = data.connected;
		} catch (err) {
			if (!(typeof navigator !== 'undefined' && !navigator.onLine)) {
				Sentry.captureException(err, { extra: { context: 'ai-tasks.mcp-status' } });
			}
		}
	};

	const requestNotifications = async () => {
		try {
			notificationPermission = await Notification.requestPermission();
		} catch (err) {
			Sentry.captureException(err);
			toast.error(m.error_generic());
		}
	};

	const dismissTask = async (id: string) => {
		const hadProposal = aiTaskService.tasks.find((t) => t.id === id)?.claudeProcessing?.proposal;
		try {
			await aiTaskService.updateStatus(id, 'dismissed');
		} catch (err) {
			const code = err instanceof Error ? err.message : '';
			if (code === 'no_room') {
				toast.error(m.offline_no_room());
			} else if (code === 'conflict') {
				toast.error(
					hadProposal ? m.ai_tasks_proposal_accept_conflict() : m.ai_tasks_dismiss_conflict()
				);
			} else {
				Sentry.captureException(err, { extra: { id } });
				toast.error(m.error_generic());
			}
		}
	};

	const deleteTask = async (id: string) => {
		try {
			await aiTaskService.remove(id);
		} catch (err) {
			Sentry.captureException(err, { extra: { id } });
			toast.error(m.error_generic());
		}
	};

	const POLL_INTERVAL_MS = 10_000;
	const polling = $derived(hasActiveClaudeWork(aiTaskService.tasks));

	$effect(() => {
		if (!polling) return;
		const poll = () => {
			if (document.visibilityState === 'visible') void aiTaskService.poll();
		};
		const timer = setInterval(poll, POLL_INTERVAL_MS);
		document.addEventListener('visibilitychange', poll);
		return () => {
			clearInterval(timer);
			document.removeEventListener('visibilitychange', poll);
		};
	});

	onMount(async () => {
		notificationPermission =
			typeof Notification === 'undefined' ? 'unsupported' : Notification.permission;
		preferencesService.refresh();
		void loadMcpStatus();
		await aiTaskService.refresh();
		// Opening the list is what counts as reading it — posting a notification
		// does not, so other devices still get to announce the same dismissal.
		await aiTaskService.acknowledgeAll();
	});
</script>

<div class="flex max-w-3xl flex-col gap-[22px]">
	<ScreenHeader title={m.nav_ai_tasks()}>
		{#snippet actions()}
			<HeaderAction
				label={m.ai_tasks_capture_title()}
				icon={Plus}
				tone="accent"
				onclick={() => (captureOpen = true)}
			/>
		{/snippet}
		<p class="type-body-dense max-w-prose text-ink-secondary">{pageDescription}</p>
	</ScreenHeader>

	{#if !isDismissed('ai-assistant')}
		<HintCard
			id="ai-assistant"
			title={m.hint_ai_assistant_title()}
			text={m.hint_ai_assistant_body()}
			href="/help/ai-assistant"
		/>
	{/if}

	{#if aiTaskProcessor === 'assistant' && mcpConnected === false}
		<section
			class="flex flex-col gap-1 border-y border-hairline py-3.5"
			data-testid="ai-tasks-not-connected"
			aria-labelledby="ai-tasks-not-connected-title"
		>
			<p
				id="ai-tasks-not-connected-title"
				class="type-body flex items-center gap-2 font-semibold text-ink"
			>
				<Plug class="size-[18px] shrink-0 text-warning" strokeWidth={2} />
				{m.ai_tasks_not_connected_title()}
			</p>
			<p class="type-label text-ink-secondary">{m.ai_tasks_not_connected_body()}</p>
			<Button href="/settings/mcp" size="sm" variant="outline" class="mt-2 self-start">
				{m.ai_tasks_not_connected_action()}
			</Button>
		</section>
	{/if}

	{#if notificationPermission === 'default'}
		<div
			class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-y border-hairline py-3"
		>
			<p class="type-label min-w-0 flex-1 text-ink-secondary">{m.ai_tasks_notifications_hint()}</p>
			<Button size="sm" variant="outline" onclick={requestNotifications}>
				<Bell />
				{m.ai_tasks_enable_notifications()}
			</Button>
		</div>
	{:else if notificationPermission === 'denied'}
		<p class="type-label text-ink-secondary">{m.ai_tasks_notifications_blocked()}</p>
	{/if}

	{#if aiTaskService.waiting.length > 0}
		<AiTaskWaiting tasks={aiTaskService.waiting} onEdit={editWaiting} />
	{/if}

	<AiTaskList
		tasks={aiTaskService.tasks}
		quietWhenEmpty={aiTaskService.waiting.length > 0}
		onEdit={editTask}
		onDismiss={dismissTask}
		onDelete={deleteTask}
	/>
</div>

<AiTaskCaptureModal
	bind:open={captureOpen}
	{aiTaskProcessor}
	{autoLog}
	onCreated={() => aiTaskService.refresh()}
/>
<AiTaskCaptureModal bind:open={editOpen} task={editingTask} {aiTaskProcessor} {autoLog} />
<AiTaskCaptureModal
	bind:open={waitingOpen}
	waiting={editingWaiting}
	{aiTaskProcessor}
	{autoLog}
	onClose={() => editingWaiting && void aiTaskService.releaseWaiting(editingWaiting.id)}
/>
