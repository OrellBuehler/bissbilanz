<script lang="ts">
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import { cn } from '$lib/utils';
	import * as m from '$lib/paraglide/messages';
	import type { Snippet } from 'svelte';

	type Props = {
		/** Screen title (22/600), or an entity name with `size="large"` (30/600). */
		title?: string;
		/** The line above the title: a date, a range or context such as "Log to". */
		eyebrow?: string;
		/**
		 * `title`: eyebrow + title on the left, actions on the right (root screens).
		 * `large`: a row of actions first, then eyebrow + a 30/600 entity name below
		 * it (detail screens such as Food detail).
		 */
		size?: 'title' | 'large';
		/**
		 * `page` marks the screen's own header: it renders an h1 and tells the shell
		 * to drop its fallback top bar. `sheet` is for headers inside dialogs/sheets.
		 */
		level?: 'page' | 'sheet';
		/** Shows a back chevron that links here. */
		backHref?: string;
		backLabel?: string;
		/** Replaces the title text, e.g. a meal picker button. */
		titleContent?: Snippet;
		/** Leading content of the top row, e.g. a "Close" HeaderTextAction. */
		leading?: Snippet;
		/** Trailing 44x44 icon buttons (HeaderAction) or text buttons (HeaderTextAction). */
		actions?: Snippet;
		/** Content under the titles that belongs to the header, e.g. a toolbar. */
		children?: Snippet;
		class?: string;
		titleId?: string;
	};

	let {
		title,
		eyebrow,
		size = 'title',
		level = 'page',
		backHref,
		backLabel,
		titleContent,
		leading,
		actions,
		children,
		class: className,
		titleId
	}: Props = $props();
</script>

{#snippet back()}
	{#if backHref}
		<a
			href={backHref}
			class="-ml-3 flex size-11 shrink-0 items-center justify-center rounded-lg text-ink hover:bg-raised"
			aria-label={backLabel ?? m.common_back()}
		>
			<ChevronLeft class="size-[22px]" strokeWidth={2} />
		</a>
	{/if}
{/snippet}

{#snippet titles()}
	<div class={cn('flex min-w-0 flex-col', size === 'large' ? 'gap-1' : 'gap-0.5')}>
		{#if eyebrow}
			<p class="type-eyebrow truncate text-ink-secondary">{eyebrow}</p>
		{/if}
		{#if titleContent}
			{@render titleContent()}
		{:else if title}
			<svelte:element
				this={level === 'page' ? 'h1' : 'h2'}
				id={titleId}
				class={cn(
					'min-w-0 text-ink',
					size === 'large' ? 'type-title-large break-words' : 'type-title truncate'
				)}
			>
				{title}
			</svelte:element>
		{/if}
	</div>
{/snippet}

<header
	class={cn('flex flex-col', size === 'large' ? 'gap-5' : 'gap-3', className)}
	data-page-header={level === 'page' ? '' : undefined}
>
	{#if size === 'large'}
		<div class="flex min-h-11 items-center justify-between gap-2">
			<div class="flex min-w-0 items-center gap-1">
				{@render back()}
				{@render leading?.()}
			</div>
			{#if actions}
				<div class="-mr-3 flex shrink-0 items-center gap-1">{@render actions()}</div>
			{/if}
		</div>
		{@render titles()}
	{:else}
		<div class="flex min-h-11 items-center justify-between gap-2">
			<div class="flex min-w-0 items-center gap-1">
				{@render back()}
				{@render leading?.()}
				{@render titles()}
			</div>
			{#if actions}
				<div class="-mr-3 flex shrink-0 items-center gap-1">{@render actions()}</div>
			{/if}
		</div>
	{/if}
	{@render children?.()}
</header>
