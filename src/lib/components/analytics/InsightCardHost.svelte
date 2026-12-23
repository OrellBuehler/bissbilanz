<script lang="ts">
	import { insightWindowDays } from '$lib/analytics/insight-windows';
	import { setInsightBasisContext, setInsightPinContext } from '$lib/insights/context';
	import { cardDataDays, type InsightCardDefinition } from '$lib/insights/registry';
	import { sliceBundle, windowStart, type AnalyticsBundle } from '$lib/insights/sources';
	import InsightCardError from './InsightCardError.svelte';

	let {
		card,
		bundle,
		loading,
		pinned,
		onTogglePin,
		sourceError = false,
		rangeDays
	}: {
		card: InsightCardDefinition;
		bundle: AnalyticsBundle;
		loading: boolean;
		pinned: boolean;
		onTogglePin: () => void;
		/** True when at least one of this card's declared sources failed to load. */
		sourceError?: boolean;
		/**
		 * The Insights range. The card then reads its own window of days
		 * (`insightWindowDays`) and says so when that differs from the range;
		 * without it (pinned on Home) the card reads whatever was loaded.
		 */
		rangeDays?: number;
	} = $props();

	setInsightPinContext(() => ({ id: card.id, pinned, toggle: onTogglePin }));

	const windowDays = $derived(rangeDays ? insightWindowDays(card.id, rangeDays) : null);
	setInsightBasisContext(() =>
		windowDays !== null && windowDays !== rangeDays ? windowDays : null
	);

	const CardComponent = $derived(card.component);
	const cardProps = $derived(
		card.props(
			rangeDays
				? sliceBundle(bundle, card.sources, windowStart(cardDataDays(card, rangeDays)))
				: bundle,
			loading,
			windowDays === null ? null : windowStart(windowDays)
		)
	);
</script>

{#if sourceError && !loading}
	<InsightCardError title={card.title()} />
{:else}
	<CardComponent {...cardProps} />
{/if}
