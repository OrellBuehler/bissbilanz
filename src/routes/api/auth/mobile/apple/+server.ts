import { json, error } from '@sveltejs/kit';
import * as Sentry from '@sentry/sveltekit';
import { createHash } from 'node:crypto';
import { JOSEError } from 'jose/errors';
import { config } from '$lib/server/env';
import { providerDefs } from '$lib/server/auth-providers';
import { verifyIdToken } from '$lib/server/oidc-jwt';
import { findOrCreateUserByIdentity, SignupClosedError } from '$lib/server/auth-account';
import { MOBILE_CLIENT_ID } from '$lib/server/mobile-auth';
import { createAccessToken, ACCESS_TOKEN_LIFETIME_MS, FIRST_PARTY_SCOPES } from '$lib/server/oauth';
import { rateLimit } from '$lib/server/rate-limit';
import { rateLimitedResponse } from '$lib/server/errors';
import type { RequestHandler } from './$types';
import { getRequestIp } from '$lib/server/client-ip';
import { appleSignInRequestSchema } from '$lib/server/validation/auth';
import { boundAppleNonce, isOwnOrigin } from '$lib/server/apple-nonce';
import { isSecondFactorEnabled } from '$lib/server/local-auth/second-factor';
import { holdForSecondFactor } from '$lib/server/local-auth/sign-in';

const EXPIRES_IN_SECONDS = ACCESS_TOKEN_LIFETIME_MS / 1000;

/**
 * Native Sign in with Apple on iOS. The device completes the flow itself and hands
 * over the identity token, so there is no code to exchange — only a token to verify.
 * Its audience is the app's bundle id rather than the web Services ID. Verifying it
 * needs Apple's public keys and the bundle id only, so APPLE_BUNDLE_ID alone enables
 * this route, without the web flow's Services ID and signing key.
 *
 * Every server accepts that same audience, so the app binds the token to the server it
 * signs in at (`server_origin`, see `boundAppleNonce`). The official server's sign-in
 * sends none: its tokens only ever go to the official server.
 */
export const POST: RequestHandler = async (event) => {
	const { request } = event;
	if (!config.apple.bundleId?.trim()) {
		throw error(404, 'Sign in with Apple is not configured');
	}

	try {
		rateLimit(`auth:mobile:apple:${getRequestIp(event)}`, 10, 60_000);
	} catch (err) {
		return rateLimitedResponse(err, { message: 'Too many requests' });
	}

	let rawBody: unknown;
	try {
		rawBody = await request.json();
	} catch (err) {
		Sentry.captureException(err, { level: 'warning' });
		throw error(400, 'Invalid JSON body');
	}

	const parsed = appleSignInRequestSchema.safeParse(rawBody);
	if (!parsed.success) {
		throw error(400, 'identity_token and nonce are required');
	}
	const body = parsed.data;

	if (body.server_origin !== undefined && !isOwnOrigin(body.server_origin, config.app.url)) {
		throw error(401, 'This sign-in was made for another server address');
	}

	// The app hands Apple the SHA-256 of the raw nonce, and that hash is what Apple
	// signs into the token's nonce claim — so hash the raw value before comparing.
	const expectedNonce =
		body.server_origin === undefined
			? createHash('sha256').update(body.nonce).digest('hex')
			: boundAppleNonce(body.nonce, body.server_origin);

	let claims;
	try {
		claims = await verifyIdToken(body.identity_token, {
			issuer: providerDefs.apple.issuer,
			audience: config.apple.bundleId,
			nonce: expectedNonce
		});
	} catch (e) {
		if (e instanceof JOSEError) throw error(401, 'Identity token verification failed');
		Sentry.captureException(e);
		throw error(500, 'Failed to verify identity token');
	}

	const profile = providerDefs.apple.mapClaims(claims);
	if (!profile.sub) {
		Sentry.captureMessage('Provider did not return a subject identifier', {
			extra: { providerId: 'apple' }
		});
		throw error(500, 'Provider did not return a subject identifier');
	}

	// Apple only discloses the name on the very first authorization.
	let user;
	try {
		user = await findOrCreateUserByIdentity(
			'apple',
			{ ...profile, name: profile.name ?? body.name },
			'en'
		);
	} catch (e) {
		if (e instanceof SignupClosedError) {
			return json({ error: e.message, code: 'signup_closed' }, { status: 403 });
		}
		throw e;
	}

	if (await isSecondFactorEnabled(user.id)) {
		const onward =
			body.state && body.code_challenge
				? holdForSecondFactor({
						userId: user.id,
						locale: user.locale,
						destination: { kind: 'app', state: body.state, codeChallenge: body.code_challenge }
					})
				: undefined;
		return json(
			{
				error: 'This account asks for a second factor',
				code: 'two_factor_required',
				...(onward ? { continue_path: `/login/verify?ticket=${onward}` } : {})
			},
			{ status: 409 }
		);
	}

	const { accessToken, refreshToken } = await createAccessToken(
		user.id,
		MOBILE_CLIENT_ID,
		undefined,
		{ scopes: FIRST_PARTY_SCOPES }
	);

	return json({
		access_token: accessToken,
		refresh_token: refreshToken,
		token_type: 'Bearer',
		expires_in: EXPIRES_IN_SECONDS
	});
};
