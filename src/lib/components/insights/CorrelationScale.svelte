<script lang="ts">
	import ScaleBar from '$lib/components/ledger/ScaleBar.svelte';
	import { signed } from './ledger-insights';
	import * as m from '$lib/paraglide/messages';

	let { r, label, class: className }: { r: number; label?: string; class?: string } = $props();

	// No good band: which direction is good depends on what is being correlated.
	const marker = $derived((Math.max(-1, Math.min(1, r)) + 1) / 2);
</script>

<ScaleBar
	class={className}
	{marker}
	ticks={[
		{ at: 0, label: '−1' },
		{ at: 0.5, label: '0' },
		{ at: 1, label: '+1' }
	]}
	label={label ?? m.ledger_insights_corr_scale({ value: signed(r) })}
/>
