<script lang="ts">
	import * as Sentry from '@sentry/sveltekit';
	import SectionAction from '$lib/components/ledger/SectionAction.svelte';
	import InsightCardHost from '$lib/components/analytics/InsightCardHost.svelte';
	import { INSIGHT_CARDS, sourcesForCards } from '$lib/insights/registry';
	import {
		EMPTY_ANALYTICS_BUNDLE,
		loadAnalyticsSources,
		type AnalyticsBundle,
		type AnalyticsSourceId
	} from '$lib/insights/sources';
	import { createPinStore } from '$lib/insights/pin-store.svelte';
	import * as m from '$lib/paraglide/messages';

	const pinStore = createPinStore();
	const cards = $derived(pinStore.pins.map((id) => INSIGHT_CARDS[id]));

	let loading = $state(true);
	let bundle = $state<AnalyticsBundle>({ ...EMPTY_ANALYTICS_BUNDLE });
	let failedSources = $state<AnalyticsSourceId[]>([]);
	let loadedKey = '';

	// Only the sources the pinned cards declare are fetched, so Home never pulls
	// the full analytics surface.
	$effect(() => {
		const ids = pinStore.pins;
		const key = ids.join(',');
		if (key === loadedKey) return;
		if (ids.length === 0) {
			loadedKey = key;
			bundle = { ...EMPTY_ANALYTICS_BUNDLE };
			failedSources = [];
			loading = false;
			return;
		}
		loadedKey = key;
		loading = true;
		const controller = new AbortController();
		(async () => {
			try {
				const result = await loadAnalyticsSources(sourcesForCards(ids), controller.signal);
				bundle = result.bundle;
				failedSources = result.failedSources;
			} catch (e) {
				if (e instanceof DOMException && e.name === 'AbortError') return;
				if (navigator.onLine)
					Sentry.captureException(e, { extra: { context: 'PinnedInsights.load' } });
			} finally {
				if (!controller.signal.aborted) loading = false;
			}
		})();
		return () => controller.abort();
	});

	function cardHasError(cardSources: readonly AnalyticsSourceId[]): boolean {
		return cardSources.some((s) => failedSources.includes(s));
	}
</script>

{#if cards.length > 0}
	<!-- Insights pinned from the Insights page, under one eyebrow; each card is its own ledger group. -->
	<section class="flex flex-col gap-3" aria-labelledby="pinned-insights-heading">
		<div class="-mb-1 flex min-h-9 items-center justify-between gap-3">
			<h2 id="pinned-insights-heading" class="type-eyebrow text-ink-secondary">
				{m.insights_pinned_section()}
			</h2>
			<SectionAction label={m.insights_title()} href="/insights">{m.insights_title()}</SectionAction
			>
		</div>
		<div class="grid gap-x-14 gap-y-[22px] lg:grid-cols-2 xl:grid-cols-1">
			{#each cards as card (card.id)}
				<InsightCardHost
					{card}
					{bundle}
					{loading}
					sourceError={cardHasError(card.sources)}
					pinned={true}
					onTogglePin={() => pinStore.toggle(card.id)}
				/>
			{/each}
		</div>
	</section>
{/if}
