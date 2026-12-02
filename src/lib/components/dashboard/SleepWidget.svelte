<script lang="ts">
	import DashboardCard from '$lib/components/dashboard/DashboardCard.svelte';
	import SectionAction from '$lib/components/ledger/SectionAction.svelte';
	import NumText from '$lib/components/ledger/NumText.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import HeroNumber from '$lib/components/ledger/HeroNumber.svelte';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import { sleepService } from '$lib/services/sleep-service.svelte';
	import { timeLabel } from '$lib/utils/ledger-dates';
	import * as m from '$lib/paraglide/messages';
	import { formatNumber } from '$lib/utils/number';

	let { date }: { date: string } = $props();

	const entryQuery = useLiveQuery(() => sleepService.entryForDate(date), undefined);
	const entry = $derived(entryQuery.value);
	const loading = $derived(entryQuery.loading);

	// "7:32" in mono, read as hours and minutes.
	const clock = $derived.by(() => {
		if (!entry) return null;
		const hours = Math.floor(entry.durationMinutes / 60);
		const minutes = entry.durationMinutes % 60;
		return `${hours}:${String(minutes).padStart(2, '0')}`;
	});
</script>

<!-- Last night: the duration as the figure, quality and bed/wake times beside it. -->
<DashboardCard title={m.sleep_widget_title()} contentClass="flex flex-col gap-2.5 pt-2.5">
	{#snippet headerRight()}
		<SectionAction label={m.insights_see_more()} href="/sleep"
			>{m.insights_see_more()}</SectionAction
		>
	{/snippet}
	{#if loading}
		<p class="type-label text-ink-secondary">{m.add_food_loading()}</p>
	{:else if entry && clock}
		<HeroNumber value={clock} unit={m.ledger_day_hours()} size="figure" tone="ink">
			{#snippet trailing()}
				<span class="block">
					<NumText
						format={(v) => `${m.sleep_widget_quality_label()} ${v}`}
						value="{formatNumber(entry.quality)}/10"
					/>
				</span>
				{#if entry.bedtime || entry.wakeTime}
					<span class="num block">
						{#if entry.bedtime}{timeLabel(
								entry.bedtime
							)}{/if}{#if entry.bedtime && entry.wakeTime}{' – '}{/if}{#if entry.wakeTime}{timeLabel(
								entry.wakeTime
							)}{/if}
					</span>
				{/if}
			{/snippet}
		</HeroNumber>
	{:else}
		<p class="type-label text-ink-secondary">{m.sleep_widget_no_data()}</p>
		<div>
			<Button variant="outline" size="sm" href="/sleep">{m.sleep_widget_log_prompt()}</Button>
		</div>
	{/if}
</DashboardCard>
