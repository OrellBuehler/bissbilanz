<script lang="ts">
	import Self from './ChatMarkdownInline.svelte';
	import NumText from '$lib/components/ledger/NumText.svelte';
	import type { InlineNode } from '$lib/chat/markdown';

	let { nodes }: { nodes: InlineNode[] } = $props();
</script>

{#each nodes as node, index (index)}
	{#if node.type === 'text'}<NumText text={node.text} />{:else if node.type === 'code'}<code
			class="rounded-md bg-raised px-1 py-0.5 font-mono text-[0.9em] break-words">{node.text}</code
		>{:else if node.type === 'strong'}<strong class="font-semibold"
			><Self nodes={node.children} /></strong
		>{:else if node.type === 'em'}<em><Self nodes={node.children} /></em
		>{:else if node.type === 'del'}<del class="text-ink-secondary"
			><Self nodes={node.children} /></del
		>{:else if node.type === 'link'}<a
			href={node.href}
			target="_blank"
			rel="noopener noreferrer"
			class="break-words text-ledger-accent underline underline-offset-2"
			><Self nodes={node.children} /></a
		>{:else if node.type === 'br'}<br />{/if}
{/each}
