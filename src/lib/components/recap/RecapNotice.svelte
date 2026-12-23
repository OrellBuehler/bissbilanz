<script lang="ts">
	import X from '@lucide/svelte/icons/x';
	import * as m from '$lib/paraglide/messages';
	import AppMark from '$lib/components/ledger/AppMark.svelte';

	type Props = {
		title: string;
		body?: string;
		action?: { label: string; run: () => void };
		onclose: () => void;
	};
	let { title, body, action, onclose }: Props = $props();
</script>

<div
	class="fixed inset-0 z-45 flex flex-col items-center justify-center gap-5 bg-recap-ink px-8 text-center text-recap-paper"
	role="status"
>
	<button
		type="button"
		class="absolute top-[calc(13px+env(safe-area-inset-top))] right-3 grid size-11 place-items-center"
		aria-label={m.ledger_close()}
		onclick={onclose}
	>
		<X class="size-[22px]" />
	</button>
	<AppMark width={84} />
	<h1 class="type-title max-w-[22ch]">{title}</h1>
	{#if body}<p class="type-body max-w-[34ch] opacity-80">{body}</p>{/if}
	{#if action}
		<button
			type="button"
			class="min-h-12 rounded-lg bg-recap-paper px-6 font-semibold text-recap-ink"
			onclick={action.run}
		>
			{action.label}
		</button>
	{/if}
</div>
