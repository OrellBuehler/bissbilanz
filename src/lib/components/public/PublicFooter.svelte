<script lang="ts">
	import Wordmark from './Wordmark.svelte';
	import * as m from '$lib/paraglide/messages';

	type Props = {
		/** Links to the donation section on the same page (landing only). */
		donateHref?: string;
	};

	let { donateHref }: Props = $props();

	const year = new Date().getFullYear();
	const linkClass =
		'type-label inline-flex h-9 items-center text-ink-secondary transition-colors hover:text-ink';
</script>

<footer class="border-t border-hairline">
	<div
		class="mx-auto flex max-w-5xl flex-col gap-4 px-6 py-8 sm:flex-row sm:items-center sm:justify-between"
	>
		<Wordmark href="/" />
		<nav aria-label={m.ledger_settings_footer_nav()} class="flex flex-wrap gap-x-5 gap-y-0">
			<a href="/privacy" class={linkClass}>{m.landing_footer_privacy()}</a>
			<a href="/help" class={linkClass}>{m.landing_footer_help()}</a>
			<a href="/support" class={linkClass}>{m.landing_footer_support()}</a>
			{#if donateHref}
				<a href={donateHref} class={linkClass}>{m.landing_footer_donate()}</a>
			{/if}
		</nav>
		<p class="type-label text-ink-secondary">
			© <span class="num">{year}</span>
			{m.app_title()}
		</p>
	</div>
</footer>
