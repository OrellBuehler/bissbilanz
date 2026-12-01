<script lang="ts">
	type Props = {
		value: string | number;
		/** Spoken form, e.g. "12 users", when the bare number is not enough. */
		label?: string;
	};

	let { value, label }: Props = $props();
</script>

<!--
	A mono count for a SectionHeader's `trailing` when the header has no other
	action. SectionHeader's own `total` sits 8px low when it is alone (its
	trailing box is sized for 36px actions); this pads to the same 36px box.
-->
<span class="num flex h-9 items-center text-sm font-semibold text-ink" aria-label={label}
	>{value}</span
>
