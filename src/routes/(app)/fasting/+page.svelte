<script lang="ts">
	import { onMount } from 'svelte';
	import { Button } from '$lib/components/ui/button/index.js';
	import FastingTimerCard from '$lib/components/fasting/FastingTimerCard.svelte';
	import FastingEditModal from '$lib/components/fasting/FastingEditModal.svelte';
	import ScreenHeader from '$lib/components/ledger/ScreenHeader.svelte';
	import LedgerSection from '$lib/components/ledger/LedgerSection.svelte';
	import SectionHeader from '$lib/components/ledger/SectionHeader.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import Check from '@lucide/svelte/icons/check';
	import { useLiveQuery } from '$lib/db/live.svelte';
	import { fastingService, FASTING_PAGE_SIZE } from '$lib/services/fasting-service.svelte';
	import { dayPropertiesService } from '$lib/services/day-properties-service.svelte';
	import type { DexieFastingSession } from '$lib/db/types';
	import { formatTime } from '$lib/utils/dates';
	import { shortDayLabel } from '$lib/utils/ledger-dates';
	import { fastReachedTarget, localDateOf, summarizeFasts } from '$lib/utils/fasting';
	import { deviceTimeZone } from '$lib/analytics/local-time';
	import * as m from '$lib/paraglide/messages';

	const sessionsQuery = useLiveQuery(() => fastingService.sessions(), [] as DexieFastingSession[]);
	const fasts = $derived(sessionsQuery.value);

	let limit = $state(FASTING_PAGE_SIZE);
	let hasMore = $state(false);
	let loadingMore = $state(false);
	let editing = $state<DexieFastingSession | null>(null);
	let editOpen = $state(false);
	let now = $state(Date.now());

	const summary = $derived(summarizeFasts(fasts, now));

	onMount(async () => {
		({ hasMore } = await fastingService.refresh(limit));
	});

	const loadMore = async () => {
		loadingMore = true;
		limit += FASTING_PAGE_SIZE;
		({ hasMore } = await fastingService.refresh(limit));
		loadingMore = false;
	};

	const onCompleted = async (session: {
		id: string;
		startedAt: string;
		endedAt: string;
		targetHours: number;
	}) => {
		await fastingService.complete(session);
		// Same as the mobile apps: finishing a fast marks the end day as a fasting day.
		await dayPropertiesService.setFastingDay(
			localDateOf(Date.parse(session.endedAt), deviceTimeZone()),
			true
		);
		now = Date.now();
	};

	const openEdit = (fast: DexieFastingSession) => {
		editing = fast;
		editOpen = true;
	};

	const saveEdit = async (
		id: string,
		patch: { startedAt: string; endedAt: string; targetHours: number }
	) => {
		await fastingService.update(id, patch);
	};

	const deleteFast = async (id: string) => {
		await fastingService.delete(id);
	};

	const localIso = (iso: string) => localDateOf(Date.parse(iso), deviceTimeZone());

	// "16:24" — hours and minutes of a finished fast, in mono like the timer.
	const clock = (ms: number) => {
		const minutes = Math.max(0, Math.round(ms / 60_000));
		return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, '0')}`;
	};
</script>

<svelte:head>
	<title>{m.nav_fasting()} — {m.app_title()}</title>
</svelte:head>

<!-- Fills the screen so the action bar sits at the bottom. -->
<div class="flex min-h-[calc(100dvh-1.75rem)] flex-col gap-[22px]">
	<ScreenHeader title={m.nav_fasting()} />

	<FastingTimerCard {onCompleted}>
		{#snippet aside()}
			{#if fasts.length > 0}
				<section class="flex flex-col gap-3" aria-labelledby="fasting-summary">
					<SectionHeader id="fasting-summary" title={m.ledger_day_summary()} />
					<dl class="grid grid-cols-3 gap-x-3.5">
						<div class="flex flex-col gap-1.5">
							<dt class="text-xs text-ink-secondary">{m.fasting_summary_this_week()}</dt>
							<dd class="type-value text-ink">{summary.thisWeek}</dd>
						</div>
						<div class="flex flex-col gap-1.5">
							<dt class="text-xs text-ink-secondary">{m.fasting_summary_average()}</dt>
							<dd class="type-value text-ink">
								{clock(summary.averageMinutes * 60_000)}<span
									class="text-xs font-normal text-ink-secondary">{' h'}</span
								>
							</dd>
						</div>
						<div class="flex flex-col gap-1.5">
							<dt class="text-xs text-ink-secondary">{m.fasting_summary_longest()}</dt>
							<dd class="type-value text-ink">
								{clock(summary.longestMinutes * 60_000)}<span
									class="text-xs font-normal text-ink-secondary">{' h'}</span
								>
							</dd>
						</div>
					</dl>
				</section>
			{/if}

			<LedgerSection title={m.ledger_day_history()} id="fasting-history">
				{#each fasts as fast (fast.id)}
					{@const reached = fastReachedTarget(fast)}
					<LedgerRow
						labelSize="body"
						density="picker"
						onclick={() => openEdit(fast)}
						ariaLabel={[
							shortDayLabel(localIso(fast.startedAt)),
							`${formatTime(fast.startedAt)} – ${formatTime(fast.endedAt)}`,
							clock(Date.parse(fast.endedAt) - Date.parse(fast.startedAt)),
							reached ? m.fasting_target_reached() : null
						]
							.filter(Boolean)
							.join(', ')}
					>
						{#snippet labelContent()}
							<span class="type-body num text-ink">{shortDayLabel(localIso(fast.startedAt))}</span>
							<span class="type-label text-ink-secondary">
								<span class="num">{formatTime(fast.startedAt)} – {formatTime(fast.endedAt)}</span>
								·
								{m.fasting_target_hours({ hours: fast.targetHours })}
							</span>
						{/snippet}
						{#snippet valueContent()}
							<span class="flex items-center gap-2">
								<span class="type-row-value-large {reached ? 'text-positive' : 'text-ink'}"
									>{clock(Date.parse(fast.endedAt) - Date.parse(fast.startedAt))}</span
								>
								{#if reached}
									<Check class="size-[18px] text-positive" strokeWidth={2.2} aria-hidden="true" />
								{:else}
									<span class="size-[18px]" aria-hidden="true"></span>
								{/if}
							</span>
						{/snippet}
					</LedgerRow>
				{:else}
					<p class="type-label py-4 text-ink-secondary">{m.fasting_history_empty()}</p>
				{/each}
				{#if fasts.length > 0}
					<p class="type-label pt-2.5 text-ink-secondary">{m.fasting_history_hint()}</p>
				{/if}
				{#if hasMore}
					<div class="pt-3">
						<Button
							variant="outline"
							size="sm"
							class="w-full"
							disabled={loadingMore}
							onclick={loadMore}
						>
							{m.fasting_history_load_more()}
						</Button>
					</div>
				{/if}
			</LedgerSection>
		{/snippet}
	</FastingTimerCard>
</div>

<FastingEditModal bind:open={editOpen} fast={editing} onSave={saveEdit} onDelete={deleteFast} />
