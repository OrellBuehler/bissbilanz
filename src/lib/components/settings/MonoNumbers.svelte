<script lang="ts" module>
	// Digits with their separators ("1,250", "16:52", "12.5", "40%", "$4.20").
	const NUMBER = /([$€£]?\d+(?:[.,:'’]\d+)*%?)/;

	/** Splits running text into plain and numeric parts. */
	export function splitNumbers(text: string): { text: string; num: boolean }[] {
		return text
			.split(NUMBER)
			.filter((part) => part !== '')
			.map((part) => ({ text: part, num: NUMBER.test(part) }));
	}
</script>

<script lang="ts">
	type Props = { text: string };

	let { text }: Props = $props();

	const parts = $derived(splitNumbers(text));
</script>

<!-- Running text whose numbers are set in the mono face; for text that already
     holds its numbers (a server message, a formatted sentence with several). -->
{#each parts as part, i (i)}{#if part.num}<span class="num">{part.text}</span
		>{:else}{part.text}{/if}{/each}
