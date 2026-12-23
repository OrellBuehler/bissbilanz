<script lang="ts">
	import { page } from '$app/state';
	import Plus from '@lucide/svelte/icons/plus';
	import { isNavActive, tabBarItems, type TabBarItem } from '$lib/config/navigation';
	import { useTrainingPreferences } from '$lib/training/access.svelte';
	import { getTrainingTab } from '$lib/stores/training-tab.svelte';
	import { deLocalizeHref } from '$lib/paraglide/runtime';
	import { cn } from '$lib/utils';
	import * as m from '$lib/paraglide/messages';

	type Props = {
		onLogFood: () => void;
		onMore: () => void;
		moreOpen?: boolean;
	};

	let { onLogFood, onMore, moreOpen = false }: Props = $props();

	const pathname = $derived(deLocalizeHref(page.url.pathname));
	const training = useTrainingPreferences();
	const items = $derived(tabBarItems(training.enabled ? getTrainingTab() : null));
	const tabs = $derived([...items.leading, ...items.trailing]);
	const activeId = $derived(tabs.find((t) => isNavActive(t.href, pathname))?.id ?? null);
	// "More" holds every other destination, so it is the current item there.
	const moreActive = $derived(moreOpen || activeId === null);

	const itemClass = (active: boolean) =>
		cn(
			'relative flex h-13 min-w-0 items-center justify-center px-1.5 text-[0.8125rem] transition-colors max-[359px]:px-0.5 max-[359px]:text-xs',
			'before:absolute before:inset-x-1 before:top-0 before:h-0.5 before:bg-ink before:opacity-0',
			active ? 'font-semibold text-ink before:opacity-100' : 'font-medium text-ink-secondary'
		);
</script>

{#snippet tab(item: TabBarItem)}
	{@const active = activeId === item.id && !moreOpen}
	<a href={item.href} class={itemClass(active)} aria-current={active ? 'page' : undefined}>
		<span class="truncate">{item.title()}</span>
	</a>
{/snippet}

<!-- Phone tab bar: ground, hairline top border, text-only items, a round ink "+". -->
<nav
	aria-label={m.ledger_navigation()}
	data-tab-bar
	class="fixed inset-x-0 bottom-0 z-40 border-t border-hairline bg-ground pb-[env(safe-area-inset-bottom)] md:hidden [body:has([data-page-action-bar])_&]:hidden"
>
	<!--
		Two halves around the centred "+": items take their text width, so long
		German labels ("Lebensmittel") fit instead of being cut to equal columns.
	-->
	<div class="mx-auto flex h-16 max-w-xl items-center px-3">
		<div class="flex min-w-0 flex-1 items-center justify-around">
			{#each items.leading as item (item.id)}
				{@render tab(item)}
			{/each}
		</div>
		<button
			type="button"
			class="mx-1 flex size-13 shrink-0 items-center justify-center rounded-full bg-ink text-on-ink transition-transform active:scale-95"
			aria-label={m.ledger_log_food()}
			onclick={onLogFood}
		>
			<Plus class="size-[22px]" strokeWidth={2.2} />
		</button>
		<div class="flex min-w-0 flex-1 items-center justify-around">
			{#each items.trailing as item (item.id)}
				{@render tab(item)}
			{/each}
			<button
				type="button"
				class={itemClass(moreActive)}
				aria-haspopup="dialog"
				aria-expanded={moreOpen}
				aria-current={!moreOpen && activeId === null ? 'page' : undefined}
				onclick={onMore}
			>
				<span class="truncate">{m.ledger_more()}</span>
			</button>
		</div>
	</div>
</nav>
