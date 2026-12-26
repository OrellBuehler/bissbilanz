<script lang="ts">
	import { page } from '$app/state';
	import { afterNavigate } from '$app/navigation';
	import { ResponsiveModal } from '$lib/components/ui/responsive-modal/index.js';
	import LedgerSection from '$lib/components/ledger/LedgerSection.svelte';
	import LedgerRow from '$lib/components/ledger/LedgerRow.svelte';
	import SignOutAction from './SignOutAction.svelte';
	import { getNavGroups, isNavActive, TAB_BAR_LEADING } from '$lib/config/navigation';
	import { getUser } from '$lib/stores/auth.svelte';
	import { useTrainingPreferences } from '$lib/training/access.svelte';
	import { aiTaskService } from '$lib/services/ai-task-service.svelte';
	import { deLocalizeHref } from '$lib/paraglide/runtime';
	import * as m from '$lib/paraglide/messages';

	type Props = { open: boolean };

	let { open = $bindable(false) }: Props = $props();

	const user = $derived(getUser());
	const training = useTrainingPreferences();
	const pathname = $derived(deLocalizeHref(page.url.pathname));
	// Today already has its tab; everything else is listed here, in the same
	// groups as the desktop rail.
	const groups = $derived(
		getNavGroups({ isAdmin: user?.isAdmin === true, training: training.enabled })
			.map((group, i) => ({
				title: group.label?.() ?? (i === 0 ? m.ledger_group_diary() : m.ledger_group_app()),
				items: group.items.filter((item) => item.href !== TAB_BAR_LEADING[0].href)
			}))
			.filter((group) => group.items.length > 0)
	);

	afterNavigate(() => {
		open = false;
	});
</script>

<ResponsiveModal bind:open title={m.ledger_more_title()} width="narrow">
	<div class="flex flex-col gap-6">
		{#each groups as group (group.title)}
			<LedgerSection title={group.title}>
				{#each group.items as item (item.href)}
					{@const active = isNavActive(item.href, pathname)}
					<LedgerRow
						label={item.title()}
						href={item.href}
						labelSize="body"
						density="default"
						class="min-h-12"
						strong={active}
						ariaCurrent={active ? 'page' : undefined}
						value={item.href === '/ai-tasks' && aiTaskService.unreadCount > 0
							? String(aiTaskService.unreadCount)
							: undefined}
						valueTone="accent"
						chevron
					/>
				{/each}
			</LedgerSection>
		{/each}
		{#if user}
			<LedgerSection title={m.ledger_account()}>
				<div class="flex flex-col gap-0.5 py-3">
					<p class="truncate text-base text-ink">{user.name || user.email}</p>
					{#if user.name && user.email}
						<p class="type-label truncate text-ink-secondary">{user.email}</p>
					{/if}
					<SignOutAction class="-ml-0.5 h-11 self-start text-[0.9375rem] text-destructive" />
				</div>
			</LedgerSection>
		{/if}
	</div>
</ResponsiveModal>
