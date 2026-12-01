<script lang="ts" module>
	const MARKER = '⁣';

	/** Splits a formatted message around its number: ["Ziel ", ""] for "Ziel {value}". */
	export function splitAroundValue(format: (value: string) => string): [string, string] {
		const [before, after = ''] = format(MARKER).split(MARKER);
		return [before, after];
	}
</script>

<script lang="ts">
	type Props = {
		/** A message with one placeholder, e.g. `(v) => m.ledger_kcal_goal({ value: v })`. */
		format: (value: string) => string;
		value: string | number;
	};

	let { format, value }: Props = $props();

	const parts = $derived(splitAroundValue(format));
</script>

<!-- Sets the number of a translated sentence in the mono face, wherever the language puts it. -->
{parts[0]}<span class="num">{value}</span>{parts[1]}
