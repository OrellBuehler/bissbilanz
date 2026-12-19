<script lang="ts">
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import { Button } from '$lib/components/ui/button/index.js';
	import { offersNewChat, type ChatNotice } from '$lib/chat/notices';
	import { noticeText } from '$lib/chat/texts';
	import { cn } from '$lib/utils';
	import * as m from '$lib/paraglide/messages';

	type Props = {
		notice: ChatNotice;
		onnewchat?: () => void;
		onretry?: () => void;
		class?: string;
	};

	let { notice, onnewchat, onretry, class: className }: Props = $props();
</script>

<div class={cn('flex flex-col items-start gap-1.5', className)}>
	<p class="type-label flex items-start gap-2 text-ink-secondary">
		<TriangleAlert class="mt-0.5 size-3.5 shrink-0 text-warning" aria-hidden="true" />
		<span class="min-w-0 break-words">{noticeText(notice)}</span>
	</p>
	{#if onnewchat && offersNewChat(notice)}
		<Button variant="outline" size="sm" onclick={onnewchat}>{m.chat_web_start_new_chat()}</Button>
	{/if}
	{#if onretry}
		<Button variant="outline" size="sm" onclick={onretry}>{m.chat_web_try_again()}</Button>
	{/if}
</div>
