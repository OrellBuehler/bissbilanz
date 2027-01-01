<script lang="ts">
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu/index.js';
	import * as AlertDialog from '$lib/components/ui/alert-dialog/index.js';
	import { buttonVariants } from '$lib/components/ui/button/index.js';
	import HeaderAction from '$lib/components/ledger/HeaderAction.svelte';
	import Ellipsis from '@lucide/svelte/icons/ellipsis';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import NumText from '$lib/components/ledger/NumText.svelte';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import Images from '@lucide/svelte/icons/images';
	import X from '@lucide/svelte/icons/x';
	import Pencil from '@lucide/svelte/icons/pencil';
	import Clock from '@lucide/svelte/icons/clock';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import RotateCw from '@lucide/svelte/icons/rotate-cw';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import AiTaskPhotoViewer from './AiTaskPhotoViewer.svelte';
	import AiTaskProposal from './AiTaskProposal.svelte';
	import AiTaskThread from './AiTaskThread.svelte';
	import {
		claudeChipState,
		hasUnreadReply,
		isProcessedByClaude,
		type ClaudeState
	} from '$lib/utils/claude-tasks';
	import { dayLabel, timeLabel } from '$lib/utils/ledger-dates';
	import { mealLabel } from '$lib/utils/meal-label';
	import { cn } from '$lib/utils';
	import { aiTaskService, type AiTask } from '$lib/services/ai-task-service.svelte';
	import * as m from '$lib/paraglide/messages';

	type Props = {
		task: AiTask;
		onEdit?: (task: AiTask) => void;
		onDismiss?: (id: string) => void | Promise<void>;
		onDelete: (id: string) => void;
	};

	let { task, onEdit, onDismiss, onDelete }: Props = $props();

	let viewerOpen = $state(false);
	let viewerIndex = $state(0);
	let confirmDelete = $state(false);

	const openPhoto = (index: number) => {
		viewerIndex = index;
		viewerOpen = true;
	};

	const isUnread = $derived(
		(task.status === 'dismissed' && !task.acknowledgedAt) || hasUnreadReply(task)
	);

	const statusLabel = $derived(
		task.status === 'completed'
			? m.ai_tasks_status_completed()
			: task.status === 'dismissed'
				? m.ai_tasks_status_dismissed()
				: m.ai_tasks_status_pending()
	);

	const processedByLabel = $derived(
		task.status === 'pending'
			? null
			: isProcessedByClaude(task)
				? m.ai_tasks_processed_by_claude()
				: task.processedBy === 'assistant'
					? m.ai_tasks_processed_by_assistant()
					: task.processedBy === 'on_device'
						? m.ai_tasks_processed_by_on_device()
						: task.processedBy === 'private_cloud'
							? m.ai_tasks_processed_by_private_cloud()
							: null
	);

	const chipState = $derived(task.status === 'pending' ? claudeChipState(task) : null);
	const proposal = $derived(
		chipState === 'proposed' ? (task.claudeProcessing?.proposal ?? null) : null
	);

	const chipLabels: Record<ClaudeState, () => string> = {
		queued: () => m.ai_tasks_claude_state_queued(),
		running: () => m.ai_tasks_claude_state_running(),
		retrying: () => m.ai_tasks_claude_state_retrying(),
		proposed: () => m.ai_tasks_claude_state_proposed(),
		blocked: () => m.ai_tasks_claude_state_blocked()
	};

	const changeWaits = $derived(aiTaskService.isChangeWaiting(task.id));

	const when = $derived(
		[dayLabel(task.date), task.eatenAt ? timeLabel(task.eatenAt) : null].filter(Boolean).join(' · ')
	);
</script>

<!-- One task as a ledger entry: thumbnail, when and which meal, what was asked,
     and its state; a proposal and the reply thread follow underneath. -->
<article
	class="flex flex-col gap-3 border-b border-hairline py-4"
	data-unread={isUnread || undefined}
