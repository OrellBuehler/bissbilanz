import { error, redirect, type Cookies } from '@sveltejs/kit';
import * as Sentry from '@sentry/sveltekit';
import { JOSEError } from 'jose/errors';
import { getProvider, type ProviderConfig, type ProviderProfile } from './auth-providers';
import { exchangeCodeForTokens, fetchUserInfo, type TokenResponse } from './oidc';
import { verifyIdToken } from './oidc-jwt';
import {
	findOrCreateUserByIdentity,
	linkIdentity,
	IdentityConflictError,
	SignupClosedError
} from './auth-account';
import { startMerge } from './local-auth/pending-merge';
import { completeSignIn, pathFor } from './local-auth/sign-in';
import { assertState } from './oidc-validate';
import { rateLimit } from './rate-limit';
import { noteRateLimited } from './errors';
import { appCallbackUrl, consumePendingState } from './mobile-auth';
import { consumeWebTransaction, type WebAuthTransaction } from './auth-transactions';
import {
	baseLocale,
	extractLocaleFromHeader,
	isLocale,
	localizeHref
} from '$lib/paraglide/runtime';

export function requireProvider(providerId: string): ProviderConfig {
	const provider = getProvider(providerId);
	if (!provider) throw error(404, 'Unknown or disabled sign-in provider');
	return provider;
}

/** Exchanges the code, verifies the ID token and resolves the provider profile. */
export async function resolveProviderProfile(input: {
	provider: ProviderConfig;
	code: string;
	redirectUri: string;
	codeVerifier?: string;
	expectedNonce: string;
}): Promise<{ profile: ProviderProfile; tokens: TokenResponse }> {
	const { provider } = input;

	let tokens: TokenResponse;
	try {
		tokens = await exchangeCodeForTokens({
			provider,
			code: input.code,
			redirectUri: input.redirectUri,
			codeVerifier: input.codeVerifier
		});
	} catch (err) {
		Sentry.captureException(err, { extra: { providerId: provider.id } });
		throw error(500, 'Failed to exchange authorization code');
	}

	let claims;
	try {
		claims = await verifyIdToken(tokens.id_token, {
			issuer: provider.issuer,
			audience: provider.clientId,
			nonce: input.expectedNonce
		});
	} catch (e) {
		if (e instanceof JOSEError) throw error(401, 'ID token verification failed');
		Sentry.captureException(e, { extra: { providerId: provider.id } });
		throw error(500, 'Failed to verify ID token');
	}

	let userInfo;
	try {
		userInfo = await fetchUserInfo(provider, tokens.access_token);
	} catch (err) {
		Sentry.captureException(err, { extra: { providerId: provider.id } });
		throw error(500, 'Failed to fetch user info');
	}

	const profile = provider.mapClaims(claims, userInfo);
	if (!profile.sub) {
		Sentry.captureMessage('Provider did not return a subject identifier', {
			extra: { providerId: provider.id }
		});
		throw error(500, 'Provider did not return a subject identifier');
	}

	return { profile, tokens };
}

export function detectLocale(request: Request): string {
	const browserLocale = extractLocaleFromHeader(request);
	return isLocale(browserLocale) ? browserLocale : 'en';
}

const SIGNUP_CLOSED = 'signup_closed';

/** A sign-in that would create an account SIGNUP_ALLOWED_EMAILS does not allow. */
async function webSignIn(
	providerId: ProviderConfig['id'],
	profile: ProviderProfile,
	locale: string
): Promise<Awaited<ReturnType<typeof findOrCreateUserByIdentity>>> {
	try {
		return await findOrCreateUserByIdentity(providerId, profile, locale);
	} catch (e) {
		if (e instanceof SignupClosedError) {
			throw redirect(
				303,
				localizeHref(`/login?error=${SIGNUP_CLOSED}`, {
					locale: isLocale(locale) ? locale : baseLocale
				})
			);
		}
		throw e;
	}
}

/**
 * Completes a link flow: attaches the identity to the signed-in user and returns
 * to settings with the outcome, rather than touching the session at all. An identity
 * that already has an account of its own opens the question whether to merge the two.
 */
async function completeLink(
	transaction: WebAuthTransaction,
	provider: ProviderConfig,
	profile: ProviderProfile,
	cookies: Cookies
): Promise<never> {
	if (transaction.provider !== provider.id || !transaction.userId) {
		throw error(400, 'Invalid or expired state');
	}

	const settings = (outcome: string) =>
		redirect(303, pathFor(`/settings/security?${outcome}`, transaction.locale));

	let outcome;
	try {
		outcome = await linkIdentity(transaction.userId, provider.id, profile);
	} catch (e) {
		if (e instanceof IdentityConflictError) {
			await startMerge(cookies, {
				userId: transaction.userId,
				other: e.owner,
				provider: provider.id
			});
			throw settings('merge=1');
		}
		throw e;
	}

	throw settings(
		outcome === 'already_linked' ? 'link_error=already_linked' : `linked=${provider.id}`
	);
}

export function clearOidcCookies(cookies: Cookies) {
	cookies.delete('oidc_state', { path: '/' });
	cookies.delete('oidc_nonce', { path: '/' });
	cookies.delete('oidc_verifier', { path: '/' });
}

/**
 * Cookie-backed browser callback shared by every provider that redirects back
 * with a GET (all but Apple, whose form_post arrives without SameSite cookies).
 */
