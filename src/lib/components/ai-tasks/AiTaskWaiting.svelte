<script lang="ts">
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import Clock from '@lucide/svelte/icons/clock';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import { Button } from '$lib/components/ui/button/index.js';
	import SectionHeader from '$lib/components/ledger/SectionHeader.svelte';
	import NumText from '$lib/components/ledger/NumText.svelte';
	import StoredPhotos from '$lib/components/outbox/StoredPhotos.svelte';
	import { aiTaskService, type WaitingTask } from '$lib/services/ai-task-service.svelte';
	import { dayLabel, timeLabel } from '$lib/utils/ledger-dates';
	import { mealLabel } from '$lib/utils/meal-label';
	import * as m from '$lib/paraglide/messages';

	type Props = { tasks: WaitingTask[]; onEdit: (task: WaitingTask) => void };

	let { tasks, onEdit }: Props = $props();

	const whenOf = ({ input }: WaitingTask) =>
		[dayLabel(input.date), input.eatenAt ? timeLabel(input.eatenAt) : null]
			.filter(Boolean)
			.join(' · ');
	const anyWaiting = $derived(tasks.some((task) => task.state === 'waiting'));
</script>

<section class="flex flex-col" aria-labelledby="ai-tasks-waiting" data-testid="ai-tasks-waiting">
	<SectionHeader
		title={m.offline_task_section()}
		id="ai-tasks-waiting"
		level={2}
		total={String(tasks.length)}
	/>
	{#if anyWaiting}
		<p class="type-label pt-2.5 text-ink-secondary">{m.offline_waiting_hint()}</p>
	{/if}
	<ul class="flex flex-col">
		{#each tasks as task (task.id)}
			<li class="flex flex-col gap-2 border-b border-hairline py-4">
				<p class="type-label flex flex-wrap items-center gap-x-1.5 text-ink-secondary">
					<span><NumText text={whenOf(task)} /></span>
					{#if task.input.mealType}
						<span aria-hidden="true">·</span>
						<span>{mealLabel(task.input.mealType)}</span>
					{/if}
				</p>
				{#if task.input.description}
					<p class="type-body line-clamp-3 break-words text-ink">{task.input.description}</p>
				{/if}
				<StoredPhotos photos={task.photos} />
				{#if task.state === 'refused'}
					<p class="type-label flex items-start gap-1.5 text-destructive" role="alert">
						<TriangleAlert class="mt-0.5 size-3.5 shrink-0" />
						{task.refusal?.code === 'photo_upload_failed'
							? m.ai_tasks_photo_upload_failed()
							: m.offline_task_refused_reason()}
					</p>
				{:else}
					<p
						class="type-label flex items-center gap-1.5 font-semibold text-ink-secondary"
						role="status"
					>
						{#if task.state === 'sending'}
							<LoaderCircle class="size-3.5 animate-spin motion-reduce:animate-none" />
							{m.chat_web_sending()}
						{:else}
							<Clock class="size-3.5" />
							{m.offline_waiting()}
						{/if}
					</p>
				{/if}
				{#if task.state !== 'sending'}
					<div class="flex flex-wrap gap-2">
						{#if task.state === 'refused'}
							<Button
								variant="outline"
								size="sm"
								onclick={() => void aiTaskService.retryWaiting(task.id)}
							>
								{m.chat_web_retry_send()}
							</Button>
						{/if}
						<Button variant="outline" size="sm" onclick={() => onEdit(task)}>
							{m.ai_tasks_edit()}
						</Button>
						<Button
							variant="ghost"
							size="sm"
							onclick={() => void aiTaskService.discardWaiting(task.id)}
						>
							{m.chat_web_discard()}
						</Button>
					</div>
				{/if}
			</li>
		{/each}
	</ul>
</section>
