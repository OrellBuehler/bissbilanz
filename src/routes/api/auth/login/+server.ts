import { error, redirect } from '@sveltejs/kit';
import { config } from '$lib/server/env';
import { defaultProviderId, getProvider } from '$lib/server/auth-providers';
import {
	buildAuthorizeUrl,
	createCodeChallenge,
	generateCodeVerifier,
	generateNonce,
	generateState
} from '$lib/server/oidc';
import { oidcCookieOptions } from '$lib/server/oidc-cookies';
import { storeWebTransaction } from '$lib/server/auth-transactions';
import { rateLimit } from '$lib/server/rate-limit';
import { noteRateLimited } from '$lib/server/errors';
import { AuthError } from '$lib/server/local-auth/errors';
import { requireConfirmation } from '$lib/server/local-auth/confirmation';
import { returnAddress } from '$lib/auth-rules';
import { localizeHref } from '$lib/paraglide/runtime';
import type { RequestHandler } from './$types';
import { getRequestIp } from '$lib/server/client-ip';

export const GET: RequestHandler = async (event) => {
	const { cookies, url, locals } = event;
	const provider = getProvider(url.searchParams.get('provider') ?? defaultProviderId());
	if (!provider) throw error(404, 'Unknown or disabled sign-in provider');

	// Linking connects another provider to the signed-in account rather than
	// creating a second one, so it only makes sense while signed in.
	const isLink = url.searchParams.get('link') === '1';
	if (isLink) {
		if (!locals.user || !locals.session) {
			throw error(401, 'Sign in before connecting another account');
		}
		try {
			await requireConfirmation(locals.session);
		} catch (err) {
			if (err instanceof AuthError) {
				throw redirect(303, localizeHref(`/settings/security?link_error=${err.code}`));
			}
			throw err;
		}
	}

	try {
		rateLimit(`auth:login:${getRequestIp(event)}`, 5, 60_000);
	} catch (err) {
		noteRateLimited(err);
		throw error(429, 'Too many requests');
	}

	const state = generateState();
	const nonce = generateNonce();
	const verifier = generateCodeVerifier();
	const challenge = await createCodeChallenge(verifier);
	const secure = config.app.secureCookies;

	const returnTo = isLink ? undefined : returnAddress(url.searchParams.get('redirect'));

	if (isLink || returnTo || provider.responseMode === 'form_post') {
		// A form_post provider replies with a cross-site POST, which carries no
		// SameSite=Lax cookies, so its flow state has to live on the server. Link
		// flows and the way back to an assistant use the same store, so they survive
		// either callback shape.
		storeWebTransaction(state, {
			nonce,
			provider: provider.id,
			flow: isLink ? 'link' : 'login',
			userId: isLink ? locals.user!.id : undefined,
			returnTo
		});
	}

	if (provider.responseMode !== 'form_post') {
		cookies.set('oidc_state', state, oidcCookieOptions(secure));
		cookies.set('oidc_nonce', nonce, oidcCookieOptions(secure));
		cookies.set('oidc_verifier', verifier, oidcCookieOptions(secure));
	}

	const authUrl = buildAuthorizeUrl({
		provider,
		redirectUri: provider.redirectUri,
		state,
		nonce,
		codeChallenge: challenge
	});

	throw redirect(302, authUrl, { external: true });
};
