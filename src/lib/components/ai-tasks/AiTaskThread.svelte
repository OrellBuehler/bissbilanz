<script lang="ts">
	import { Textarea } from '$lib/components/ui/textarea/index.js';
	import Spinner from '$lib/components/ui/spinner/spinner.svelte';
	import ArrowUp from '@lucide/svelte/icons/arrow-up';
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import Clock from '@lucide/svelte/icons/clock';
	import { Button } from '$lib/components/ui/button/index.js';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import NumText from '$lib/components/ledger/NumText.svelte';
	import { toast } from 'svelte-sonner';
	import { aiTaskService, type AiTask } from '$lib/services/ai-task-service.svelte';
	import { isCorrectionActive } from '$lib/utils/claude-tasks';
	import * as m from '$lib/paraglide/messages';

	const MAX_CHARS = 1000;

	type Props = { task: AiTask };

	let { task }: Props = $props();

	const thread = $derived(task.claudeThread);
	const working = $derived(isCorrectionActive(task));
	const waiting = $derived(aiTaskService.waitingReply(task.id));

	let text = $state('');
	let sending = $state(false);
	let formEl = $state<HTMLFormElement | null>(null);

	const blockedText = (reason: string | null | undefined) => {
		switch (reason) {
			case 'reply_limit_reached':
				return m.ai_tasks_reply_blocked_limit();
			case 'failed_too_often':
				return m.ai_tasks_reply_blocked_failing();
			case 'rate_limited':
				return m.ai_tasks_reply_blocked_rate();
			case 'processor_unavailable':
				return m.ai_tasks_reply_blocked_unavailable();
			case 'budget_exhausted':
				return m.ai_tasks_reply_blocked_budget();
			default:
				return m.ai_tasks_reply_blocked_other();
		}
	};

	const send = async (event: SubmitEvent) => {
		event.preventDefault();
		const reply = text.trim();
		if (!reply || sending) return;
		if (reply.length > MAX_CHARS) {
			toast.error(m.ai_tasks_reply_too_long({ max: String(MAX_CHARS) }));
			return;
		}
		sending = true;
		try {
			const result = await aiTaskService.reply(task.id, reply);
			if (result === 'sent' || result === 'waiting') text = '';
			else if (result === 'failed') toast.error(m.ai_tasks_reply_error());
			else toast.error(blockedText(result));
		} finally {
			sending = false;
		}
	};

	const takeBack = () => {
		if (!waiting) return;
		text = waiting.text;
		void aiTaskService.discardWaiting(waiting.id);
	};

	// Cmd/Ctrl+Enter sends; a plain Enter keeps adding lines.
	const onComposerKeydown = (event: KeyboardEvent) => {
		if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) return;
		event.preventDefault();
		formEl?.requestSubmit();
	};
</script>

{#if thread}
	<!-- A typographic transcript: your replies as raised blocks, Claude's answers
	     as plain text on the ground; the composer is an outlined field with a solid send. -->
	<div class="flex flex-col gap-3 pt-1" data-testid="ai-task-thread">
		{#if thread.messages.length > 0}
			<ol class="flex flex-col gap-3.5">
				{#each thread.messages as message (message.id)}
					{#if message.role === 'user'}
						<li class="ml-8 self-end rounded-xl bg-raised px-3.5 py-2.5 sm:ml-16" data-role="user">
							<span class="sr-only">{m.ai_tasks_reply_you()}:</span>
							<p class="type-body-dense break-words whitespace-pre-line text-ink">
								<NumText text={message.text} />
							</p>
						</li>
					{:else}
						<li
							class="mr-4 flex flex-col gap-1"
							data-role="assistant"
							data-outcome={message.outcome}
						>
							<p class="type-label flex flex-wrap items-center gap-x-1.5 text-ink-secondary">
								<span>{m.ai_tasks_reply_claude()}</span>
								{#if message.outcome === 'changed'}
									<span aria-hidden="true">·</span>
									<span class="inline-flex items-center gap-1 font-semibold text-positive">
										<CircleCheck class="size-3.5" />
										{m.ai_tasks_reply_changed()}
									</span>
								{:else if message.outcome === 'failed'}
									<span aria-hidden="true">·</span>
									<span class="inline-flex items-center gap-1 font-semibold text-warning">
										<TriangleAlert class="size-3.5" />
										{m.ai_tasks_reply_failed()}
									</span>
								{/if}
								{#if message.unread}
									<span aria-hidden="true">·</span>
									<span class="font-semibold text-ledger-accent">{m.ai_tasks_unread()}</span>
								{/if}
							</p>
							<p class="type-body-dense break-words whitespace-pre-line text-ink">
								<NumText text={message.text} />
							</p>
						</li>
					{/if}
				{/each}
			</ol>
		{/if}

		{#if waiting && waiting.state !== 'sending'}
			<div class="flex flex-col items-end gap-1.5" data-testid="ai-task-reply-waiting">
				<p
					class="type-body-dense ml-8 rounded-xl bg-raised px-3.5 py-2.5 break-words whitespace-pre-line text-ink sm:ml-16"
				>
					<span class="sr-only">{m.ai_tasks_reply_you()}:</span>
					<NumText text={waiting.text} />
				</p>
				<div class="flex flex-wrap items-center justify-end gap-2">
					{#if waiting.refusal}
						<p class="type-label text-destructive" role="alert">
							{waiting.refusal.code === 'failed'
								? m.ai_tasks_reply_error()
								: blockedText(waiting.refusal.code)}
						</p>
					{:else}
						<p class="type-label flex items-center gap-1.5 text-ink-secondary" role="status">
							<Clock class="size-3.5" />
							{m.offline_waiting()}
						</p>
					{/if}
					<Button variant="ghost" size="sm" onclick={takeBack}>{m.ai_tasks_edit()}</Button>
				</div>
			</div>
		{:else if working}
			<p
				class="type-label flex items-center gap-1.5 text-ink-secondary"
				role="status"
				data-testid="ai-task-reply-working"
			>
				<LoaderCircle class="size-3.5 animate-spin" />
				{m.ai_tasks_reply_working()}
			</p>
		{:else if thread.canReply}
			<form class="flex flex-col gap-1.5" onsubmit={send} bind:this={formEl}>
				<div class="flex items-end gap-2">
					<Textarea
						bind:value={text}
						rows={1}
						maxlength={MAX_CHARS}
						placeholder={m.ai_tasks_reply_placeholder()}
						aria-label={m.ai_tasks_reply_label()}
						disabled={sending}
						class="max-h-40 min-h-11 flex-1 resize-none py-2.5 text-[0.9375rem]"
						onkeydown={onComposerKeydown}
					/>
					<button
						type="submit"
						class="flex size-11 shrink-0 items-center justify-center rounded-[10px] bg-ink text-on-ink transition-colors hover:bg-ink/88 disabled:bg-raised disabled:text-ink-tertiary"
						disabled={sending || text.trim().length === 0}
						aria-label={m.ai_tasks_reply_send()}
						title={m.ai_tasks_reply_send()}
					>
						{#if sending}
							<Spinner class="size-[18px]" />
						{:else}
							<ArrowUp class="size-5" strokeWidth={2.2} />
						{/if}
					</button>
				</div>
				<p class="type-label text-ink-secondary">{m.ai_tasks_reply_hint()}</p>
			</form>
		{:else if thread.replyBlockedReason && thread.replyBlockedReason !== 'not_completed'}
			<p class="type-label text-ink-secondary" data-testid="ai-task-reply-blocked">
				{blockedText(thread.replyBlockedReason)}
			</p>
		{/if}
	</div>
{/if}
