<script lang="ts">
	import { chatService } from '$lib/services/chat-service.svelte';
	import { providerName } from '$lib/chat/texts';
	import * as m from '$lib/paraglide/messages';

	const provider = $derived(providerName(chatService.capability?.provider));
</script>

<div class="flex flex-col gap-2">
	<p class="type-label text-ink-secondary">{m.chat_web_privacy_body({ provider })}</p>
	<p class="type-label text-ink-secondary">{m.chat_web_privacy_changes()}</p>
	<p class="type-label">
		<a href="/privacy" class="font-medium text-ledger-accent hover:underline">
			{m.chat_web_privacy_link()}
		</a>
	</p>
</div>
