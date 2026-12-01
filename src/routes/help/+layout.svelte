<script lang="ts">
	import { setContext } from 'svelte';
	import { afterNavigate } from '$app/navigation';
	import AppShell from '$lib/components/navigation/AppShell.svelte';
	import CommandPalette from '$lib/components/command/CommandPalette.svelte';
	import PublicShell from '$lib/components/public/PublicShell.svelte';
	import type { Snippet } from 'svelte';

	let { children }: { children: Snippet } = $props();

	// Opened from inside the app (sidebar, settings, a page's help link): keep the
	// app chrome. A direct visit or the mobile apps' web view loads the page fresh
	// and gets the standalone help center.
	let inApp = $state(false);
	afterNavigate(({ from }) => {
		const fromRoute = from?.route.id ?? '';
		if (fromRoute.startsWith('/(app)')) inApp = true;
		else if (!fromRoute.startsWith('/help')) inApp = false;
	});

	// The pages pick their header from this: the app's screen header or a public title.
	setContext('help-in-app', () => inApp);
</script>

{#if inApp}
	<AppShell>
		{@render children()}
	</AppShell>
	<CommandPalette />
{:else}
	<PublicShell>
		<div class="mx-auto max-w-5xl px-6 pt-12 pb-16 md:pt-16">
			{@render children()}
		</div>
	</PublicShell>
{/if}
