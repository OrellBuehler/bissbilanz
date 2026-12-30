<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import ChatDialogs from '$lib/components/chat/ChatDialogs.svelte';
	import ChatList from '$lib/components/chat/ChatList.svelte';
	import ChatPrivacyNotice from '$lib/components/chat/ChatPrivacyNotice.svelte';
	import { chatService } from '$lib/services/chat-service.svelte';
	import { preferencesService } from '$lib/services/preferences-service.svelte';
	import { deLocalizeHref } from '$lib/paraglide/runtime';
	import { cn } from '$lib/utils';
	import * as m from '$lib/paraglide/messages';
	import type { Snippet } from 'svelte';

	let { children }: { children: Snippet } = $props();

	const inConversation = $derived(deLocalizeHref(page.url.pathname).startsWith('/chat/'));

	$effect(() => {
		if (chatService.capability?.available) void preferencesService.settleAiUnlock();
	});

	onMount(() => {
		void chatService.loadList();
		const stopWatching = chatService.startListWatch();
		const resume = () => {
			if (document.visibilityState === 'visible') chatService.resume();
		};
		document.addEventListener('visibilitychange', resume);
		window.addEventListener('online', resume);
		return () => {
			stopWatching();
			document.removeEventListener('visibilitychange', resume);
			window.removeEventListener('online', resume);
			chatService.close();
		};
	});
</script>

<svelte:head>
	<title>{m.chat_web_seo_title()}</title>
</svelte:head>

<!--
	Up to lg: the list or a conversation. Wider: both, side by side over the full width; the list
	scrolls on its own beside the conversation, which scrolls with the window.
-->
<div data-page-wide class="lg:flex lg:min-h-dvh">
	<aside
		class={cn(
			'min-w-0 flex-col gap-5 lg:sticky lg:top-0 lg:flex lg:h-dvh lg:w-80 lg:shrink-0 lg:gap-0 lg:border-r lg:border-hairline 2xl:w-96',
			inConversation ? 'hidden' : 'flex'
		)}
	>
		<ChatPrivacyNotice class="lg:hidden" />
		<ChatList level={inConversation ? 'sheet' : 'page'} />
	</aside>
	<div class={cn('min-w-0 flex-1 flex-col lg:flex', inConversation ? 'flex' : 'hidden')}>
		{@render children()}
	</div>
</div>

<ChatDialogs />
