<script lang="ts">
	import DashboardCard from '$lib/components/dashboard/DashboardCard.svelte';
	import HeroNumber from '$lib/components/ledger/HeroNumber.svelte';
	import NumText from '$lib/components/ledger/NumText.svelte';
	import * as m from '$lib/paraglide/messages';

	let {
		currentStreak,
		longestStreak
	}: {
		currentStreak: number;
		longestStreak: number;
	} = $props();

	const isPersonalBest = $derived(currentStreak === longestStreak && currentStreak > 0);
</script>

<!-- The logging streak: the current run of days as the figure, the longest beside it. -->
<DashboardCard
	title={m.streaks_title()}
	status={isPersonalBest ? m.streaks_personal_best() : undefined}
	statusTone="positive"
	contentClass="flex flex-col gap-2.5 pt-2.5"
>
	<HeroNumber
		value={currentStreak}
		unit={currentStreak === 1 ? m.ledger_day_day() : m.streaks_days_unit()}
		size="figure"
		tone="ink"
	>
		{#snippet trailing()}
			{#if !isPersonalBest && longestStreak > 0}
				<NumText format={(v) => m.streaks_longest({ count: v })} value={String(longestStreak)} />
			{/if}
		{/snippet}
	</HeroNumber>
	{#if currentStreak === 0 && longestStreak === 0}
		<p class="type-label text-ink-secondary">{m.streaks_no_streak()}</p>
	{/if}
</DashboardCard>
