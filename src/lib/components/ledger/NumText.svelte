<script lang="ts" module>
	const MARKER = '⁣';
	// A number with its sign, grouping and decimal marks, a clock time or a share:
	// "1'250", "1.234,5", "−0.42", "16:52", "40%", "$4.20".
	const NUMBER = /([$€£]?[+−]?\d+(?:[.,:'’]\d+)*%?)/;

	/** Splits a formatted message around its number: ["Ziel ", ""] for "Ziel {value}". */
	export function splitAroundValue(format: (value: string) => string): [string, string] {
		const [before, after = ''] = format(MARKER).split(MARKER);
		return [before, after];
	}

	/** Splits running text into plain and numeric parts. */
	export function splitNumbers(text: string): { text: string; num: boolean }[] {
		return text
			.split(NUMBER)
			.filter((part) => part !== '')
			.map((part) => ({ text: part, num: NUMBER.test(part) }));
	}
</script>

<script lang="ts">
	import { formatNumber } from '$lib/utils/number';

	type Props =
		| {
				/** A message with one placeholder, e.g. `(v) => m.ledger_kcal_goal({ value: v })`. */
				format: (value: string) => string;
				value: string | number;
				text?: never;
		  }
		| {
				/** A finished sentence whose numbers are all set in mono ("3 new · 1 skipped"). */
				text: string;
				format?: never;
				value?: never;
		  };

	let props: Props = $props();

	const parts = $derived(
		props.text !== undefined
			? splitNumbers(props.text)
			: (() => {
					const [before, after] = splitAroundValue(props.format);
					return [
						{ text: before, num: false },
						{
							text: typeof props.value === 'number' ? formatNumber(props.value) : props.value,
							num: true
						},
						{ text: after, num: false }
					];
				})()
	);
</script>

<!--
	The numbers of a translated sentence in the mono face, wherever the language
	puts them. With `format` + `value` the one placeholder is exact; with `text`
	every number of a finished sentence (a server message, several values) is found.
-->
{#each parts as part, i (i)}{#if part.num}<span class="num">{part.text}</span
		>{:else}{part.text}{/if}{/each}
