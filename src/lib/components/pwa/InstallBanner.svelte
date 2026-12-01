<script lang="ts">
	import { browser } from '$app/env';
	import StatusStrip from './StatusStrip.svelte';
	import X from '@lucide/svelte/icons/x';
	import Download from '@lucide/svelte/icons/download';
	import Share from '@lucide/svelte/icons/share';
	import * as m from '$lib/paraglide/messages';

	let deferredPrompt: any = $state(null);
	let dismissed = $state(false);
	let isIos = $state(false);
	let isStandalone = $state(false);

	if (browser) {
		dismissed = localStorage.getItem('bissbilanz-install-dismissed') === 'true';
		isIos = /iphone|ipad|ipod/.test(navigator.userAgent.toLowerCase());
		isStandalone =
			('standalone' in navigator && (navigator as any).standalone) ||
			window.matchMedia('(display-mode: standalone)').matches;

		window.addEventListener('beforeinstallprompt', (e: Event) => {
			e.preventDefault();
			deferredPrompt = e;
		});
	}

	const showChromiumBanner = $derived(!!deferredPrompt && !dismissed);
	const showIosBanner = $derived(isIos && !isStandalone && !dismissed);

	function install() {
		deferredPrompt?.prompt();
		deferredPrompt = null;
	}

	function dismiss() {
		dismissed = true;
		localStorage.setItem('bissbilanz-install-dismissed', 'true');
		deferredPrompt = null;
	}
</script>

{#snippet dismissButton()}
	<button
		type="button"
		class="flex size-9 items-center justify-center rounded-md text-ink-secondary transition-colors hover:bg-raised hover:text-ink"
		onclick={dismiss}
		aria-label={m.pwa_install_dismiss()}
		title={m.pwa_install_dismiss()}
	>
		<X class="size-4" />
	</button>
{/snippet}

{#if showChromiumBanner}
	<StatusStrip icon={Download}>
		{m.pwa_install_prompt()}
		{#snippet actions()}
			<button
				type="button"
				onclick={install}
				class="type-label h-9 rounded-md px-2 font-semibold text-ledger-accent transition-colors hover:bg-raised"
			>
				{m.pwa_install()}
			</button>
			{@render dismissButton()}
		{/snippet}
	</StatusStrip>
{:else if showIosBanner}
	<StatusStrip icon={Download}>
		{m.pwa_ios_install_prompt({ shareIcon: '' })}
		<Share class="inline size-4 align-text-bottom" aria-hidden="true" />
		{#snippet actions()}
			{@render dismissButton()}
		{/snippet}
	</StatusStrip>
{/if}
