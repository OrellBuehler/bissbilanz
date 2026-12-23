<script lang="ts">
	import { page } from '$app/state';
	import Plus from '@lucide/svelte/icons/plus';
	import Search from '@lucide/svelte/icons/search';
	import { getNavGroups, isNavActive } from '$lib/config/navigation';
	import { getUser } from '$lib/stores/auth.svelte';
	import { commandPalette } from '$lib/stores/command-palette.svelte';
	import { useTrainingPreferences } from '$lib/training/access.svelte';
	import { aiTaskService } from '$lib/services/ai-task-service.svelte';
	import { deLocalizeHref } from '$lib/paraglide/runtime';
	import AppMark from '$lib/components/ledger/AppMark.svelte';
	import SignOutAction from './SignOutAction.svelte';
	import { cn } from '$lib/utils';
	import * as m from '$lib/paraglide/messages';

	type Props = { onLogFood: () => void };

	let { onLogFood }: Props = $props();

	const user = $derived(getUser());
	const training = useTrainingPreferences();
	const groups = $derived(
		getNavGroups({ isAdmin: user?.isAdmin === true, training: training.enabled })
	);
	const pathname = $derived(deLocalizeHref(page.url.pathname));

	const isApple =
		typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/.test(navigator.platform ?? '');
</script>

<!--
	Desktop rail: wordmark, the solid ink "Log food" button, text-only
	destinations in the tab typography with a 2px ink bar on the current one,
	and a hairline divider to the content.
-->
<aside
	class="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r border-hairline bg-ground md:flex"
>
	<div class="flex flex-col gap-5 px-6 pt-6 pb-4">
		<a href="/home" class="flex items-center gap-2.5 self-start rounded-md text-ink">
			<AppMark width={26} />
			<span class="text-[1.0625rem] font-semibold tracking-[-0.035em]">{m.app_title()}</span>
		</a>
		<div class="flex flex-col gap-2">
			<button
				type="button"
				class="flex h-11 items-center justify-center gap-2 rounded-[10px] bg-ink text-[0.9375rem] font-semibold text-on-ink transition-colors hover:bg-ink/88"
				onclick={onLogFood}
			>
				<Plus class="size-[18px]" strokeWidth={2.2} />
				{m.ledger_log_food()}
			</button>
			<button
				type="button"
				class="flex h-9 items-center gap-2 rounded-md px-1 text-sm text-ink-secondary transition-colors hover:text-ink"
				onclick={() => (commandPalette.open = true)}
			>
				<Search class="size-4" strokeWidth={2} />
				<span class="flex-1 text-left">{m.ledger_search()}</span>
				<kbd class="num text-xs text-ink-tertiary">{isApple ? '⌘K' : 'Ctrl K'}</kbd>
			</button>
		</div>
	</div>

	<nav aria-label={m.ledger_navigation()} class="min-h-0 flex-1 overflow-y-auto px-6 pb-4">
		{#each groups as group, gi (gi)}
			<div class={cn('flex flex-col', gi > 0 && 'mt-5')}>
				{#if group.label}
					<p class="type-eyebrow pb-1.5 text-ink-tertiary">{group.label()}</p>
				{/if}
				<ul class="flex flex-col">
					{#each group.items as item (item.href)}
						{@const active = isNavActive(item.href, pathname)}
						<li>
							<a
								href={item.href}
								aria-current={active ? 'page' : undefined}
								class={cn(
									'relative -ml-6 flex h-9 items-center gap-2 pl-6 text-sm transition-colors',
									'before:absolute before:top-1.5 before:bottom-1.5 before:left-0 before:w-0.5 before:bg-ink before:opacity-0',
									active
										? 'font-semibold text-ink before:opacity-100'
										: 'font-medium text-ink-secondary hover:text-ink'
								)}
							>
								<span class="truncate">{item.title()}</span>
								{#if item.href === '/ai-tasks' && aiTaskService.unreadCount > 0}
									<span class="num text-xs font-semibold text-ledger-accent">
										<span aria-hidden="true">{aiTaskService.unreadCount}</span>
										<span class="sr-only">{m.ai_tasks_unread()}</span>
									</span>
								{/if}
							</a>
						</li>
					{/each}
				</ul>
			</div>
		{/each}
	</nav>

	{#if user}
		<div class="flex flex-col gap-0.5 border-t border-hairline px-6 pt-3 pb-4">
			<p class="truncate text-sm font-medium text-ink">{user.name || user.email}</p>
			{#if user.name && user.email}
				<p class="type-label truncate text-ink-secondary">{user.email}</p>
			{/if}
			<SignOutAction class="-ml-0.5 self-start" />
		</div>
	{/if}
</aside>
