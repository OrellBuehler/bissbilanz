<script lang="ts">
	import Plus from '@lucide/svelte/icons/plus';
	import { Button } from '$lib/components/ui/button/index.js';
	import EmptyState from '$lib/components/ledger/EmptyState.svelte';
	import ChatEmpty from '$lib/components/chat/ChatEmpty.svelte';
	import ChatPrivacyNotice from '$lib/components/chat/ChatPrivacyNotice.svelte';
	import { chatService } from '$lib/services/chat-service.svelte';
	import { noticeForCapability } from '$lib/chat/notices';
	import { openNewChat } from '$lib/chat/new-chat';
	import * as m from '$lib/paraglide/messages';

	const gate = $derived(noticeForCapability(chatService.capability));
</script>

<!-- Shown beside the list from lg on, while no chat is open. -->
<div class="mx-auto flex w-full max-w-[66rem] flex-1 flex-col gap-6 px-10 py-8">
	<ChatPrivacyNotice />
	{#if gate}
		<EmptyState title={m.chat_web_pick_prompt()} class="my-auto" />
	{:else}
		<ChatEmpty onpick={(text) => void openNewChat(text)}>
			<Button class="self-start" onclick={() => void openNewChat()}>
				<Plus />
				{m.chat_web_new_chat()}
			</Button>
		</ChatEmpty>
	{/if}
</div>
