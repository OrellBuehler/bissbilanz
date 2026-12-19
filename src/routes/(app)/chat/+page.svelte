<script lang="ts">
	import { chatService } from '$lib/services/chat-service.svelte';
	import { noticeForCapability } from '$lib/chat/notices';
	import Plus from '@lucide/svelte/icons/plus';
	import { Button } from '$lib/components/ui/button/index.js';
	import EmptyState from '$lib/components/ledger/EmptyState.svelte';
	import { openNewChat } from '$lib/chat/new-chat';
	import * as m from '$lib/paraglide/messages';
</script>

<EmptyState title={m.chat_web_pick_prompt()}>
	{#snippet actions()}
		{#if !noticeForCapability(chatService.capability)}
			<Button onclick={() => void openNewChat()}>
				<Plus />
				{m.chat_web_new_chat()}
			</Button>
		{/if}
	{/snippet}
</EmptyState>
