<script lang="ts">
	import Copy from '@lucide/svelte/icons/copy';
	import Check from '@lucide/svelte/icons/check';
	import * as Sentry from '@sentry/sveltekit';
	import { cn } from '$lib/utils';
	import * as m from '$lib/paraglide/messages';

	type Props = {
		value: string;
		/** Names the block for assistive tech, e.g. "Server URL". */
		label: string;
		id?: string;
		class?: string;
	};

	let { value, label, id, class: className }: Props = $props();

	let copied = $state(false);
	let timer: ReturnType<typeof setTimeout> | undefined;

	async function copy() {
		try {
			await navigator.clipboard.writeText(value);
			copied = true;
			clearTimeout(timer);
			timer = setTimeout(() => (copied = false), 2000);
		} catch (err) {
			Sentry.captureException(err, { level: 'warning', extra: { context: 'code-block.copy' } });
		}
	}
</script>

<!-- Code and URLs: mono in an outlined block, with a copy action. -->
<div
	class={cn(
		'flex min-h-12 min-w-0 items-stretch rounded-[10px] border-[1.5px] border-ink',
		className
	)}
>
	<code
		{id}
		class="type-row-value min-w-0 flex-1 self-center px-3.5 py-3 break-all text-ink select-all"
		>{value}</code
	>
	<button
		type="button"
		class="type-action m-1 inline-flex shrink-0 items-center gap-1.5 rounded-[7px] px-2.5 text-ink transition-colors hover:bg-raised"
		aria-label={copied ? m.mcp_copied() : `${m.mcp_copy()}: ${label}`}
		onclick={copy}
	>
		{#if copied}
			<Check class="size-4 text-positive" strokeWidth={2.2} />
		{:else}
			<Copy class="size-4" strokeWidth={2} />
		{/if}
		<span aria-hidden="true">{copied ? m.mcp_copied() : m.mcp_copy()}</span>
	</button>
	<span class="sr-only" aria-live="polite">{copied ? m.mcp_copied() : ''}</span>
</div>
