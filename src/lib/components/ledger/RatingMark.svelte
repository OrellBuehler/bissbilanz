<script lang="ts">
	import Star from '@lucide/svelte/icons/star';
	import * as m from '$lib/paraglide/messages';

	let { rating }: { rating: number } = $props();
</script>

<!-- The user's stars in a list row: one star and the number. -->
<span class="type-meta inline-flex shrink-0 items-center gap-[3px] text-ink" aria-hidden="true">
	<Star class="size-3" fill="currentColor" strokeWidth={1.6} />{rating}
</span>
<span class="sr-only">{m.ledger_rating_spoken({ count: rating })}</span>
