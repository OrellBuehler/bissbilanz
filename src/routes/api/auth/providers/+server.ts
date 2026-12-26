import { json } from '@sveltejs/kit';
import { enabledProviderIds, nativeProviderIds } from '$lib/server/auth-providers';
import { config } from '$lib/server/env';
import { passkeysAvailable } from '$lib/server/local-auth/passkeys';
import type { RequestHandler } from './$types';

// Deliberately public (no auth check): the mobile login screens call this
// before any session exists to decide which provider buttons to show.
export const GET: RequestHandler = () => {
	return json({
		providers: enabledProviderIds(),
		nativeProviders: nativeProviderIds(),
		localAccounts: config.localAccounts.enabled,
		passkeys: passkeysAvailable()
	});
};
