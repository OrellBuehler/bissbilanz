<script lang="ts">
	import Plus from '@lucide/svelte/icons/plus';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import * as m from '$lib/paraglide/messages';
	import type { Snippet } from 'svelte';

	let { onpick, children }: { onpick: (text: string) => void; children?: Snippet } = $props();

	const suggestions = $derived([
		{ label: m.chat_web_suggestion_today(), prompt: m.chat_web_suggestion_today() },
		{ label: m.chat_web_suggestion_remaining(), prompt: m.chat_web_suggestion_remaining() },
		{ label: m.chat_web_suggestion_log_meal(), prompt: m.chat_web_suggestion_log_meal_prompt() },
		{ label: m.chat_web_suggestion_weekly(), prompt: m.chat_web_suggestion_weekly() }
	]);
</script>

<div class="flex flex-col gap-5 py-4 md:my-auto md:gap-8 md:py-10">
	<div class="flex flex-col gap-2">
		<p class="type-title text-ink md:text-[1.875rem] md:leading-tight">
			{m.chat_web_empty_title()}
		</p>
		<p class="type-body max-w-prose text-ink-secondary md:max-w-none">
			{m.chat_web_empty_message()}
		</p>
	</div>
	<ul class="md:grid md:grid-cols-2 md:gap-x-10" aria-label={m.chat_web_suggestions_label()}>
		{#each suggestions as suggestion (suggestion.label)}
			<li>
				<LedgerRow
					label={suggestion.label}
					icon={Plus}
					density="comfortable"
					onclick={() => onpick(suggestion.prompt)}
				/>
			</li>
		{/each}
	</ul>
	{@render children?.()}
</div>
