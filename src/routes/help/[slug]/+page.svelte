<script lang="ts">
	import { getContext } from 'svelte';
	import Seo from '$lib/components/Seo.svelte';
	import ScreenHeader from '$lib/components/ledger/ScreenHeader.svelte';
	import PublicTitle from '$lib/components/public/PublicTitle.svelte';
	import Prose from '$lib/components/public/Prose.svelte';
	import { getLocale } from '$lib/paraglide/runtime';
	import ChevronLeft from '@lucide/svelte/icons/chevron-left';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import { getHelpGuide, helpGuides } from '$lib/help/guides';
	import { helpContent } from '$lib/help/content';
	import * as m from '$lib/paraglide/messages';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const inApp = getContext<(() => boolean) | undefined>('help-in-app') ?? (() => false);

	// The load function only validates & forwards the slug (see +page.ts) — the
	// guide lookup itself happens here, client- and server-side alike.
	const guide = $derived(getHelpGuide(data.slug)!);
	const locale = $derived(getLocale());
	// Content components are imported eagerly (see content/index.ts) rather than
	// lazily per guide/locale — a lazy `import()` resolves as a pending promise
	// during SvelteKit's synchronous SSR render, which would leave the guide
	// body out of the page search engines actually see.
	const Content = $derived(helpContent[guide.slug][locale === 'de' ? 'de' : 'en']);

	const index = $derived(helpGuides.findIndex((g) => g.slug === guide.slug));
	const prevGuide = $derived(index > 0 ? helpGuides[index - 1] : null);
	const nextGuide = $derived(
		index >= 0 && index < helpGuides.length - 1 ? helpGuides[index + 1] : null
	);
</script>

<Seo
	title={`${guide.title()} — Bissbilanz`}
	description={guide.summary()}
	path={`/help/${guide.slug}`}
/>

<article class="flex flex-col gap-8">
	{#if inApp()}
		<ScreenHeader
			title={guide.title()}
			eyebrow={m.help_index_title()}
			backHref="/help"
			backLabel={m.help_back_to_index()}
		>
			<p class="type-body-dense max-w-prose text-ink-secondary">{guide.summary()}</p>
		</ScreenHeader>
	{:else}
		<div class="flex flex-col gap-6">
			<a
				href="/help"
				class="type-label -ml-1 inline-flex items-center gap-1 self-start rounded-md py-1 pr-2 text-ink-secondary transition-colors hover:text-ink"
			>
				<ChevronLeft class="size-4" />
				{m.help_back_to_index()}
			</a>
			<PublicTitle eyebrow={m.help_index_title()} title={guide.title()} lead={guide.summary()} />
		</div>
	{/if}

	<Prose class="[&>:first-child]:mt-0">
		<Content />
	</Prose>

	<div class="flex max-w-[42rem] flex-col gap-6">
		<p class="type-body-dense border-t border-hairline pt-6 text-ink-secondary">
			{m.help_still_need_help()}
			<a
				href="/support"
				class="text-ledger-accent underline decoration-1 underline-offset-[3px] hover:decoration-2"
				>{m.help_contact_support()}</a
			>
		</p>

		{#if prevGuide || nextGuide}
			<nav
				aria-label={m.help_index_title()}
				class="grid grid-cols-2 gap-6 border-t-[1.5px] border-rule pt-4"
			>
				{#if prevGuide}
					<a
						href="/help/{prevGuide.slug}"
						class="type-body-dense -ml-1 inline-flex items-start gap-1 self-start rounded-md py-1 pr-2 text-ink transition-colors hover:text-ink-secondary"
					>
						<ChevronLeft class="mt-0.5 size-4 shrink-0 text-ink-secondary" />
						{prevGuide.title()}
					</a>
				{:else}
					<span></span>
				{/if}
				{#if nextGuide}
					<a
						href="/help/{nextGuide.slug}"
						class="type-body-dense -mr-1 inline-flex items-start justify-end gap-1 self-start justify-self-end rounded-md py-1 pl-2 text-right text-ink transition-colors hover:text-ink-secondary"
					>
						{nextGuide.title()}
						<ChevronRight class="mt-0.5 size-4 shrink-0 text-ink-secondary" />
					</a>
				{/if}
			</nav>
		{/if}
	</div>
</article>
