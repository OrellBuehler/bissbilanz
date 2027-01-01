<script lang="ts">
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import { Button } from '$lib/components/ui/button/index.js';
	import ChatMessage from './ChatMessage.svelte';
	import ChatNoticeLine from './ChatNoticeLine.svelte';
	import ChatPhotos from './ChatPhotos.svelte';
	import StoredPhotos from '$lib/components/outbox/StoredPhotos.svelte';
	import { chatService } from '$lib/services/chat-service.svelte';
	import { noticeForHold, offersNewChat, returnsToComposer } from '$lib/chat/notices';
	import { offersRetry, questionAnsweredBy } from '$lib/chat/retry';
	import { ChatStatus, isUserMessage, isWorkingRun } from '$lib/chat/types';
	import { chatTurn } from '$lib/chat/turn';
	import * as m from '$lib/paraglide/messages';

	type Props = {
		onnewchat: (carryText: string | null) => void;
		onretry: () => void;
	};

	let { onnewchat, onretry }: Props = $props();

	const thread = $derived(chatService.thread);
	const messages = $derived(thread?.messages ?? []);
	const activeRun = $derived(thread?.activeRun ?? null);
	const working = $derived(isWorkingRun(activeRun?.status));
	const pending = $derived(chatService.pending);
	const queued = $derived(chatService.queued);
	const userMessages = $derived(messages.filter(isUserMessage).length);

	const answerShowsProgress = $derived.by(() => {
		const last = messages.at(-1);
		if (!last || isUserMessage(last) || last.status !== ChatStatus.inProgress) return false;
		return chatTurn(last, true).length > 0;
	});

	const progress = $derived.by(() => {
		if (chatService.connection === 'reconnecting') return m.chat_web_reconnecting();
		if (chatService.connection === 'polling' && activeRun) return m.chat_web_polling();
		if (activeRun?.status === ChatStatus.queued) return m.chat_web_queued();
		if (working && !answerShowsProgress) return m.chat_web_thinking();
		return null;
	});

	const retryable = (index: number): boolean => {
		const message = messages[index];
		return offersRetry(message, {
			isLast: index === messages.length - 1,
			run: activeRun,
			hasPending: pending.length > 0 || queued.length > 0,
			canSend: chatService.canSend,
			userMessages
		});
	};
</script>

{#snippet outgoing(text: string)}
	{#if text}
		<p
			class="type-body max-w-full rounded-xl bg-raised px-3.5 py-2.5 break-words whitespace-pre-wrap text-ink md:max-w-[40rem] md:px-4 md:py-3"
		>
			<span class="sr-only">{m.chat_web_you()}: </span>{text}
		</p>
	{/if}
{/snippet}

<ol class="flex flex-col gap-6 md:gap-8" aria-label={m.chat_web_conversation_label()}>
	{#each messages as message, index (message.id)}
		<li class="flex min-w-0 flex-col">
			<ChatMessage
				{message}
				working={working && index === messages.length - 1}
				onnewchat={() => onnewchat(questionAnsweredBy(message, messages))}
				onretry={retryable(index) ? onretry : undefined}
			/>
		</li>
	{/each}
	{#if progress}
		<li>
			<p class="type-label flex items-center gap-2 text-ink-secondary" role="status">
				<LoaderCircle class="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden="true" />
				{progress}
			</p>
		</li>
	{/if}
	{#each queued as message (message.id)}
		{@const hold = noticeForHold(message.holdReason)}
		<li class="flex flex-col items-end gap-1.5 pl-10">
			<ChatPhotos urls={message.imageUrls} class="justify-end" />
			{@render outgoing(message.text)}
			{#if hold}
				<ChatNoticeLine notice={hold} onnewchat={() => onnewchat(message.text)} class="items-end" />
			{/if}
			<div class="flex flex-wrap items-center justify-end gap-2">
				{#if !hold}
					<p class="type-label text-ink-secondary">{m.chat_web_message_queued()}</p>
				{:else if !offersNewChat(hold)}
					<Button
						variant="outline"
						size="sm"
						disabled={chatService.resending.has(message.id)}
						onclick={() => void chatService.resendQueued(message.id)}
					>
						{m.chat_web_retry_send()}
					</Button>
				{/if}
				<Button variant="ghost" size="sm" onclick={() => void chatService.removeQueued(message.id)}>
					{m.chat_web_remove_queued()}
				</Button>
			</div>
		</li>
	{/each}
	{#each pending as message, index (message.id)}
		<li class="flex flex-col items-end gap-1.5 pl-10">
			<StoredPhotos photos={message.photos} class="justify-end" />
			{@render outgoing(message.text)}
			{#if message.state === 'sending'}
				<p class="type-label flex items-center gap-1.5 text-ink-secondary" role="status">
					<LoaderCircle
						class="size-3.5 animate-spin motion-reduce:animate-none"
						aria-hidden="true"
					/>
					{m.chat_web_sending()}
				</p>
			{:else if message.state === 'waiting'}
				<div class="flex flex-wrap items-center justify-end gap-2">
					<p class="type-label text-ink-secondary" role="status">{m.offline_waiting()}</p>
					<Button
						variant="ghost"
						size="sm"
						onclick={() => void chatService.editPending(message.id)}
					>
						{m.chat_web_edit()}
					</Button>
					<Button
						variant="ghost"
						size="sm"
						onclick={() => void chatService.discardPending(message.id)}
					>
						{m.chat_web_remove_queued()}
					</Button>
				</div>
				{#if index === pending.length - 1}
					<p class="type-label text-right text-ink-secondary">{m.offline_waiting_hint()}</p>
				{/if}
			{:else}
				<div class="flex flex-col items-end gap-2">
					<p class="type-label font-semibold text-destructive" role="alert">
						{m.chat_web_not_sent()}
					</p>
					<div class="flex flex-wrap justify-end gap-2">
						{#if message.notice && returnsToComposer(message.notice)}
							<Button
								variant="outline"
								size="sm"
								onclick={() => void chatService.editPending(message.id)}
							>
								{m.chat_web_edit()}
							</Button>
						{:else}
							<Button
								variant="outline"
								size="sm"
								onclick={() => void chatService.retryPending(message.id)}
							>
								{m.chat_web_retry_send()}
							</Button>
						{/if}
						<Button
							variant="ghost"
							size="sm"
							onclick={() => void chatService.discardPending(message.id)}
						>
							{m.chat_web_discard()}
						</Button>
					</div>
				</div>
			{/if}
		</li>
	{/each}
</ol>
