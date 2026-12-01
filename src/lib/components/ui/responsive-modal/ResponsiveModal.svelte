<script lang="ts">
	import { MediaQuery } from 'svelte/reactivity';
	import * as Dialog from '$lib/components/ui/dialog/index.js';
	import * as Drawer from '$lib/components/ui/drawer/index.js';
	import { cn } from '$lib/utils';
	import * as m from '$lib/paraglide/messages';
	import { type Snippet } from 'svelte';

	type Props = {
		open: boolean;
		title: string;
		description?: string;
		/** Ledger eyebrow above the title ("Log to", a date ...). */
		eyebrow?: string;
		openFull?: boolean;
		/** Desktop dialog width: narrow 480, default 640, wide 896. */
		width?: 'narrow' | 'default' | 'wide';
		/** Replaces the whole header (title, eyebrow, Close). */
		header?: Snippet;
		/** Extra header actions, placed before "Close". */
		actions?: Snippet;
		/** Pinned under the scrolling body: a BottomActionBar's content (stepper + primary). */
		footer?: Snippet;
		/** Hide the "Close" text button (the sheet still closes on Escape / outside tap). */
		hideClose?: boolean;
		onAnimationEnd?: (open: boolean) => void;
		children: Snippet;
	};

	let {
		open = $bindable(false),
		title,
		description,
		eyebrow,
		openFull = false,
		width = 'default',
		header,
		actions,
		footer,
		hideClose = false,
		onAnimationEnd,
		children
	}: Props = $props();

	const isDesktop = new MediaQuery('(min-width: 768px)');

	// Fires once the close animation is over, however the modal was closed
	// (Close, Escape, outside tap or the caller setting `open` to false).
	let wasOpen = $state(false);
	$effect(() => {
		if (wasOpen && !open) {
			setTimeout(() => onAnimationEnd?.(false), isDesktop.current ? 160 : 500);
		}
		wasOpen = open;
	});

	const widthClass = $derived(
		{ narrow: 'sm:max-w-[30rem]', default: 'sm:max-w-[40rem]', wide: 'sm:max-w-4xl' }[width]
	);
</script>

{#snippet ledgerHeader(
	Title: typeof Dialog.Title | typeof Drawer.Title,
	Description: typeof Dialog.Description | typeof Drawer.Description
)}
	{#if header}
		<Title class="sr-only">{title}</Title>
		<div class="shrink-0 px-6 pt-5 pb-3">{@render header()}</div>
	{:else}
		<div class="flex shrink-0 items-start justify-between gap-2 px-6 pt-5 pb-3">
			<div class="flex min-w-0 flex-col gap-0.5 pt-1.5">
				{#if eyebrow}
					<p class="type-eyebrow truncate text-ink-secondary">{eyebrow}</p>
				{/if}
				<Title class="type-title min-w-0 text-left text-ink">{title}</Title>
				{#if description}
					<Description class="type-label text-left text-ink-secondary">{description}</Description>
				{/if}
			</div>
			<div class="-mr-3 flex shrink-0 items-center gap-1">
				{@render actions?.()}
				{#if !hideClose}
					<button
						type="button"
						class="type-action inline-flex h-11 items-center rounded-lg px-3 text-ink-secondary transition-colors hover:bg-raised hover:text-ink"
						onclick={() => (open = false)}
					>
						{m.ledger_close()}
					</button>
				{/if}
			</div>
		</div>
	{/if}
{/snippet}

{#snippet ledgerFooter()}
	{#if footer}
		<div
			class="flex shrink-0 items-center gap-2.5 border-t border-hairline bg-ground px-6 pt-3.5 pb-[calc(14px+env(safe-area-inset-bottom))] md:pb-5"
		>
			{@render footer()}
		</div>
	{/if}
{/snippet}

{#if isDesktop.current}
	<Dialog.Root bind:open>
		<Dialog.Content
			showCloseButton={false}
			class={cn('flex max-h-[85dvh] flex-col gap-0 overflow-hidden p-0', widthClass)}
		>
			{@render ledgerHeader(Dialog.Title, Dialog.Description)}
			<div class="min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto px-6 pt-1 pb-6">
				{@render children()}
			</div>
			{@render ledgerFooter()}
		</Dialog.Content>
	</Dialog.Root>
{:else if openFull}
	<Drawer.Root bind:open repositionInputs={false}>
		<Drawer.Content
			data-responsive-modal-openfull
			class="mt-0! data-[vaul-drawer-direction=bottom]:h-[var(--visual-vh,100dvh)] data-[vaul-drawer-direction=bottom]:max-h-[var(--visual-vh,100dvh)] data-[vaul-drawer-direction=bottom]:rounded-none data-[vaul-drawer-direction=bottom]:pt-[env(safe-area-inset-top)]"
		>
			{@render ledgerHeader(Drawer.Title, Drawer.Description)}
			<div
				class={cn(
					'min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto px-6 pt-1',
					footer ? 'pb-6' : 'pb-[calc(1.5rem+env(safe-area-inset-bottom))]'
				)}
			>
				{@render children()}
			</div>
			{@render ledgerFooter()}
		</Drawer.Content>
	</Drawer.Root>
{:else}
	<!-- A phone sheet as tall as its content (up to just below the status bar):
	     the body scrolls and the footer bar stays pinned and visible. -->
	<Drawer.Root bind:open>
		<Drawer.Content
			class="data-[vaul-drawer-direction=bottom]:max-h-[calc(100dvh-env(safe-area-inset-top)-2.5rem)]"
		>
			{@render ledgerHeader(Drawer.Title, Drawer.Description)}
			<div
				class={cn(
					'min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-6 pt-1',
					footer ? 'pb-6' : 'pb-[calc(1.5rem+env(safe-area-inset-bottom))]'
				)}
			>
				{@render children()}
			</div>
			{@render ledgerFooter()}
		</Drawer.Content>
	</Drawer.Root>
{/if}
