<script lang="ts">
	import { onMount } from 'svelte';
	import * as Sentry from '@sentry/sveltekit';
	import { toast } from 'svelte-sonner';
	import { Button } from '$lib/components/ui/button/index.js';
	import SettingsSubheader from '$lib/components/settings/SettingsSubheader.svelte';
	import NumText from '$lib/components/ledger/NumText.svelte';
	import MonoNumbers from '$lib/components/settings/MonoNumbers.svelte';
	import { Progress } from '$lib/components/ui/progress/index.js';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import CircleStop from '@lucide/svelte/icons/circle-stop';
	import LoaderCircle from '@lucide/svelte/icons/loader-circle';
	import RotateCw from '@lucide/svelte/icons/rotate-cw';
	import {
		FoodEnrichmentRequestError,
		foodService,
		type FoodEnrichmentStatus
	} from '$lib/services/food-service.svelte';
	import * as m from '$lib/paraglide/messages';

	const POLL_MS = 3000;
	const MAX_LOAD_FAILURES = 3;

	let status = $state<FoodEnrichmentStatus | null>(null);
	let busy = $state(false);
	let loadFailures = $state(0);
	let polling = $state(false);
	let timer: ReturnType<typeof setTimeout> | undefined;
	let destroyed = false;
	let latestRequest = 0;

	const isActive = (value: FoodEnrichmentStatus | null) =>
		value?.job?.state === 'queued' || value?.job?.state === 'running';

	const job = $derived(status?.job ?? null);
	const active = $derived(isActive(status));
	const stalled = $derived(loadFailures > 0 && !polling);
	const percent = $derived(
		job && job.total > 0 ? Math.min(100, Math.round((job.processed / job.total) * 100)) : 0
	);
	const finishedAt = $derived(
		job?.finishedAt
			? new Date(job.finishedAt).toLocaleString(undefined, {
					dateStyle: 'medium',
					timeStyle: 'short'
				})
			: ''
	);

	function report(error: unknown) {
		if (error instanceof FoodEnrichmentRequestError) {
			Sentry.addBreadcrumb({
				category: 'food-enrichment',
				level: 'warning',
				message: error.message,
				data: { status: error.status }
			});
			return;
		}
		Sentry.captureException(error, { extra: { context: 'settings.food-enrichment' } });
	}

	function schedule(delay: number) {
		clearTimeout(timer);
		polling = !destroyed && isActive(status) && loadFailures < MAX_LOAD_FAILURES;
		timer = polling ? setTimeout(() => void load(), delay) : undefined;
	}

	function apply(next: FoodEnrichmentStatus) {
		if (destroyed) return;
		const finished = isActive(status) && !isActive(next);
		status = next;
		loadFailures = 0;
		if (finished && (next.job?.updated ?? 0) > 0) foodService.refresh().catch(report);
		schedule(POLL_MS);
	}

	async function load() {
		const request = ++latestRequest;
		try {
			const next = await foodService.enrichmentStatus();
			if (request === latestRequest) apply(next);
		} catch (error) {
			if (destroyed || request !== latestRequest) return;
			report(error);
			loadFailures += 1;
			schedule(POLL_MS * 2);
		}
	}

	function retry() {
		loadFailures = 0;
		void load();
	}

	async function run(action: () => Promise<FoodEnrichmentStatus>) {
		if (!navigator.onLine) {
			toast.error(m.quality_enrich_offline());
			return;
		}
		busy = true;
		clearTimeout(timer);
		const request = ++latestRequest;
		try {
			const next = await action();
			if (request === latestRequest) apply(next);
		} catch (error) {
			if (destroyed || request !== latestRequest) return;
			report(error);
			toast.error(m.settings_enrich_foods_action_failed());
		} finally {
			busy = false;
		}
	}

	onMount(() => {
		void load();
		return () => {
			destroyed = true;
			clearTimeout(timer);
		};
	});
</script>

<SettingsSubheader
	title={m.settings_enrich_foods_title()}
	description={m.settings_enrich_foods_desc()}
/>

{#if stalled}
	<div class="flex min-h-12 items-center justify-between gap-3 border-b border-hairline py-2">
		<p class="type-label text-destructive">{m.settings_enrich_foods_load_failed()}</p>
		<Button variant="outline" size="sm" onclick={retry}>
			<RotateCw />
			{m.settings_enrich_foods_retry()}
		</Button>
	</div>
{/if}
{#if !status}
	{#if !stalled}
		<div
			class="type-label flex min-h-12 items-center gap-2 border-b border-hairline text-ink-secondary"
		>
			<LoaderCircle class="size-4 animate-spin" />
			{m.settings_enrich_foods_loading()}
		</div>
	{/if}
{:else if active && job}
	<div class="flex flex-col gap-2 border-b border-hairline py-3" role="status">
		<div class="flex items-center justify-between gap-3">
			<span class="type-body flex min-w-0 items-center gap-2 text-ink">
				<LoaderCircle class="size-4 shrink-0 animate-spin text-ink-secondary" />
				<span class="min-w-0">
					{#if job.state === 'queued'}
						{m.settings_enrich_foods_queued()}
					{:else}
						<MonoNumbers
							text={m.settings_enrich_foods_progress({
								processed: String(job.processed),
								total: String(job.total)
							})}
						/>
					{/if}
				</span>
			</span>
			<span class="type-row-value shrink-0 text-ink-secondary">{percent}%</span>
		</div>
		<Progress value={percent} aria-label={m.settings_enrich_foods_title()} />
		<p class="type-meta text-ink-secondary">
			{m.settings_enrich_foods_counts({
				updated: String(job.updated),
				notFound: String(job.notFound),
				failed: String(job.failed)
			})}
		</p>
		<p class="type-label text-ink-secondary">{m.settings_enrich_foods_background()}</p>
	</div>
	<div class="pt-3">
		<Button
			variant="outline"
			size="sm"
			disabled={busy}
			onclick={() => run(foodService.cancelEnrichment)}
		>
			<CircleStop />
			{m.settings_enrich_foods_stop()}
		</Button>
	</div>
{:else}
	<div class="flex min-h-12 flex-col justify-center gap-1 border-b border-hairline py-3">
		<p class="type-body text-ink">
			{#if status.candidates > 0}
				<NumText
					format={(count) => m.settings_enrich_foods_candidates({ count })}
					value={status.candidates}
				/>
			{:else}
				{m.settings_enrich_foods_none()}
			{/if}
		</p>
		{#if job}
			<p class="type-label text-ink-secondary">
				<MonoNumbers
					text={job.state === 'cancelled'
						? m.settings_enrich_foods_last_cancelled({
								date: finishedAt,
								processed: String(job.processed),
								total: String(job.total)
							})
						: job.state === 'failed'
							? m.settings_enrich_foods_last_failed({
									date: finishedAt,
									processed: String(job.processed),
									total: String(job.total)
								})
							: m.settings_enrich_foods_last_completed({
									date: finishedAt,
									processed: String(job.processed)
								})}
				/>
			</p>
			<p class="type-meta text-ink-secondary">
				{m.settings_enrich_foods_counts({
					updated: String(job.updated),
					notFound: String(job.notFound),
					failed: String(job.failed)
				})}
			</p>
		{/if}
	</div>
	<div class="pt-3">
		<Button
			variant="outline"
			size="sm"
			disabled={busy || status.candidates === 0}
			onclick={() => run(foodService.startEnrichment)}
		>
			{#if busy}
				<LoaderCircle class="animate-spin" />
			{:else}
				<Sparkles />
			{/if}
			{m.settings_enrich_foods_start()}
		</Button>
	</div>
{/if}
