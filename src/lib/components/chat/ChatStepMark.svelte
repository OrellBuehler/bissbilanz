<script lang="ts">
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import type { ChatStepState } from '$lib/chat/turn';

	let { state }: { state: ChatStepState } = $props();
</script>

<span class="flex size-4 shrink-0 items-center justify-center" aria-hidden="true">
	{#if state === 'running'}
		<LoaderCircle class="size-3.5 animate-spin text-ink-secondary motion-reduce:animate-none" />
	{:else if state === 'failed'}
		<TriangleAlert class="size-3.5 text-warning" />
	{:else}
		<CircleCheck class="size-3.5 text-ink-tertiary" />
	{/if}
</span>
