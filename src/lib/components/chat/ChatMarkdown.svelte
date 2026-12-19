<script lang="ts">
	import ChatMarkdownBlocks from './ChatMarkdownBlocks.svelte';
	import { parseMarkdown } from '$lib/chat/markdown';

	let { text }: { text: string } = $props();

	const blocks = $derived(parseMarkdown(text));
</script>

<div class="flex min-w-0 flex-col gap-3">
	<ChatMarkdownBlocks {blocks} />
</div>
