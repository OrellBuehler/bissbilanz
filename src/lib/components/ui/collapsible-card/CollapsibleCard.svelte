<script lang="ts">
	import * as Collapsible from '$lib/components/ui/collapsible/index.js';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import { onMount, type Snippet } from 'svelte';
	import * as Sentry from '@sentry/sveltekit';
	import { cn } from '$lib/utils.js';

	let {
		title,
		sectionId,
		subtitle = null,
		defaultOpen = true,
		contentClass,
		children
	}: {
		title: string;
		sectionId: string;
		subtitle?: string | null;
		defaultOpen?: boolean;
		contentClass?: string;
		children: Snippet;
	} = $props();
	let userChoice = $state<boolean | null>(null);
	const open = $derived(userChoice ?? defaultOpen);
	const storageKey = `insights.${sectionId}.collapsed`;
	onMount(() => {
		try {
			const stored = localStorage.getItem(storageKey);
			if (stored === 'true' || stored === 'false') userChoice = stored === 'false';
			else {
				const legacyKey = `insights.section.${sectionId}.open`;
				const legacy = localStorage.getItem(legacyKey);
				if (legacy === 'true' || legacy === 'false') {
					userChoice = legacy === 'true';
					localStorage.setItem(storageKey, String(!userChoice));
					localStorage.removeItem(legacyKey);
				}
			}
		} catch (err) {
			Sentry.captureException(err, { level: 'warning', extra: { storageKey } });
		}
	});
	function changeOpen(value: boolean) {
		userChoice = value;
		try {
			localStorage.setItem(storageKey, String(!value));
		} catch (err) {
			Sentry.captureException(err, { level: 'warning', extra: { storageKey } });
		}
	}
</script>

<Collapsible.Root {open} onOpenChange={changeOpen} class="flex flex-col">
	<Collapsible.Trigger
		data-section-header
		class="type-eyebrow flex min-h-9 w-full items-end justify-between gap-3 border-b-[1.5px] border-rule pb-2 text-left text-ink"
	>
		<span class="min-w-0"
			><span class="block">{title}</span>
			{#if subtitle}<span
					class="mt-0.5 block text-xs font-normal tracking-normal text-ink-secondary normal-case"
					>{subtitle}</span
				>{/if}
		</span>
		<ChevronDown
			class="size-4 shrink-0 text-ink-secondary transition-transform duration-200 {open
				? ''
				: '-rotate-90'}"
		/>
	</Collapsible.Trigger>
	<Collapsible.Content
		><div class={cn('pt-4', contentClass)}>{@render children()}</div></Collapsible.Content
	>
</Collapsible.Root>
