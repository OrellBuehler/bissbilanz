<script lang="ts">
	import type { Snippet } from 'svelte';
	import { helpShot, marker } from '$lib/help/shots';
	import * as m from '$lib/paraglide/messages';
	import { getLocale } from '$lib/paraglide/runtime';

	type Props = {
		/** A picture of `static/help/`, without language and ending. */
		name: string;
		alt: string;
		/** The spots to number, in the order of the list. */
		marks: string[];
		/** One `<li>` per mark, in the same order. */
		children: Snippet;
	};

	let { name, alt, marks, children }: Props = $props();

	const locale = getLocale();
	const shot = $derived(helpShot(name, locale));
	const markers = $derived(
		marks.map((mark) => {
			const box = shot.spots[mark];
			if (!box) throw new Error(`The help screenshot ${name} has no spot ${mark}`);
			return marker(box);
		})
	);
</script>

<figure class="my-8 grid gap-x-10 gap-y-6 sm:grid-cols-[17rem_minmax(0,1fr)]">
	<div class="relative w-[17rem] max-w-[calc(100%-1.5rem)] self-start max-sm:mx-auto">
		<img
			src="/help/{name}-{locale}.png"
			{alt}
			width={shot.width}
			height={shot.height}
			loading="lazy"
			decoding="async"
			class="block h-auto w-full rounded-xl border border-hairline"
		/>
		{#each markers as { ring, chip }, i (i)}
			<span
				aria-hidden="true"
				class="absolute rounded-lg ring-2 ring-ledger-accent"
				style:left="calc({ring.x}% - 2px)"
				style:top="calc({ring.y}% - 2px)"
				style:width="calc({ring.w}% + 4px)"
				style:height="calc({ring.h}% + 4px)"
			></span>
			<span
				aria-hidden="true"
				class="num absolute flex size-[22px] -translate-x-1/2 items-center justify-center rounded-full bg-ledger-accent text-xs font-semibold text-ground ring-2 ring-ground {chip.above
					? '-translate-y-[85%]'
					: '-translate-y-1/2'}"
				style:left="{chip.x}%"
				style:top="{chip.y}%">{i + 1}</span
			>
		{/each}
	</div>
	<figcaption class="min-w-0">
		<ol class="help-legend">
			{@render children()}
		</ol>
		<div class="note type-label mt-4 text-ink-secondary">{m.help_shot_note()}</div>
	</figcaption>
</figure>

<style>
	figure:not(:first-of-type) .note {
		display: none;
	}

	.help-legend {
		counter-reset: mark;
		list-style: none;
		margin: 0;
		padding: 0;
	}

	.help-legend :global(> li) {
		counter-increment: mark;
		position: relative;
		margin: 0;
		padding: 0.625rem 0 0.625rem 2.25rem;
		border-bottom: 1px solid var(--hairline);
		font-size: 0.9375rem;
		line-height: 1.5;
	}

	.help-legend :global(> li::before) {
		content: counter(mark);
		position: absolute;
		left: 0;
		top: 0.625rem;
		display: flex;
		align-items: center;
		justify-content: center;
		width: 1.375rem;
		height: 1.375rem;
		border-radius: 9999px;
		background: var(--ledger-accent);
		color: var(--ground);
		font-family: var(--font-mono);
		font-size: 0.75rem;
		font-weight: 600;
	}
</style>
