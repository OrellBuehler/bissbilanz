import { enabledProviderIds } from '$lib/server/auth-providers';
import { config } from '$lib/server/env';
import { passkeysAvailable } from '$lib/server/local-auth/passkeys';
import { isAppSignInOpen } from '$lib/server/local-auth/sign-in';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url, request }) => {
	// Opened by one of the apps, which show the providers themselves.
	const app = url.searchParams.get('app');
	// Behind the Go server the open sign-ins live there.
	const isOpen =
		process.env.PAGES_ONLY === 'true'
			? () => request.headers.get('x-bissbilanz-app-sign-in') === 'true'
			: isAppSignInOpen;
	return {
		app,
		appExpired: app !== null && !isOpen(app),
		providers: app === null ? enabledProviderIds() : [],
		localAccounts: config.localAccounts,
		passkeys: passkeysAvailable(),
		signupClosed: url.searchParams.get('error') === 'signup_closed'
	};
};