export async function handleWebCallback(input: {
	providerId: string;
	code: string | null;
	state: string | null;
	cookies: Cookies;
	request: Request;
	clientAddress: string;
}): Promise<never> {
	const provider = requireProvider(input.providerId);
	if (!input.code) throw error(400, 'Missing authorization code');

	try {
		rateLimit(`auth:callback:${input.clientAddress}`, 5, 60_000);
	} catch (err) {
		noteRateLimited(err);
		throw error(429, 'Too many requests');
	}

	assertState(input.cookies.get('oidc_state'), input.state);

	const { profile, tokens } = await resolveProviderProfile({
		provider,
		code: input.code,
		redirectUri: provider.redirectUri,
		codeVerifier: input.cookies.get('oidc_verifier'),
		expectedNonce: input.cookies.get('oidc_nonce') ?? ''
	});

	clearOidcCookies(input.cookies);

	// Only link flows leave a transaction behind; a plain sign-in has none.
	const transaction = input.state ? consumeWebTransaction(input.state) : undefined;
	if (transaction?.flow === 'link') {
		return completeLink(transaction, provider, profile, input.cookies);
	}

	const user = await webSignIn(provider.id, profile, detectLocale(input.request));

	const { location } = await completeSignIn({
		user,
		method: 'provider',
		destination: { kind: 'web' },
		refreshToken: tokens.refresh_token,
		cookies: input.cookies
	});

	throw redirect(302, location);
}

/**
 * Apple sends the chosen display name exactly once, in the callback form body
 * rather than in any token, so it has to be picked up here or it is lost forever.
 */
export function parseAppleUserField(raw: string | null): string | undefined {
	if (!raw) return undefined;
	try {
		const parsed = JSON.parse(raw) as { name?: { firstName?: string; lastName?: string } };
		const name = [parsed.name?.firstName, parsed.name?.lastName].filter(Boolean).join(' ').trim();
		return name.length > 0 ? name : undefined;
	} catch (err) {
		Sentry.captureException(err, { level: 'warning' });
		return undefined;
	}
}

/**
 * Callback for providers that answer with a cross-site form POST. The single-use
 * state, validated against the server-side transaction, stands in for both the
 * CSRF cookie and the nonce cookie that such a request cannot carry.
 */
export async function handleFormPostCallback(input: {
	providerId: string;
	code: string | null;
	state: string | null;
	appleUserField: string | null;
	cookies: Cookies;
	request: Request;
	clientAddress: string;
}): Promise<never> {
	const provider = requireProvider(input.providerId);
	if (provider.responseMode !== 'form_post') throw error(405, 'Method not allowed');
	if (!input.code || !input.state) throw error(400, 'Missing code or state parameter');

	try {
		rateLimit(`auth:callback:${input.clientAddress}`, 5, 60_000);
	} catch (err) {
		noteRateLimited(err);
		throw error(429, 'Too many requests');
	}

	const transaction = consumeWebTransaction(input.state);
	if (!transaction || transaction.provider !== provider.id) {
		throw error(400, 'Invalid or expired state');
	}

	const { profile: rawProfile, tokens } = await resolveProviderProfile({
		provider,
		code: input.code,
		redirectUri: provider.redirectUri,
		expectedNonce: transaction.nonce
	});

	const profile = {
		...rawProfile,
		name: rawProfile.name ?? parseAppleUserField(input.appleUserField)
	};

	if (transaction.flow === 'link') {
		return completeLink(transaction, provider, profile, input.cookies);
	}

	const user = await webSignIn(provider.id, profile, detectLocale(input.request));

	const { location } = await completeSignIn({
		user,
		method: 'provider',
		destination: { kind: 'web' },
		refreshToken: tokens.refresh_token,
		cookies: input.cookies
	});

	// 303 so the browser follows up with a GET, which carries the fresh session cookie.
	throw redirect(303, location);
}

/**
 * Mobile callback. State lives server-side (the app never holds our cookies), and
 * the app collects a one-time code from the deep link to trade for its own tokens.
 */
export async function handleMobileCallback(input: {
	code: string | null;
	state: string | null;
	cookies: Cookies;
	clientAddress: string;
}): Promise<never> {
	if (!input.code || !input.state) {
		throw error(400, 'Missing code or state parameter');
	}

	try {
		rateLimit(`auth:mobile:callback:${input.clientAddress}`, 5, 60_000);
	} catch (err) {
		noteRateLimited(err);
		throw error(429, 'Too many requests');
	}

	const pending = consumePendingState(input.state);
	if (!pending) {
		throw error(400, 'Invalid or expired state');
	}

	const provider = requireProvider(pending.provider);

	const { profile } = await resolveProviderProfile({
		provider,
		code: input.code,
		redirectUri: provider.mobileRedirectUri,
		codeVerifier: pending.codeVerifier,
		expectedNonce: pending.nonce
	});

	let user;
	try {
		user = await findOrCreateUserByIdentity(provider.id, profile, 'en');
	} catch (e) {
		if (e instanceof SignupClosedError) {
			throw redirect(302, appCallbackUrl(input.state, { error: SIGNUP_CLOSED }), {
				external: true
			});
		}
		throw e;
	}
	const { location, external } = await completeSignIn({
		user,
		method: 'provider',
		destination: { kind: 'app', state: input.state, codeChallenge: pending.appCodeChallenge },
		cookies: input.cookies
	});

	throw redirect(302, location, { external });
}
