<script lang="ts">
	import { page } from '$app/state';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import Plus from '@lucide/svelte/icons/plus';
	import { Button } from '$lib/components/ui/button/index.js';
	import EmptyState from '$lib/components/ledger/EmptyState.svelte';
	import HeaderAction from '$lib/components/ledger/HeaderAction.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import ScreenHeader from '$lib/components/ledger/ScreenHeader.svelte';
	import ChatConversationMenu from './ChatConversationMenu.svelte';
	import ChatNoticeLine from './ChatNoticeLine.svelte';
	import { chatService } from '$lib/services/chat-service.svelte';
	import { noticeForCapability } from '$lib/chat/notices';
	import { openNewChat } from '$lib/chat/new-chat';
	import { conversationStamp } from '$lib/chat/texts';
	import { ChatStatus, isActiveRun } from '$lib/chat/types';
	import { deLocalizeHref } from '$lib/paraglide/runtime';
	import { cn } from '$lib/utils';
	import * as m from '$lib/paraglide/messages';

	let { level = 'page' }: { level?: 'page' | 'sheet' } = $props();

	const openId = $derived(deLocalizeHref(page.url.pathname).split('/')[2] ?? null);
	const gate = $derived(noticeForCapability(chatService.capability));
	const items = $derived(chatService.list);
	const loading = $derived(
		(chatService.listStatus === 'loading' || chatService.listStatus === 'idle') &&
			items.length === 0
	);

	const unsentOf = (id: string): string | undefined => {
		const unsent = chatService.unsentState(id);
		if (unsent === 'failed') return m.chat_web_not_sent();
		return unsent === 'waiting' ? m.offline_waiting() : undefined;
	};

	const statusOf = (status: string | undefined): string | undefined =>
		status === ChatStatus.awaitingConfirmation
			? m.chat_web_status_waiting()
			: isActiveRun(status)
				? m.chat_web_status_working()
				: undefined;
</script>

<div class="flex min-w-0 flex-col gap-4 lg:min-h-0 lg:flex-1 lg:gap-0">
	<ScreenHeader
		{level}
		eyebrow={m.chat_web_eyebrow()}
		title={m.chat_web_list_title()}
		class="lg:h-20 lg:shrink-0 lg:justify-center lg:border-b lg:border-hairline lg:px-6"
	>
		{#snippet actions()}
			{#if !gate}
				<HeaderAction
					label={m.chat_web_new_chat()}
					icon={Plus}
					onclick={() => void openNewChat()}
				/>
			{/if}
		{/snippet}
	</ScreenHeader>

	<div class="flex flex-col gap-4 lg:min-h-0 lg:flex-1 lg:overflow-y-auto lg:px-6 lg:pt-2 lg:pb-6">
		{#if gate}
			<ChatNoticeLine notice={gate} class="lg:pt-3" />
		{/if}

		{#if loading}
			<p class="type-label flex items-center gap-2 py-4 text-ink-secondary" role="status">
				<LoaderCircle class="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
				{m.chat_web_loading()}
			</p>
		{:else if chatService.listStatus === 'failed' && items.length === 0}
			<div class="flex flex-col items-start gap-3 py-4">
				<p class="type-label text-ink-secondary">{m.chat_web_list_failed()}</p>
				<Button variant="outline" size="sm" onclick={() => void chatService.refreshList()}>
					{m.chat_web_reload()}
				</Button>
			</div>
		{:else if items.length === 0}
			<EmptyState
				title={m.chat_web_empty_list_title()}
				message={gate ? undefined : m.chat_web_empty_list_message()}
			>
				{#snippet actions()}
					{#if !gate}
						<Button onclick={() => void openNewChat()}>{m.chat_web_start_chat()}</Button>
					{/if}
				{/snippet}
			</EmptyState>
		{:else}
			<ul aria-label={m.chat_web_list_label()}>
				{#each items as item (item.id)}
					{@const active = item.id === openId}
					{@const stamp = conversationStamp(item.lastMessageAt)}
					{@const unsent = unsentOf(item.id)}
					<li>
						<LedgerRow
							href={`/chat/${item.id}`}
							title={item.title ?? undefined}
							meta={unsent ? undefined : stamp}
							caption={unsent && `${stamp} · ${unsent}`}
							value={unsent ? undefined : statusOf(item.activeRun?.status)}
							valueFont="text"
							density="picker"
							ariaCurrent={active ? 'page' : undefined}
							class={cn(
								'group',
								active && '-mx-3 rounded-[10px] border-transparent bg-raised px-3'
							)}
						>
							{#snippet labelContent()}
								<span class={cn('type-body-dense truncate text-ink', active && 'font-semibold')}>
									{item.title || m.chat_web_untitled()}
								</span>
							{/snippet}
							{#snippet trailing()}
								<ChatConversationMenu
									target={{ id: item.id, title: item.title }}
									class="lg:pointer-fine:not-group-hover:not-focus-visible:not-aria-expanded:opacity-0"
								/>
							{/snippet}
						</LedgerRow>
					</li>
				{/each}
			</ul>
			{#if chatService.hasMore}
				<Button
					variant="outline"
					class="self-start"
					disabled={chatService.listLoadingMore}
					onclick={() => void chatService.loadMore()}
				>
					{m.chat_web_show_more()}
				</Button>
			{/if}
		{/if}
	</div>
</div>
