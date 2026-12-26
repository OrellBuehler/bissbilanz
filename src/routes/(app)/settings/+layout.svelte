<script lang="ts">
	import { page } from '$app/state';
	import ScreenHeader from '$lib/components/ledger/ScreenHeader.svelte';
	import UnderlineTabs from '$lib/components/ledger/UnderlineTabs.svelte';
	import { deLocalizeHref } from '$lib/paraglide/runtime';
	import * as m from '$lib/paraglide/messages';
	import type { Snippet } from 'svelte';
	import type { LayoutData } from './$types';

	let { children, data }: { children: Snippet; data: LayoutData } = $props();

	const tabs = $derived(
		[
			{ id: 'general', label: m.settings_tab_general(), href: '/settings' },
			{ id: 'security', label: m.signin_security_tab(), href: '/settings/security' },
			{ id: 'reminders', label: m.settings_tab_reminders(), href: '/settings/reminders' },
			{ id: 'mcp', label: m.settings_tab_mcp(), href: '/settings/mcp' }
		].filter((tab) => tab.id !== 'mcp' || data.mcpEnabled)
	);

	const pathname = $derived(deLocalizeHref(page.url.pathname));
	const active = $derived(
		['security', 'reminders', 'mcp'].find((id) => pathname.startsWith(`/settings/${id}`)) ??
			'general'
	);
</script>

<div class="flex flex-col gap-[22px]">
	<ScreenHeader title={m.settings_title()}>
		<UnderlineTabs {tabs} value={active} label={m.ledger_settings_sections()} />
	</ScreenHeader>
	{@render children()}
</div>
