<script lang="ts" module>
	import type { MacroKey } from '$lib/utils/colors';

	export type MacroColumn = {
		key: MacroKey;
		label: string;
		/** The figure, already formatted ("134", "13.5"). */
		value: string;
		/** Secondary 12 suffix: "/150" against a goal, " g" for an amount. */
		suffix?: string;
		/** 0..1 progress towards the goal; omit for no bar. */
		progress?: number | null;
		/** Spoken value, e.g. "134 of 150 grams". */
		valueText?: string;
	};
</script>

<script lang="ts">
	import { cn } from '$lib/utils';
	import { MACRO_BAR_CLASS } from '$lib/utils/colors';
	import LedgerBar from './LedgerBar.svelte';

	type Props = {
		columns: MacroColumn[];
		class?: string;
	};

	let { columns, class: className }: Props = $props();

	const withBars = $derived(columns.some((c) => c.progress !== undefined && c.progress !== null));
</script>

<!--
	Four equal columns: label, mono value with its suffix, a 4-high bar in the
	macro colour. One grid filled column by column, so a label that wraps
	(German "Kohlenhydrate" on a phone) keeps the values and bars aligned.
-->
<dl
	class={cn(
		'grid grid-flow-col grid-cols-4 gap-x-3.5 gap-y-1.5',
		withBars ? 'grid-rows-[auto_auto_auto]' : 'grid-rows-[auto_auto]',
		className
	)}
>
	{#each columns as column (column.key)}
		<div class="contents">
			<!-- Long German labels keep one line from 360px up, reaching into the gap as on the phones. -->
			<dt
				class="self-end text-xs break-words hyphens-auto text-ink-secondary min-[360px]:whitespace-nowrap"
			>
				{column.label}
			</dt>
			<dd class="type-value min-w-0 truncate text-ink">
				<span aria-hidden={column.valueText ? 'true' : undefined}
					>{column.value}{#if column.suffix}<span class="text-xs font-normal text-ink-secondary"
							>{column.suffix}</span
						>{/if}</span
				>{#if column.valueText}<span class="sr-only">{column.valueText}</span>{/if}
			</dd>
			{#if withBars}
				<dd aria-hidden="true">
					{#if column.progress !== undefined && column.progress !== null}
						<LedgerBar value={column.progress} fillClass={MACRO_BAR_CLASS[column.key]} />
					{/if}
				</dd>
			{/if}
		</div>
	{/each}
</dl>
