import { json } from '@sveltejs/kit';
import { enabledProviderIds } from '$lib/server/auth-providers';
import { config } from '$lib/server/env';
import { passkeysAvailable } from '$lib/server/local-auth/passkeys';
import { isAppSignInOpen, pendingSecondFactor } from '$lib/server/local-auth/sign-in';
import type { RequestHandler } from './$types';

/**
 * What the sign-in pages show in this browser. `app` is the id in the address when one of
 * the apps opened the page; it shows the providers itself.
 */
export const GET: RequestHandler = ({ url, cookies }) => {
	const app = url.searchParams.get('app');
	return json({
		appExpired: app !== null && !isAppSignInOpen(app),
		providers: app === null ? enabledProviderIds() : [],
		localAccounts: config.localAccounts,
		passkeys: passkeysAvailable(),
		secondFactor: pendingSecondFactor(cookies) !== undefined
	});
};
