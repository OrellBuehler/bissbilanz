import { isOutage } from '$lib/outbox/outbox.svelte';
import { settingsPage } from '$lib/pwa/page-data';

export const load = () =>
	settingsPage.load().catch((cause: unknown) => {
		if (isOutage(cause)) return { mcpEnabled: true };
		throw cause;
	});
