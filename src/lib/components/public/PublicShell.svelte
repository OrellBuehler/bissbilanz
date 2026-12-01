<script lang="ts">
	import Wordmark from './Wordmark.svelte';
	import PublicFooter from './PublicFooter.svelte';
	import type { Snippet } from 'svelte';

	type Props = {
		/** Trailing header content (links, "Sign in"). */
		nav?: Snippet;
		/** Pins the header to the top while scrolling (landing). */
		sticky?: boolean;
		donateHref?: string;
		children: Snippet;
	};

	let { nav, sticky = false, donateHref, children }: Props = $props();
</script>

<!-- The frame of the public pages: mark and name on a hairline, content, footer. -->
<div class="flex min-h-dvh flex-col bg-ground text-ink">
	<header
		class="z-40 border-b border-hairline bg-ground {sticky
			? 'sticky top-0 pt-[env(safe-area-inset-top)]'
			: ''}"
	>
		<div class="mx-auto flex h-16 max-w-5xl items-center justify-between gap-4 px-6">
			<Wordmark href="/" />
			{#if nav}
				<div class="flex items-center gap-1 sm:gap-2">{@render nav()}</div>
			{/if}
		</div>
	</header>
	<main id="main" class="flex-1">
		{@render children()}
	</main>
	<PublicFooter {donateHref} />
</div>
