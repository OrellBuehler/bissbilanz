<script lang="ts" module>
	// A run of digits with its grouping and decimal marks ("1'234", "0.5", "1.234,5").
	const NUMBER = /(\d+(?:[.,'’]\d+)*)/;

	/** Splits text into plain and numeric parts; odd indexes are the numbers. */
	export function splitNumbers(text: string): string[] {
		return text.split(NUMBER);
	}
</script>

<script lang="ts">
	type Props = {
		/** A finished sentence, e.g. a translated message with its values filled in. */
		text: string;
	};

	let { text }: Props = $props();

	const parts = $derived(splitNumbers(text));
</script>

<!--
	Sets every number of a sentence in the mono face. For a message with one
	placeholder, NumText is exact; this covers messages with several numbers
	("3 new · 1 replaced · 0 skipped").
-->
{#each parts as part, i (i)}{#if i % 2 === 1}<span class="num">{part}</span
		>{:else}{part}{/if}{/each}
