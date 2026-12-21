<script lang="ts">
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import ChatDialogs from '$lib/components/chat/ChatDialogs.svelte';
	import ChatList from '$lib/components/chat/ChatList.svelte';
	import ChatPrivacyNotice from '$lib/components/chat/ChatPrivacyNotice.svelte';
	import { chatService } from '$lib/services/chat-service.svelte';
	import { deLocalizeHref } from '$lib/paraglide/runtime';
	import { cn } from '$lib/utils';
	import * as m from '$lib/paraglide/messages';
	import type { Snippet } from 'svelte';

	let { children }: { children: Snippet } = $props();

	const inConversation = $derived(deLocalizeHref(page.url.pathname).startsWith('/chat/'));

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

<div class="flex flex-col gap-5">
	<ChatPrivacyNotice />
	<div class="md:grid md:grid-cols-[17rem_minmax(0,1fr)] md:items-start md:gap-x-10">
		<aside
			class={cn(
				'min-w-0 md:sticky md:top-8 md:-mx-2.5 md:max-h-[calc(100dvh-4rem)] md:overflow-x-hidden md:overflow-y-auto md:px-2.5',
				inConversation ? 'hidden md:block' : 'block'
			)}
		>
			<ChatList level={inConversation ? 'sheet' : 'page'} />
		</aside>
		<div class={cn('min-w-0', inConversation ? 'block' : 'hidden md:block')}>
			{@render children()}
		</div>
	</div>
</div>

<ChatDialogs />
