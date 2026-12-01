<script lang="ts">
	import DashboardCard from '$lib/components/dashboard/DashboardCard.svelte';
	import NumText from '$lib/components/ledger/NumText.svelte';
	import LedgerFigure from './LedgerFigure.svelte';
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
<DashboardCard title={m.streaks_title()} contentClass="flex flex-col gap-2.5 pt-2.5">
	{#snippet headerRight()}
		{#if isPersonalBest}
			<!-- A 36px box, like a section action, so the status sits on the title's line. -->
			<span class="flex h-9 items-center text-xs font-semibold text-positive">
				{m.streaks_personal_best()}
			</span>
		{/if}
	{/snippet}
	<LedgerFigure
		value={currentStreak}
		label={currentStreak === 1 ? m.ledger_day_day() : m.streaks_days_unit()}
	>
		{#snippet aside()}
			{#if !isPersonalBest && longestStreak > 0}
				<NumText format={(v) => m.streaks_longest({ count: v })} value={String(longestStreak)} />
			{/if}
		{/snippet}
	</LedgerFigure>
	{#if currentStreak === 0 && longestStreak === 0}
		<p class="type-label text-ink-secondary">{m.streaks_no_streak()}</p>
	{/if}
</DashboardCard>