>
	<div class="flex gap-3.5">
		{#if task.photoUrls.length > 1}
			<div
				class="flex size-14 shrink-0 flex-col items-center justify-center gap-0.5 rounded-[10px] bg-raised text-ink-secondary"
				data-testid="ai-task-photo-count"
			>
				<Images class="size-5" strokeWidth={1.8} />
				<span class="num text-xs font-medium">{task.photoUrls.length}</span>
			</div>
		{:else if task.photoUrls.length === 1}
			<button
				type="button"
				class="size-14 shrink-0 overflow-hidden rounded-[10px] bg-raised transition-opacity hover:opacity-90"
				onclick={() => openPhoto(0)}
				aria-label={m.ai_tasks_photo_index({ index: '1', count: '1' })}
			>
				<img src={task.photoUrls[0]} alt="" class="size-full object-cover" />
			</button>
		{:else}
			<div class="flex size-14 shrink-0 items-center justify-center rounded-[10px] bg-raised">
				<Sparkles class="size-5 text-ink-tertiary" strokeWidth={1.8} />
			</div>
		{/if}

		<div class="flex min-w-0 flex-1 flex-col gap-1">
			<p class="type-label flex flex-wrap items-center gap-x-1.5 text-ink-secondary">
				<span><NumText text={when} /></span>
				{#if task.mealType}
					<span aria-hidden="true">·</span>
					<span>{mealLabel(task.mealType)}</span>
				{/if}
				{#if isUnread}
					<span aria-hidden="true">·</span>
					<span class="font-semibold text-ledger-accent">{m.ai_tasks_unread()}</span>
				{/if}
			</p>

			{#if task.description}
				<p class="type-body line-clamp-3 break-words text-ink">{task.description}</p>
			{:else}
				<p class="type-body text-ink-secondary">
					{task.photoUrls.length > 1
						? m.ai_tasks_photos_only({ count: String(task.photoUrls.length) })
						: m.ai_tasks_photo_only()}
				</p>
			{/if}

			{#if task.status !== 'pending' || (chipState && !proposal)}
				<p class="type-label flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
					{#if task.status === 'completed'}
						<span class="font-semibold text-positive">{statusLabel}</span>
					{:else if task.status === 'dismissed'}
						<span class="font-semibold text-ink-secondary">{statusLabel}</span>
					{/if}
					{#if chipState && !proposal}
						<span
							class={cn(
								'inline-flex items-center gap-1 font-semibold',
								chipState === 'blocked' ? 'text-warning' : 'text-ink-secondary'
							)}
							data-testid="ai-task-claude-state"
							data-state={chipState}
						>
							{#if chipState === 'running'}
								<LoaderCircle class="size-3.5 animate-spin" />
							{:else if chipState === 'retrying'}
								<RotateCw class="size-3.5" />
							{:else if chipState === 'blocked'}
								<TriangleAlert class="size-3.5" />
							{:else if chipState === 'proposed'}
								<Sparkles class="size-3.5" />
							{:else}
								<Clock class="size-3.5" />
							{/if}
							{chipLabels[chipState]()}
						</span>
					{/if}
					{#if processedByLabel}
						<span aria-hidden="true" class="text-ink-tertiary">·</span>
						<span class="text-ink-secondary">{processedByLabel}</span>
					{/if}
				</p>
			{/if}
			{#if changeWaits}
				<p
					class="type-label flex items-center gap-1.5 text-ink-secondary"
					data-testid="ai-task-change-waiting"
				>
					<Clock class="size-3.5" />
					{m.offline_waiting()}
				</p>
			{/if}
		</div>

		<div class="-mt-2.5 -mr-3 shrink-0">
			<DropdownMenu.Root>
				<DropdownMenu.Trigger>
					{#snippet child({ props })}
						<HeaderAction
							{...props}
							label={m.ledger_more_actions()}
							icon={Ellipsis}
							tone="secondary"
						/>
					{/snippet}
				</DropdownMenu.Trigger>
				<DropdownMenu.Content align="end" class="min-w-44">
					{#if task.status === 'pending' && onEdit}
						<DropdownMenu.Item onSelect={() => onEdit(task)}>
							<Pencil />
							{m.ai_tasks_edit()}
						</DropdownMenu.Item>
					{/if}
					{#if task.status === 'pending' && onDismiss}
						<DropdownMenu.Item onSelect={() => onDismiss(task.id)}>
							<X />
							{m.ai_tasks_dismiss()}
						</DropdownMenu.Item>
					{/if}
					<DropdownMenu.Item
						class="text-destructive focus:text-destructive [&_svg]:text-destructive"
						onSelect={() => (confirmDelete = true)}
					>
						<Trash2 />
						{m.ai_tasks_delete()}
					</DropdownMenu.Item>
				</DropdownMenu.Content>
			</DropdownMenu.Root>
		</div>
	</div>

	{#if task.resultSummary}
		{#if task.status === 'dismissed'}
			<div class="flex flex-col gap-1 border-l-2 border-hairline pl-3.5">
				<p class="type-eyebrow text-ink-secondary">{m.ai_tasks_agent_comment()}</p>
				<p class="type-body-dense break-words text-ink">
					<NumText text={task.resultSummary} />
				</p>
			</div>
		{:else}
			<p
				class={cn(
					'type-label break-words text-ink-secondary',
					!task.claudeThread?.messages.length && 'line-clamp-3'
				)}
			>
				<NumText text={task.resultSummary} />
			</p>
		{/if}
	{/if}

	{#if task.photoUrls.length > 1}
		<div class="flex flex-wrap gap-1.5" data-testid="ai-task-photos">
			{#each task.photoUrls as url, index (index)}
				<button
					type="button"
					class="size-14 overflow-hidden rounded-[10px] bg-raised transition-opacity hover:opacity-90"
					onclick={() => openPhoto(index)}
					aria-label={m.ai_tasks_photo_index({
						index: String(index + 1),
						count: String(task.photoUrls.length)
					})}
				>
					<img src={url} alt="" loading="lazy" class="size-full object-cover" />
				</button>
			{/each}
		</div>
	{/if}

	{#if proposal}
		<AiTaskProposal taskId={task.id} {proposal} onDiscard={(id) => onDismiss?.(id)} />
	{/if}

	{#if task.claudeThread}
		<AiTaskThread {task} />
	{/if}
</article>

{#if task.photoUrls.length > 0}
	<AiTaskPhotoViewer urls={task.photoUrls} bind:open={viewerOpen} bind:index={viewerIndex} />
{/if}

<AlertDialog.Root bind:open={confirmDelete}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title class="text-left">{m.ai_tasks_delete()}</AlertDialog.Title>
			<AlertDialog.Description>{m.ai_tasks_delete_confirm()}</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel>{m.cancel()}</AlertDialog.Cancel>
			<AlertDialog.Action
				class={buttonVariants({ variant: 'destructive' })}
				onclick={() => {
					confirmDelete = false;
					onDelete(task.id);
				}}
			>
				<Trash2 class="size-4" />
				{m.ai_tasks_delete()}
			</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>
