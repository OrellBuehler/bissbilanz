<script lang="ts">
	import { page } from '$app/state';
	import { Button } from '$lib/components/ui/button/index.js';
	import AppMark from '$lib/components/ledger/AppMark.svelte';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import { reportErrorPageShown } from '$lib/utils/server-failure';
	import * as m from '$lib/paraglide/messages';

	const unreachable = $derived([502, 503, 504].includes(page.status));

	$effect(() => {
		reportErrorPageShown(page.status, page.url.pathname);
	});
</script>

<svelte:head>
	<meta name="robots" content="noindex" />
</svelte:head>

<!-- Like the apps' update-required screen: the mark, a large calm title, one line, the way on. -->
<main
	class="flex min-h-dvh w-full items-center justify-center bg-ground px-6 pt-[max(3rem,env(safe-area-inset-top))] pb-[max(3rem,env(safe-area-inset-bottom))]"
>
	<div class="flex w-full max-w-md flex-col gap-8">
		<a href="/" class="self-start rounded-md text-ink" aria-label={m.app_title()}>
			<AppMark width={44} />
		</a>
		<div class="flex flex-col gap-3">
			<p class="type-eyebrow text-ink-secondary">
				<span class="num">{page.status}</span>
			</p>
			<h1
				class="text-[2rem] leading-[1.1] font-semibold tracking-[-0.035em] text-balance text-ink sm:text-[2.5rem]"
			>
				{#if page.status === 404}
					{m.error_page_not_found()}
				{:else if unreachable}
					{m.error_page_unreachable_title()}
				{:else}
					{m.error_page_title()}
				{/if}
			</h1>
			<p class="text-[1.0625rem] leading-relaxed text-ink-secondary">
				{#if page.status === 404}
					{m.error_page_not_found_message()}
				{:else if unreachable}
					{m.error_page_unreachable_message()}
				{:else}
					{m.error_page_message()}
				{/if}
			</p>
			{#if page.status !== 404 && page.error?.message}
				<p class="type-meta break-words text-ink-secondary">{page.error.message}</p>
			{/if}
		</div>
		<div class="flex flex-col gap-2.5 sm:flex-row">
			{#if unreachable}
				<Button size="lg" onclick={() => location.reload()}>
					<RefreshCw />
					{m.error_page_retry()}
				</Button>
			{/if}
			<Button href="/home" size="lg" variant={unreachable ? 'outline' : 'default'}>
				{m.error_page_home()}
			</Button>
		</div>
	</div>
</main>
