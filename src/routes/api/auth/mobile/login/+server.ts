import { error, redirect } from '@sveltejs/kit';
import { defaultProviderId, getProvider } from '$lib/server/auth-providers';
import {
	generateCodeVerifier,
	createCodeChallenge,
	generateNonce,
	buildAuthorizeUrl
} from '$lib/server/oidc';
import { isValidCodeChallengeS256 } from '$lib/server/oauth';
import { storePendingState } from '$lib/server/mobile-auth';
import { rateLimit } from '$lib/server/rate-limit';
import { noteRateLimited } from '$lib/server/errors';
import { config } from '$lib/server/env';
import { LOCAL_PROVIDER } from '$lib/server/local-auth/accounts';
import { passkeysAvailable } from '$lib/server/local-auth/passkeys';
import { startAppSignIn } from '$lib/server/local-auth/sign-in';
import { baseLocale, extractLocaleFromHeader, localizeHref } from '$lib/paraglide/runtime';
import type { RequestHandler } from './$types';
import { getRequestIp } from '$lib/server/client-ip';

export const GET: RequestHandler = async (event) => {
	const { url } = event;
	const state = url.searchParams.get('state');
	if (!state || state.length > 128) {
		throw error(400, 'Missing or invalid state parameter');
	}

	const appCodeChallenge = url.searchParams.get('code_challenge') ?? undefined;
	if (appCodeChallenge !== undefined) {
		const method = url.searchParams.get('code_challenge_method') ?? 'S256';
		if (method !== 'S256' || !isValidCodeChallengeS256(appCodeChallenge)) {
			throw error(400, 'Invalid code_challenge');
		}
	}

	const providerId = url.searchParams.get('provider') ?? defaultProviderId();
	// Username and password or a passkey: the app opens our own sign-in page.
	const onOwnPage =
		providerId === LOCAL_PROVIDER && (config.localAccounts.enabled || passkeysAvailable());
	if (onOwnPage && !appCodeChallenge) throw error(400, 'Missing code_challenge');

	const provider = getProvider(providerId);
	if (!provider && !onOwnPage) throw error(404, 'Unknown or disabled sign-in provider');

	try {
		rateLimit(`auth:mobile:${getRequestIp(event)}`, 10, 60_000);
	} catch (err) {
		noteRateLimited(err);
		throw error(429, 'Too many requests');
	}

	if (!provider) {
		const app = startAppSignIn({ state, codeChallenge: appCodeChallenge! });
		const locale = extractLocaleFromHeader(event.request);
		throw redirect(302, localizeHref(`/login?app=${app}`, { locale: locale ?? baseLocale }));
	}

	const codeVerifier = generateCodeVerifier();
	const codeChallenge = await createCodeChallenge(codeVerifier);
	const nonce = generateNonce();

	storePendingState(state, codeVerifier, nonce, provider.id, appCodeChallenge);

	const authorizeUrl = buildAuthorizeUrl({
		provider,
		redirectUri: provider.mobileRedirectUri,
		state,
		nonce,
		codeChallenge
	});

	throw redirect(302, authorizeUrl, { external: true });
};
