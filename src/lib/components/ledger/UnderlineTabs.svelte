<script lang="ts" module>
	export type UnderlineTab = {
		id: string;
		label: string;
		/** With hrefs the tabs are navigation links (aria-current), not a tablist. */
		href?: string;
		/** Optional mono count after the label. */
		count?: number;
	};
</script>

<script lang="ts">
	import { cn } from '$lib/utils';

	type Props = {
		tabs: UnderlineTab[];
		value: string;
		onChange?: (id: string) => void;
		/** Accessible name of the tab list / navigation. */
		label: string;
		/** id prefix; panels can use `${idPrefix}-panel-${id}` with aria-labelledby `${idPrefix}-tab-${id}`. */
		idPrefix?: string;
		class?: string;
	};

	let { tabs, value, onChange, label, idPrefix = 'tabs', class: className }: Props = $props();

	const isLinks = $derived(tabs.every((t) => !!t.href));
	let buttons: HTMLButtonElement[] = $state([]);

	const onKeydown = (event: KeyboardEvent, index: number) => {
		let next = -1;
		if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
		else if (event.key === 'ArrowLeft') next = (index - 1 + tabs.length) % tabs.length;
		else if (event.key === 'Home') next = 0;
		else if (event.key === 'End') next = tabs.length - 1;
		if (next < 0) return;
		event.preventDefault();
		buttons[next]?.focus();
		onChange?.(tabs[next].id);
	};

	const itemClass = (selected: boolean) =>
		cn(
			'type-tab relative inline-flex h-10 shrink-0 items-center whitespace-nowrap transition-colors',
			'after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:bg-ink after:opacity-0',
			selected ? 'font-semibold text-ink after:opacity-100' : 'text-ink-secondary hover:text-ink'
		);
</script>

{#snippet itemLabel(tab: UnderlineTab)}
	{tab.label}{#if tab.count !== undefined}<span class="num ml-1.5 text-xs text-ink-secondary"
			>{tab.count}</span
		>{/if}
{/snippet}

<div class={cn('-mx-6 overflow-x-auto px-6 [scrollbar-width:none] md:mx-0 md:px-0', className)}>
	{#if isLinks}
		<nav aria-label={label} class="flex w-max min-w-full gap-[22px] border-b border-hairline">
			{#each tabs as tab (tab.id)}
				<a
					href={tab.href}
					class={itemClass(tab.id === value)}
					aria-current={tab.id === value ? 'page' : undefined}
					data-sveltekit-reset="false"
					data-sveltekit-replacestate
				>
					{@render itemLabel(tab)}
				</a>
			{/each}
		</nav>
	{:else}
		<div
			role="tablist"
			aria-label={label}
			class="flex w-max min-w-full gap-[22px] border-b border-hairline"
		>
			{#each tabs as tab, i (tab.id)}
				<button
					bind:this={buttons[i]}
					type="button"
					role="tab"
					id="{idPrefix}-tab-{tab.id}"
					aria-selected={tab.id === value}
					aria-controls="{idPrefix}-panel-{tab.id}"
					tabindex={tab.id === value ? 0 : -1}
					class={itemClass(tab.id === value)}
					onclick={() => onChange?.(tab.id)}
					onkeydown={(e) => onKeydown(e, i)}
				>
					{@render itemLabel(tab)}
				</button>
			{/each}
		</div>
	{/if}
</div>
