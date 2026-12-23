<script lang="ts">
	import Self from './ChatMarkdownBlocks.svelte';
	import ChatMarkdownInline from './ChatMarkdownInline.svelte';
	import type { MarkdownBlock, TableAlign } from '$lib/chat/markdown';

	let { blocks }: { blocks: MarkdownBlock[] } = $props();

	const ALIGN: Record<'left' | 'center' | 'right', string> = {
		left: 'text-left',
		center: 'text-center',
		right: 'text-right'
	};

	const alignOf = (align: TableAlign, numeric: boolean): string =>
		ALIGN[align ?? (numeric ? 'right' : 'left')];
</script>

{#each blocks as block, index (index)}
	{#if block.type === 'paragraph'}
		<p class="type-body max-w-[46rem] break-words text-ink">
			<ChatMarkdownInline nodes={block.inline} />
		</p>
	{:else if block.type === 'heading'}
		<svelte:element
			this={block.level <= 2 ? 'h3' : 'h4'}
			class="type-body max-w-[46rem] font-semibold break-words text-ink"
		>
			<ChatMarkdownInline nodes={block.inline} />
		</svelte:element>
	{:else if block.type === 'list'}
		<svelte:element
			this={block.ordered ? 'ol' : 'ul'}
			start={block.ordered ? block.start : undefined}
			class="flex max-w-[46rem] flex-col gap-1.5 pl-6 marker:text-ink-secondary {block.ordered
				? 'list-decimal'
				: 'list-disc'}"
		>
			{#each block.items as item, itemIndex (itemIndex)}
				<li class="type-body break-words text-ink">
					<ChatMarkdownInline nodes={item.inline} />
					{#if item.lists.length > 0}
						<div class="mt-1.5 flex flex-col gap-1.5">
							<Self blocks={item.lists} />
						</div>
					{/if}
				</li>
			{/each}
		</svelte:element>
	{:else if block.type === 'code'}
		<pre class="type-row-value overflow-x-auto rounded-[10px] bg-raised p-3 text-ink"><code
				>{block.text}</code
			></pre>
	{:else if block.type === 'quote'}
		<blockquote
			class="flex max-w-[46rem] flex-col gap-2 border-l-2 border-hairline pl-3.5 text-ink-secondary"
		>
			<Self blocks={block.blocks} />
		</blockquote>
	{:else if block.type === 'rule'}
		<hr class="border-hairline" />
	{:else if block.type === 'table'}
		<div class="overflow-x-auto">
			<table class="type-body-dense min-w-[min(100%,46rem)] border-collapse text-ink">
				<thead>
					<tr>
						{#each block.header as cell, column (column)}
							<th
								scope="col"
								class="border-b-[1.5px] border-rule py-2 pr-4 font-semibold last:pr-0 {alignOf(
									block.align[column] ?? null,
									block.numeric[column] ?? false
								)}"
							>
								<ChatMarkdownInline nodes={cell} />
							</th>
						{/each}
					</tr>
				</thead>
				<tbody>
					{#each block.rows as row, rowIndex (rowIndex)}
						<tr>
							{#each row as cell, column (column)}
								<td
									class="border-b border-hairline py-2 pr-4 align-top last:pr-0 {alignOf(
										block.align[column] ?? null,
										block.numeric[column] ?? false
									)} {block.numeric[column] ? 'num' : ''}"
								>
									<ChatMarkdownInline nodes={cell} />
								</td>
							{/each}
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{/if}
{/each}
