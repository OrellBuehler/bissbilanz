<script lang="ts">
	import HeaderAction from '$lib/components/ledger/HeaderAction.svelte';
	import { commandPalette } from '$lib/stores/command-palette.svelte';
	import * as m from '$lib/paraglide/messages';
	import Search from '@lucide/svelte/icons/search';

	type Props = { compact?: boolean };

	let { compact = false }: Props = $props();

	const isApple =
		typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.platform ?? '');
</script>

{#if compact}
	<HeaderAction
		label={m.command_open()}
		icon={Search}
		onclick={() => (commandPalette.open = true)}
	/>
{:else}
	<button
		type="button"
		class="flex h-11 w-56 items-center gap-2.5 rounded-[10px] border-[1.5px] border-ink bg-ground px-3.5 text-left text-ink-secondary transition-colors hover:bg-raised"
		onclick={() => (commandPalette.open = true)}
	>
		<Search class="size-[18px] shrink-0 text-ink" strokeWidth={2} />
		<span class="min-w-0 flex-1 truncate text-sm">{m.command_open()}</span>
		<kbd class="num shrink-0 text-xs text-ink-tertiary">{isApple ? '⌘K' : 'Ctrl K'}</kbd>
	</button>
{/if}
