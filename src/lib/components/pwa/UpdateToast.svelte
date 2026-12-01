<script lang="ts">
	import * as m from '$lib/paraglide/messages';
	import { browser, dev } from '$app/env';
	import { registerServiceWorker } from '$lib/pwa/register';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';
	import X from '@lucide/svelte/icons/x';

	let updated = $state(false);

	if (browser) {
		if (!dev) registerServiceWorker();

		$effect(() => {
			let currentController = navigator.serviceWorker?.controller;
			const handler = () => {
				if (currentController) updated = true;
				currentController = navigator.serviceWorker.controller;
			};
			navigator.serviceWorker?.addEventListener('controllerchange', handler);
			return () => navigator.serviceWorker?.removeEventListener('controllerchange', handler);
		});
	}

	function reload() {
		window.location.reload();
	}
</script>

{#if updated}
	<!-- An ink chip like the app's toasts, above the phone tab bar. -->
	<div
		role="status"
		class="fixed inset-x-0 bottom-[calc(5.25rem+env(safe-area-inset-bottom))] z-50 mx-auto flex w-[calc(100%-3rem)] max-w-sm items-center gap-3 rounded-[10px] bg-ink py-2 pr-1.5 pl-4 text-on-ink md:bottom-6"
	>
		<RefreshCw class="size-4 shrink-0" strokeWidth={2} />
		<p class="min-w-0 flex-1 text-sm font-medium">{m.pwa_update_available()}</p>
		<div class="flex shrink-0 items-center">
			<button
				type="button"
				class="h-9 rounded-md px-2 text-sm font-semibold underline underline-offset-[3px] transition-colors hover:bg-on-ink/10"
				onclick={reload}
			>
				{m.pwa_update_refresh()}
			</button>
			<button
				type="button"
				class="flex size-9 items-center justify-center rounded-md opacity-75 transition hover:bg-on-ink/10 hover:opacity-100"
				onclick={() => (updated = false)}
				aria-label={m.pwa_update_dismiss()}
				title={m.pwa_update_dismiss()}
			>
				<X class="size-4" />
			</button>
		</div>
	</div>
{/if}
