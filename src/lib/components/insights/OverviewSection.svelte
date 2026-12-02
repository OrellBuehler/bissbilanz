<script lang="ts">
	import * as Sentry from '@sentry/sveltekit';
	import { onMount, type Snippet } from 'svelte';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import { STATUS_TEXT } from './ledger-insights';
	import type { SectionStatusTone } from '$lib/components/ledger/SectionHeader.svelte';
	import { cn } from '$lib/utils';

	type Props = {
		title: string;
		/** Remembers the open state per device under `insights.<id>.collapsed`. */
		sectionId: string;
		/** A short status or count on the right of the header ("31 days", "On track"). */
		status?: string | null;
		statusTone?: SectionStatusTone;
		/** Extra header content before the chevron (a "+" action ...). */
		trailing?: Snippet;
		children: Snippet;
		class?: string;
	};

	let {
		title,
		sectionId,
		status = null,
		statusTone = 'secondary',
		trailing,
		children,
		class: className
	}: Props = $props();

	// Same remembered state as the previous collapsible cards (insights.<id>.collapsed).
	let open = $state(true);
	const storageKey = $derived(`insights.${sectionId}.collapsed`);
	const contentId = $derived(`overview-${sectionId}-content`);

	onMount(() => {
		try {
			const stored = localStorage.getItem(storageKey);
			if (stored === 'true' || stored === 'false') open = stored === 'false';
		} catch (err) {
			Sentry.captureException(err, { level: 'warning', extra: { storageKey } });
		}
	});

	function toggle() {
		open = !open;
		try {
			localStorage.setItem(storageKey, String(!open));
		} catch (err) {
			Sentry.captureException(err, { level: 'warning', extra: { storageKey } });
		}
	}
</script>

<!-- An overview section: eyebrow and status on an ink rule (tap to collapse), then its content. -->
<section class={cn('flex min-w-0 flex-col gap-2.5', className)} aria-labelledby="{contentId}-title">
	<div
		data-section-header
		class="flex min-h-9 items-end justify-between gap-3 border-b-[1.5px] border-rule pb-2"
	>
		<h2 id="{contentId}-title" class="type-eyebrow min-w-0 text-ink">
			<button
				type="button"
				class="type-eyebrow -my-2 py-2 text-left text-ink"
				aria-expanded={open}
				aria-controls={contentId}
				onclick={toggle}>{title}</button
			>
		</h2>
		<div class="-my-2 flex shrink-0 items-center gap-1">
			{#if status}
				<span
					class={cn(
						'text-xs',
						STATUS_TEXT[statusTone],
						statusTone === 'secondary' ? 'font-normal' : 'font-semibold'
					)}>{status}</span
				>
			{/if}
			{@render trailing?.()}
			<button
				type="button"
				class="-mr-2 flex size-9 items-center justify-center rounded-lg text-ink-secondary transition-colors hover:bg-raised hover:text-ink"
				tabindex={-1}
				aria-hidden="true"
				onclick={toggle}
			>
				<ChevronDown class={cn('size-4 transition-transform', !open && '-rotate-90')} />
			</button>
		</div>
	</div>
	{#if open}
		<div id={contentId} class="flex min-w-0 flex-col gap-2.5">
			{@render children()}
		</div>
	{/if}
</section>
