<script lang="ts">
	import DashboardCard from '$lib/components/dashboard/DashboardCard.svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import NumberInput from '$lib/components/shared/NumberInput.svelte';
	import { weightService } from '$lib/services/weight-service.svelte';
	import { goalsService } from '$lib/services/goals-service.svelte';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import { today } from '$lib/utils/dates';
	import { formatKg } from '$lib/utils/number';
	import { shortDayLabel } from '$lib/utils/ledger-dates';
	import NumText from '$lib/components/ledger/NumText.svelte';
	import HeroNumber from '$lib/components/ledger/HeroNumber.svelte';
	import { toast } from 'svelte-sonner';
	import SectionAction from '$lib/components/ledger/SectionAction.svelte';
	import * as Sentry from '@sentry/sveltekit';
	import * as m from '$lib/paraglide/messages';

	let {
		weightKg = null,
		entryDate = null
	}: {
		weightKg: number | null;
		entryDate: string | null;
	} = $props();

	let inputValue = $state<number | null>(null);
	let saving = $state(false);

	const isToday = $derived(entryDate === today());

	const cachedGoals = useLiveQuery(() => goalsService.goals(), undefined);
	const targetWeightKg = $derived(cachedGoals.value?.targetWeightKg ?? null);
	const distanceToTarget = $derived(
		weightKg != null && targetWeightKg != null ? targetWeightKg - weightKg : null
	);

	const logWeight = async (e: Event) => {
		e.preventDefault();
		const kg = inputValue;
		if (kg == null || kg <= 0) return;
		saving = true;
		try {
			await weightService.create({ weightKg: kg, entryDate: today() });
			inputValue = null;
		} catch (err) {
			Sentry.captureException(err, { extra: { kg } });
			toast.error(m.weight_log_failed());
		} finally {
			saving = false;
		}
	};
</script>

<!-- The latest weigh-in as the figure, its date and the distance to the target beside it. -->
<DashboardCard title={m.dashboard_weight()} contentClass="flex flex-col gap-2.5 pt-2.5">
	{#snippet headerRight()}
		<SectionAction label={m.dashboard_weight_view_all()} href="/weight">
			{m.insights_see_more()}
		</SectionAction>
	{/snippet}
	{#if weightKg != null}
		<HeroNumber value={formatKg(weightKg)} unit={m.ledger_day_kg()} size="figure" tone="ink">
			{#snippet trailing()}
				{#if entryDate}
					<span class="num block">{shortDayLabel(entryDate)}</span>
				{/if}
				{#if distanceToTarget != null}
					<span class="block">
						{#if Math.abs(distanceToTarget) <= 0.25}
							{m.dashboard_weight_target_reached()}
						{:else}
							<NumText
								format={(v) => m.dashboard_weight_to_target({ value: v })}
								value={formatKg(Math.abs(distanceToTarget))}
							/>
						{/if}
					</span>
				{/if}
			{/snippet}
		</HeroNumber>
	{:else}
		<p class="type-label text-ink-secondary">{m.dashboard_weight_no_entries()}</p>
	{/if}
	{#if !isToday}
		<form onsubmit={logWeight} class="flex gap-2 pt-1">
			<div class="relative min-w-0 flex-1">
				<NumberInput
					aria-label={m.ledger_day_weight_today()}
					bind:value={inputValue}
					class="pr-10 text-right font-mono"
				/>
				<span
					class="type-label pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-ink-secondary"
					aria-hidden="true">{m.ledger_day_kg()}</span
				>
			</div>
			<Button type="submit" disabled={saving || inputValue == null}>
				{m.dashboard_weight_log()}
			</Button>
		</form>
	{/if}
</DashboardCard>
