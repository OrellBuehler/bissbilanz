<script lang="ts">
	import { bigNumber } from '$lib/recap/format';
	import { easeInOut, span } from '$lib/recap/motion';

	type Props = { value: number; t: number; start?: number; length?: number; digits?: number };
	let { value, t, start = 0.5, length = 2, digits = 0 }: Props = $props();

	const parts = $derived(
		bigNumber(value * easeInOut(span(t, start, length)), digits).split(/(?=[,’])|(?<=[,’])/)
	);
</script>

<span aria-hidden="true"
	>{#each parts as part, i (i)}{#if part === ',' || part === '’'}<span class="-mx-[0.17em]"
				>{part}</span
			>{:else}{part}{/if}{/each}</span
><span class="sr-only">{bigNumber(value, digits)}</span>
