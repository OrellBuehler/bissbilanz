<script lang="ts">
	import HeroNumber from '$lib/components/ledger/HeroNumber.svelte';
	import { onMount } from 'svelte';
	import Plus from '@lucide/svelte/icons/plus';
	import SleepLogForm from './SleepLogForm.svelte';
	import SleepTrendChart from './SleepTrendChart.svelte';
	import SleepHistoryList from './SleepHistoryList.svelte';
	import SleepStatsHeader from './SleepStatsHeader.svelte';
	import LedgerSection from '$lib/components/ledger/LedgerSection.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import SectionAction from '$lib/components/ledger/SectionAction.svelte';
	import ScaleBar from '$lib/components/ledger/ScaleBar.svelte';
	import AnalyticsGroupSection from '$lib/components/insights/AnalyticsGroupSection.svelte';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import { sleepService } from '$lib/services/sleep-service.svelte';
	import type { DexieSleepEntry } from '$lib/db/types';
	import { daysAgo } from '$lib/utils/dates';
	import * as m from '$lib/paraglide/messages';
	import { formatNumber } from '$lib/utils/number';

	let {
		rangeDays,
		mode = 'page',
		logOpen = $bindable(false)
	}: {
		/** The Insights range; the sleep page leaves it unset (the chart has its own control). */
		rangeDays?: number;
		/** `page`: the sleep screen (last night as the figure, full history). `tab`: inside Insights. */
		mode?: 'page' | 'tab';
		/** Opens the log form; the sleep screen's header "+" binds this. */
		logOpen?: boolean;
	} = $props();

	const live = useLiveQuery(() => sleepService.entries(), [] as DexieSleepEntry[]);
	const entries = $derived(live.value);

	// The range average for the Insights tab: hours as the figure, quality on a 0-10 scale.
	const rangeSummary = $derived.by(() => {
		const since = daysAgo(rangeDays ?? 30);
		const recent = entries.filter((e) => e.entryDate >= since);
		const avg = (values: number[]) =>
			values.length > 0 ? values.reduce((sum, v) => sum + v, 0) / values.length : null;
		const avgHours = avg(recent.map((e) => e.durationMinutes / 60));
		// Imported nights carry a device-estimated score; keep it out of the
		// average of the user's own ratings unless there is nothing else.
		const rated = recent.filter((e) => !e.source || e.source === 'manual');
		const imported = recent.length - rated.length;
		const avgQuality = avg((rated.length > 0 ? rated : recent).map((e) => e.quality));
		const qualityHint =
			rated.length === 0 && imported > 0
				? m.insights_summary_sleep_estimated()
				: imported > 0
					? m.insights_summary_sleep_imported_excluded({ count: imported.toString() })
					: null;
		return { avgHours, avgQuality, qualityHint, nights: recent.length };
	});

	onMount(() => {
		sleepService.refresh();
	});
</script>

{#snippet addAction()}
	<SectionAction label={m.sleep_log()} icon={Plus} onclick={() => (logOpen = true)} />
{/snippet}

<div class="flex flex-col gap-10 pb-8">
	{#if live.loading}
		<div class="h-64 rounded-lg bg-raised motion-safe:animate-pulse"></div>
	{:else if mode === 'page'}
		<!-- The sleep screen: last night as the headline, charts on the left, nights on the right. -->
		<div
			class="grid grid-cols-1 gap-x-14 gap-y-10 xl:grid-cols-[minmax(0,1fr)_30rem] xl:items-start"
		>
			<div class="flex min-w-0 flex-col gap-8">
				<SleepStatsHeader {entries} />
				<SleepTrendChart {entries} />
			</div>
			<LedgerSection title={m.sleep_history()} total={entries.length} id="sleep-history">
				<SleepHistoryList {entries} onChanged={() => sleepService.refresh()} />
			</LedgerSection>
		</div>
	{:else}
		<div class="grid grid-cols-1 gap-x-14 gap-y-10 lg:grid-cols-2 lg:items-start">
			<LedgerSection title={m.nav_sleep()} trailing={addAction} gap="loose" id="insights-sleep">
				<HeroNumber
					value={rangeSummary.avgHours === null ? '—' : formatNumber(rangeSummary.avgHours, 1)}
					unit={m.ledger_insights_sleep_avg_label()}
					size="figure"
					tone="ink"
				/>
				{#if rangeSummary.avgQuality !== null}
					<div class="flex flex-col gap-2.5">
						<div class="flex items-baseline justify-between gap-3">
							<span class="type-body-dense text-ink">{m.sleep_stats_avg_quality()}</span>
							<span class="type-row-value text-ink"
								>{formatNumber(rangeSummary.avgQuality, 1)}/10</span
							>
						</div>
						<ScaleBar
							marker={rangeSummary.avgQuality / 10}
							ticks={[
								{ at: 0, label: '0' },
								{ at: 0.5, label: '5' },
								{ at: 1, label: '10' }
							]}
							label={m.ledger_insights_sleep_quality_scale({
								value: formatNumber(rangeSummary.avgQuality, 1)
							})}
						/>
						{#if rangeSummary.qualityHint}
							<p class="type-label text-ink-secondary">{rangeSummary.qualityHint}</p>
						{/if}
					</div>
				{/if}
				<LedgerRow
					label={m.insights_summary_nights()}
					value={rangeSummary.nights}
					density="dense"
					class="-mt-2"
				/>
				<SleepTrendChart {entries} {rangeDays} />
			</LedgerSection>

			<LedgerSection
				title={m.ledger_insights_recent_sleep()}
				total={entries.length}
				id="insights-sleep-recent"
			>
				<SleepHistoryList {entries} limit={5} onChanged={() => sleepService.refresh()} />
				<LedgerRow label={m.sleep_open_page()} href="/sleep" chevron divider={false} />
			</LedgerSection>
		</div>
	{/if}

	<AnalyticsGroupSection group="sleep-insights" {rangeDays} />
</div>

<SleepLogForm bind:open={logOpen} onLogged={() => sleepService.refresh()} />
