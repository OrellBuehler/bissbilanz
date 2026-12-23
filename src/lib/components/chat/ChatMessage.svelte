<script lang="ts">
	import ChatActionCard from './ChatActionCard.svelte';
	import ChatMarkdown from './ChatMarkdown.svelte';
	import ChatNoticeLine from './ChatNoticeLine.svelte';
	import ChatPhotos from './ChatPhotos.svelte';
	import ChatStepGroup from './ChatStepGroup.svelte';
	import { chatTurn } from '$lib/chat/turn';
	import { isPhotoPart, isUserMessage, textOf, type ChatMessage } from '$lib/chat/types';
	import * as m from '$lib/paraglide/messages';

	type Props = {
		message: ChatMessage;
		working?: boolean;
		onnewchat?: () => void;
		onretry?: () => void;
	};

	let { message, working = false, onnewchat, onretry }: Props = $props();

	const fromUser = $derived(isUserMessage(message));
	const userText = $derived(textOf(message));
	const userPhotos = $derived(
		message.parts.filter(isPhotoPart).flatMap((part) => (part.url ? [part.url] : []))
	);
	const items = $derived(fromUser ? [] : chatTurn(message, working));
</script>

{#if fromUser}
	<article class="flex flex-col items-end gap-1.5 pl-10" aria-label={m.chat_web_you()}>
		<ChatPhotos urls={userPhotos} class="justify-end" />
		{#if userText}
			<p
				class="type-body max-w-full rounded-xl bg-raised px-3.5 py-2.5 break-words whitespace-pre-wrap text-ink md:max-w-[40rem] md:px-4 md:py-3"
			>
				<span class="sr-only">{m.chat_web_you()}: </span>{userText}
			</p>
		{/if}
	</article>
{:else if items.length > 0}
	<article class="flex min-w-0 flex-col gap-3" aria-label={m.chat_web_assistant()}>
		{#each items as item (item.key)}
			{#if item.kind === 'text'}
				<ChatMarkdown text={item.text} />
			{:else if item.kind === 'steps'}
				<ChatStepGroup {item} />
			{:else if item.kind === 'action'}
				<ChatActionCard part={item.part} />
			{:else if item.kind === 'image'}
				<ChatPhotos urls={[item.url]} size="large" />
			{:else if item.kind === 'notice'}
				<ChatNoticeLine notice={item.notice} {onnewchat} {onretry} />
			{/if}
		{/each}
	</article>
{/if}
