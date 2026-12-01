<script lang="ts">
	import type { SummaryTile } from '$lib/insights/summary';

	let { tiles, caption }: { tiles: SummaryTile[]; caption?: string } = $props();
</script>

<!-- Headline figures as columns: label, mono value, hint. No tiles. -->
<section class="flex flex-col gap-3" aria-label={caption}>
	{#if caption}
		<p class="type-label text-ink-secondary">{caption}</p>
	{/if}
	<dl class="grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-4">
		{#each tiles as tile (tile.label)}
			<div class="flex min-w-0 flex-col gap-1 border-t border-hairline pt-2.5">
				<dt class="text-xs text-ink-secondary">{tile.label}</dt>
				<dd
					class="type-value {tile.accent === 'calories'
						? 'text-ledger-accent'
						: 'text-ink'} truncate"
				>
					{tile.value}
				</dd>
				{#if tile.hint}
					<dd class="truncate text-xs text-ink-secondary">{tile.hint}</dd>
				{/if}
			</div>
		{/each}
	</dl>
</section>
