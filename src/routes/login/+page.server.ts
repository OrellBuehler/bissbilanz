import { enabledProviderIds } from '$lib/server/auth-providers';
import { config } from '$lib/server/env';
import { passkeysAvailable } from '$lib/server/local-auth/passkeys';
import { isAppSignInOpen } from '$lib/server/local-auth/sign-in';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	// Opened by one of the apps, which show the providers themselves.
	const app = url.searchParams.get('app');
	return {
		app,
		appExpired: app !== null && !isAppSignInOpen(app),
		providers: app === null ? enabledProviderIds() : [],
		localAccounts: config.localAccounts,
		passkeys: passkeysAvailable(),
		signupClosed: url.searchParams.get('error') === 'signup_closed'
	};
};
