<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { page } from '$app/state';
	import { afterNavigate, replaceState } from '$app/navigation';
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import Info from '@lucide/svelte/icons/info';
	import ListChecks from '@lucide/svelte/icons/list-checks';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import { Button } from '$lib/components/ui/button/index.js';
	import EmptyState from '$lib/components/ledger/EmptyState.svelte';
	import HeaderAction from '$lib/components/ledger/HeaderAction.svelte';
	import ScreenHeader from '$lib/components/ledger/ScreenHeader.svelte';
	import ChatComposer from '$lib/components/chat/ChatComposer.svelte';
	import ChatConversationMenu from '$lib/components/chat/ChatConversationMenu.svelte';
	import ChatEmpty from '$lib/components/chat/ChatEmpty.svelte';
	import ChatPrivacyNotice from '$lib/components/chat/ChatPrivacyNotice.svelte';
	import ChatTranscript from '$lib/components/chat/ChatTranscript.svelte';
	import { chatService } from '$lib/services/chat-service.svelte';
	import { chatDialogs } from '$lib/stores/chat-dialogs.svelte';
	import { chatContext } from '$lib/chat/context';
	import { notice } from '$lib/chat/notices';
	import { openNewChat } from '$lib/chat/new-chat';
	import { questionOf } from '$lib/chat/retry';
	import { isNearBottom } from '$lib/chat/scroll';
	import { conversationDay, noticeText } from '$lib/chat/texts';
	import { isValidIsoDate, today } from '$lib/utils/dates';
	import * as m from '$lib/paraglide/messages';

	const INPUT_ID = 'chat-composer-input';

	const id = $derived(page.params.id ?? '');
	const diaryDate = $derived.by(() => {
		const date = page.url.searchParams.get('date');
		return date && isValidIsoDate(date) ? date : null;
	});
	const messages = $derived(chatService.thread?.messages ?? []);
	const title = $derived(chatService.title || m.chat_web_untitled());
	const lastMessageAt = $derived(chatService.conversation?.lastMessageAt);
	const eyebrow = $derived(
		(lastMessageAt && conversationDay(lastMessageAt)) || m.chat_web_eyebrow()
	);
	const isEmpty = $derived(
		messages.length === 0 && chatService.pending.length === 0 && chatService.queued.length === 0
	);

	let following = true;
	let showJump = $state(false);

	$effect(() => {
		const current = id;
		untrack(() => {
			following = true;
			showJump = false;
			void chatService.open(current, { isNew: page.url.searchParams.get('new') === '1' });
		});
		return () => chatService.leave();
	});

	$effect(() => {
		chatService.setViewedDate(diaryDate ?? today());
	});

	// Untracked: replaceState sets page.state but not page.url, so reading either here would run
	// this effect again after every call, without end.
	$effect(() => {
		if (chatService.conversationId !== id || !chatService.exists) return;
		untrack(() => {
			if (!page.url.searchParams.has('new')) return;
			const url = new URL(page.url.href);
			url.searchParams.delete('new');
			void replaceState(`${url.pathname}${url.search}`, page.state);
		});
	});

	const scrollToEnd = () =>
		window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });

	$effect(() => {
		void chatService.thread;
		void chatService.pending;
		void chatService.connection;
		void chatService.status;
		if (!following) return;
		void tick().then(() => {
			if (following) scrollToEnd();
		});
	});

	const onscroll = () => {
		following = isNearBottom(
			document.documentElement.scrollHeight,
			window.scrollY,
			window.innerHeight
		);
		showJump = !following;
	};

	const jump = () => {
		following = true;
		showJump = false;
		scrollToEnd();
	};

	const sent = () => {
		following = true;
		showJump = false;
		void tick().then(scrollToEnd);
	};

	const startFresh = (carryText: string | null) => {
		void openNewChat(carryText, { date: diaryDate });
	};

	const retry = async () => {
		if (await chatService.retryAnswer(chatContext(diaryDate ?? today()))) sent();
	};

	const focusComposer = () => document.getElementById(INPUT_ID)?.focus();

	const pick = (text: string) => {
		chatService.setDraftText(text);
		void tick().then(focusComposer);
	};

	// On a phone the keyboard would cover the suggestions.
	afterNavigate(() => {
		if (isEmpty && window.matchMedia('(pointer: fine)').matches) focusComposer();
	});
</script>

<svelte:window {onscroll} />

<div class="flex min-h-[calc(100dvh-4rem-var(--strips-height,0px))] flex-col lg:min-h-dvh">
	<div
		class="sticky top-0 z-10 bg-ground py-2 lg:h-20 lg:border-b lg:border-hairline lg:px-10 lg:py-0"
	>
		<ScreenHeader level="page" {eyebrow} {title} class="lg:h-full lg:justify-center">
			{#snippet leading()}
				<HeaderAction
					href="/chat"
					class="-ml-3 lg:hidden"
					label={m.chat_web_all_chats()}
					icon={ChevronLeft}
				/>
			{/snippet}
			{#snippet actions()}
				{#if chatService.exists && chatService.conversationId === id}
					<ChatConversationMenu target={{ id, title: chatService.title }} withAbout />
				{:else}
					<HeaderAction
						label={m.chat_web_approvals()}
						icon={ListChecks}
						tone="secondary"
						onclick={() => chatDialogs.showApprovals()}
					/>
					<HeaderAction
						label={m.chat_web_about()}
						icon={Info}
						tone="secondary"
						onclick={() => chatDialogs.showAbout()}
					/>
				{/if}
			{/snippet}
		</ScreenHeader>
	</div>

	<div
		class="flex flex-1 flex-col gap-6 pt-3 pb-6 lg:mx-auto lg:w-full lg:max-w-[66rem] lg:px-10 lg:pt-8 lg:pb-10"
	>
		<ChatPrivacyNotice />
		{#if chatService.copy}
			<p class="type-label text-ink-secondary" role="status">
				{chatService.copy === 'saved' ? m.offline_chat_copy() : m.offline_chat_no_copy()}
			</p>
		{/if}
		{#if chatService.status === 'missing'}
			<EmptyState title={noticeText(notice('conversation_missing'))}>
				{#snippet actions()}
					<Button variant="outline" href="/chat">{m.chat_web_all_chats()}</Button>
					<Button onclick={() => void openNewChat(null, { date: diaryDate })}>
						{m.chat_web_new_chat()}
					</Button>
				{/snippet}
			</EmptyState>
		{:else if chatService.status === 'failed'}
			<EmptyState
				title={m.chat_web_load_failed()}
				message={chatService.loadNotice ? noticeText(chatService.loadNotice) : undefined}
			>
				{#snippet actions()}
					<Button variant="outline" onclick={() => void chatService.open(id)}>
						{m.chat_web_reload()}
					</Button>
				{/snippet}
			</EmptyState>
		{:else if chatService.status !== 'ready'}
			<p class="type-label flex items-center gap-2 py-4 text-ink-secondary" role="status">
				<LoaderCircle class="size-4 animate-spin motion-reduce:animate-none" aria-hidden="true" />
				{m.chat_web_loading()}
			</p>
		{:else if isEmpty}
			<ChatEmpty onpick={pick} />
		{:else}
			<ChatTranscript onnewchat={startFresh} onretry={() => void retry()} />
		{/if}
	</div>

	{#if chatService.status === 'ready' || chatService.status === 'loading'}
		<ChatComposer
			date={diaryDate ?? today()}
			onsent={sent}
			onnewchat={() => startFresh(questionOf(messages))}
			{showJump}
			onjump={jump}
		/>
	{/if}
</div>
