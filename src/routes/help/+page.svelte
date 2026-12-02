<script lang="ts">
	import { getContext } from 'svelte';
	import Seo from '$lib/components/Seo.svelte';
	import ScreenHeader from '$lib/components/ledger/ScreenHeader.svelte';
	import OutlinedField from '$lib/components/ledger/OutlinedField.svelte';
	import PublicTitle from '$lib/components/public/PublicTitle.svelte';
	import Search from '@lucide/svelte/icons/search';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import { helpGuides, type HelpPlatform } from '$lib/help/guides';
	import * as m from '$lib/paraglide/messages';

	const inApp = getContext<(() => boolean) | undefined>('help-in-app') ?? (() => false);

	let query = $state('');

	const filtered = $derived.by(() => {
		const q = query.trim().toLowerCase();
		if (!q) return helpGuides;
		return helpGuides.filter(
			(guide) =>
				guide.title().toLowerCase().includes(q) || guide.summary().toLowerCase().includes(q)
		);
	});

	const platformLabel = (platform: HelpPlatform) => {
		if (platform === 'ios') return m.help_platform_ios();
		if (platform === 'android') return m.help_platform_android();
		return m.help_platform_web();
	};
</script>

<Seo title={m.seo_help_title()} description={m.seo_help_description()} path="/help" />

<div class="flex flex-col gap-8">
	{#if inApp()}
		<ScreenHeader title={m.help_index_title()}>
			<p class="type-body-dense max-w-prose text-ink-secondary">{m.help_index_subtitle()}</p>
		</ScreenHeader>
	{:else}
		<PublicTitle title={m.help_index_title()} lead={m.help_index_subtitle()} />
	{/if}

	<OutlinedField
		icon={Search}
		class="max-w-md"
		placeholder={m.help_index_search_placeholder()}
		label={m.help_index_search_placeholder()}
		type="search"
		bind:value={query}
	/>

	{#if filtered.length === 0}
		<p class="type-body-dense border-y border-hairline py-6 text-ink-secondary">
			{m.help_index_empty()}
		</p>
	{:else}
		<ul class="grid border-t-[1.5px] border-rule md:grid-cols-2 md:gap-x-14">
			{#each filtered as guide (guide.slug)}
				<li class="border-b border-hairline">
					<a
						href="/help/{guide.slug}"
						class="-mx-2 flex items-start gap-3.5 rounded-md px-2 py-4 transition-colors hover:bg-raised"
					>
						<guide.icon class="mt-0.5 size-5 shrink-0 text-ink-secondary" strokeWidth={1.8} />
						<span class="flex min-w-0 flex-1 flex-col gap-1">
							<span class="type-body font-semibold text-ink">{guide.title()}</span>
							<span class="type-label text-ink-secondary">{guide.summary()}</span>
							{#if guide.platforms.length < 3}
								<span class="type-label pt-0.5 text-ink-secondary">
									{guide.platforms.map(platformLabel).join(' · ')}
								</span>
							{/if}
						</span>
						<ChevronRight class="mt-1 size-4 shrink-0 text-ink-tertiary" />
					</a>
				</li>
			{/each}
		</ul>
	{/if}

	<p class="type-body-dense text-ink-secondary">
		{m.help_still_need_help()}
		<a
			href="/support"
			class="text-ledger-accent underline decoration-1 underline-offset-[3px] hover:decoration-2"
			>{m.help_contact_support()}</a
		>
	</p>
</div>
