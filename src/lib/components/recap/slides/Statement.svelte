<script lang="ts">
	import * as m from '$lib/paraglide/messages';
	import { easeInOut, enter, span } from '$lib/recap/motion';
	import CardImage from '../CardImage.svelte';
	import DesignPicker from '../DesignPicker.svelte';
	import type { SlideProps } from '../story';

	let { recap, t, story }: SlideProps = $props();
	const p = $derived(easeInOut(span(t, 0.25, 1.9)));
	const ledger = $derived(story.design === 'ledger');
</script>

<div class="flex min-h-0 flex-1 items-center justify-center">
	<CardImage
		{recap}
		items={story.items}
		design={story.design}
		open={story.open}
		background={!ledger}
		cropped
		class="max-h-full max-w-full {ledger ? '' : 'rounded-xl'}"
		style="transform:translateY({(1 - p) * 115}%)"
	/>
</div>
<div class="recap-gap" style={enter(t, 2)}>
	<DesignPicker
		{recap}
		items={story.items}
		open={story.open}
		design={story.design}
		onselect={story.choose}
	/>
</div>
<p class="recap-gap opacity-80" style={enter(t, 2.2)}>{m.recap_statement_hint()}</p>
<div class="recap-gap flex gap-[calc(2.5*var(--u))]">
	<button
		type="button"
		class="recap-button !border-recap-paper bg-recap-paper text-recap-ink"
		onclick={story.share}
	>
		{m.recap_share()}
	</button>
	<button type="button" class="recap-button" onclick={story.restart}>{m.recap_again()}</button>
</div>
