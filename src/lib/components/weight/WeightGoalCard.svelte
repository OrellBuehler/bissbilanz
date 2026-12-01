<script lang="ts">
	import LedgerSection from '$lib/components/ledger/LedgerSection.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import SectionAction from '$lib/components/ledger/SectionAction.svelte';
	import type { SectionStatusTone } from '$lib/components/ledger/SectionHeader.svelte';
	import { signed } from '$lib/components/insights/ledger-insights';
	import { formatKg } from '$lib/utils/number';
	import { formatDateLabel } from '$lib/utils/dates';
	import * as m from '$lib/paraglide/messages';
	import type { GoalProjection } from '$lib/analytics/weight-goal';

	let { projection }: { projection: GoalProjection | null } = $props();

	const statusLabel = $derived.by(() => {
		switch (projection?.status) {
			case 'reached':
				return m.weight_target_reached();
			case 'on_track':
				return m.weight_target_on_track();
			case 'behind':
				return m.weight_target_behind();
			case 'stalled':
				return m.weight_target_stalled();
			default:
				return m.weight_target_unknown();
		}
	});

	const statusTone = $derived.by((): SectionStatusTone => {
		switch (projection?.status) {
			case 'reached':
			case 'on_track':
				return 'positive';
			case 'behind':
			case 'stalled':
				return 'warning';
			default:
				return 'secondary';
		}
	});
</script>

<LedgerSection
	title={m.weight_target()}
	status={projection ? statusLabel : undefined}
	statusTone={projection ? statusTone : 'secondary'}
	id="weight-target"
>
	{#snippet trailing()}
		<SectionAction
			label={projection ? m.weight_target_edit() : m.weight_target_set()}
			href="/goals"
		>
			{projection ? m.weight_target_edit() : m.weight_target_set()}
		</SectionAction>
	{/snippet}

	{#if !projection}
		<p class="type-body-dense py-3 text-ink-secondary">{m.weight_target_none()}</p>
	{:else}
		<LedgerRow
			label={m.weight_target_value()}
			value="{formatKg(projection.targetWeightKg)} kg"
			valueTone="ink"
			density="dense"
		/>
		<LedgerRow
			label={m.weight_target_remaining()}
			value={projection.reached ? '—' : `${formatKg(Math.abs(projection.remainingKg))} kg`}
			density="dense"
		/>
		<LedgerRow
			label={m.weight_target_projected()}
			value={projection.projectedDate ? formatDateLabel(projection.projectedDate) : '—'}
			density="dense"
		/>
		<LedgerRow
			label={m.weight_target_by_date()}
			caption={projection.daysUntilTargetDate != null
				? projection.daysUntilTargetDate > 0
					? m.weight_target_days_left({ days: String(projection.daysUntilTargetDate) })
					: m.weight_target_date_passed()
				: undefined}
			value={projection.targetDate ? formatDateLabel(projection.targetDate) : '—'}
			density="dense"
		/>
		{#if projection.requiredRatePerWeekKg != null}
			<LedgerRow
				label={m.weight_target_required_rate()}
				value="{signed(projection.requiredRatePerWeekKg)} {m.analytics_kg_per_week()}"
				density="dense"
			/>
		{/if}
		{#if !projection.reached && projection.projectedDate === null}
			<p class="type-label pt-2.5 text-ink-secondary">{m.weight_target_no_projection()}</p>
		{/if}
	{/if}
</LedgerSection>
