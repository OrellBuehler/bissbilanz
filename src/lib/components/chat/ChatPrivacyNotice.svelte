<script lang="ts">
	import { Button } from '$lib/components/ui/button/index.js';
	import ChatPrivacyBody from './ChatPrivacyBody.svelte';
	import { dismiss, isDismissed } from '$lib/stores/hints.svelte';
	import { cn } from '$lib/utils';
	import * as m from '$lib/paraglide/messages';

	let { class: className }: { class?: string } = $props();

	const CHAT_PRIVACY_HINT = 'chat-privacy';
</script>

{#if !isDismissed(CHAT_PRIVACY_HINT)}
	<aside
		class={cn('flex flex-col items-start gap-2.5 rounded-xl bg-raised px-4 py-3.5', className)}
	>
		<p class="text-[0.9375rem] font-semibold text-ink">{m.chat_web_privacy_title()}</p>
		<ChatPrivacyBody />
		<Button size="sm" onclick={() => dismiss(CHAT_PRIVACY_HINT)}>{m.chat_web_privacy_ack()}</Button>
	</aside>
{/if}
