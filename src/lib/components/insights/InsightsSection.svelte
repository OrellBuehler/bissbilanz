<script lang="ts">
	import NumText from '$lib/components/ledger/NumText.svelte';
	import * as Sentry from '@sentry/sveltekit';
	import { onMount, type Snippet } from 'svelte';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import { Button } from '$lib/components/ui/button/index.js';
	import * as m from '$lib/paraglide/messages';

	let {
		title,
		sectionId,
		teaser = null,
		cardCount = 0,
		missingDays = 0,
		loading = false,
		error = false,
		onRetry,
		children
	}: {
		title: string;
		sectionId: string;
		teaser?: string | null;
		cardCount?: number;
		missingDays?: number;
		loading?: boolean;
		/** True when at least one of the section's sources failed to load. */
		error?: boolean;
		onRetry?: () => void;
		children: Snippet;
	} = $props();

	const subtitle = $derived.by(() => {
		if (loading) return null;
		if (error) return m.insights_section_error();
		if (missingDays > 0) return m.insights_section_needs_days({ count: missingDays.toString() });
		return teaser;
	});

	// Same remembered state as before the redesign (insights.<id>.collapsed).
	let userChoice = $state<boolean | null>(null);
	const open = $derived(userChoice ?? (missingDays === 0 || error));
	const storageKey = $derived(`insights.${sectionId}.collapsed`);

	onMount(() => {
		try {
			const stored = localStorage.getItem(storageKey);
			if (stored === 'true' || stored === 'false') userChoice = stored === 'false';
		} catch (err) {
			Sentry.captureException(err, { level: 'warning', extra: { storageKey } });
		}
	});

	function toggle() {
		userChoice = !open;
		try {
			localStorage.setItem(storageKey, String(!userChoice));
		} catch (err) {
			Sentry.captureException(err, { level: 'warning', extra: { storageKey } });
		}
	}
</script>

<!--
	A group of insight cards. The group is a plain heading (the cards below it
	carry the eyebrow-on-rule headers), collapsible and remembered per device.
-->
<section class="flex flex-col gap-5" aria-labelledby="insights-group-{sectionId}">
	<div class="flex flex-col gap-0.5">
		<h2 id="insights-group-{sectionId}" class="type-unit text-ink">
			<button
				type="button"
				class="-mx-2 flex w-[calc(100%+1rem)] items-center justify-between gap-3 rounded-lg px-2 py-1 text-left hover:bg-raised"
				aria-expanded={open}
				aria-controls="insights-group-{sectionId}-content"
				onclick={toggle}
			>
				<span class="min-w-0">{title}</span>
				<ChevronDown
					class="size-5 shrink-0 text-ink-secondary transition-transform {open ? '' : '-rotate-90'}"
				/>
			</button>
		</h2>
		<p class="type-label text-ink-secondary">
			<NumText text={subtitle ?? m.insights_section_card_count({ count: cardCount.toString() })} />
		</p>
	</div>
	{#if open}
		<div
			id="insights-group-{sectionId}-content"
			class="grid grid-cols-1 gap-x-14 gap-y-9 lg:grid-cols-2"
		>
			{#if error}
				<div
					class="col-span-full flex flex-wrap items-center justify-between gap-2 rounded-[10px] border-[1.5px] border-destructive px-4 py-3"
				>
					<span class="text-sm text-ink">{m.insights_section_error()}</span>
					{#if onRetry}
						<Button variant="outline" size="sm" onclick={onRetry}>{m.insights_retry()}</Button>
					{/if}
				</div>
			{/if}
			{@render children()}
		</div>
	{/if}
</section>
