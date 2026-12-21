<script lang="ts">
	import Plus from '@lucide/svelte/icons/plus';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import * as m from '$lib/paraglide/messages';

	let { onpick }: { onpick: (text: string) => void } = $props();

	const suggestions = $derived([
		{ label: m.chat_web_suggestion_today(), prompt: m.chat_web_suggestion_today() },
		{ label: m.chat_web_suggestion_remaining(), prompt: m.chat_web_suggestion_remaining() },
		{ label: m.chat_web_suggestion_log_meal(), prompt: m.chat_web_suggestion_log_meal_prompt() },
		{ label: m.chat_web_suggestion_weekly(), prompt: m.chat_web_suggestion_weekly() }
	]);
</script>

<div class="flex flex-col gap-5 py-4">
	<div class="flex flex-col gap-2">
		<p class="type-title text-ink">{m.chat_web_empty_title()}</p>
		<p class="type-body max-w-prose text-ink-secondary">{m.chat_web_empty_message()}</p>
	</div>
	<ul aria-label={m.chat_web_suggestions_label()}>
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
</div>
