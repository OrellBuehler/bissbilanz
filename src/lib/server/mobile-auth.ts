import { eq } from 'drizzle-orm';
import { generateToken, isValidCodeVerifier, verifyPKCE } from './oauth';
import { getDB, oauthClients } from './db';
import { createTtlStore } from './auth-transactions';
import { MOBILE_CLIENT_ID } from './mobile-client';

export { MOBILE_CLIENT_ID };

const STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const CODE_TTL_MS = 60 * 1000; // 1 minute
// Sign-ins that end on our own page (password, passkey, second factor) return to the app
// from a script, which a browser may hold back until the person taps "Open the app". The
// code is bound to the app's PKCE challenge, so it may wait for that tap.
const PAGE_CODE_TTL_MS = 5 * 60 * 1000;

type PendingState = {
	codeVerifier: string;
	nonce: string;
	provider: string;
	/** S256 challenge from the app; absent for builds that predate PKCE. */
	appCodeChallenge?: string;
};

type OneTimeCode = { userId: string; appCodeChallenge?: string };

const pendingStates = createTtlStore<PendingState>(STATE_TTL_MS);
const oneTimeCodes = createTtlStore<OneTimeCode>(CODE_TTL_MS);

export function storePendingState(
	state: string,
	codeVerifier: string,
	nonce: string,
	provider: string,
	appCodeChallenge?: string
) {
	pendingStates.set(state, { codeVerifier, nonce, provider, appCodeChallenge });
}

export function consumePendingState(state: string): PendingState | undefined {
	return pendingStates.consume(state);
}

export function createOneTimeCode(userId: string, appCodeChallenge?: string): string {
	const code = generateToken(32);
	oneTimeCodes.set(code, { userId, appCodeChallenge });
	return code;
}

/** The deep link that hands a finished sign-in back to the app. */
export function appCallbackUrl(state: string, params: { code: string } | { error: string }) {
	const [[key, value]] = Object.entries(params);
	return `bissbilanz://oauth/callback?${key}=${encodeURIComponent(value)}&state=${encodeURIComponent(state)}`;
}

/** As `createOneTimeCode`, for a sign-in that ends on our own page. */
export function createPageOneTimeCode(userId: string, appCodeChallenge?: string): string {
	const code = generateToken(32);
	oneTimeCodes.set(
		code,
		{ userId, appCodeChallenge },
		appCodeChallenge ? PAGE_CODE_TTL_MS : CODE_TTL_MS
	);
	return code;
}

/**
 * Single use. A code issued with a PKCE challenge only redeems with the matching
 * verifier; a code issued without one (older builds) redeems on its own.
 * TODO: drop the no-challenge path once MIN_CLIENT_VERSIONS is past the first PKCE build.
 */
export function consumeOneTimeCode(code: string, codeVerifier?: string): string | undefined {
	const entry = oneTimeCodes.consume(code);
	if (!entry) return undefined;
	if (entry.appCodeChallenge) {
		if (!codeVerifier || !isValidCodeVerifier(codeVerifier)) return undefined;
		if (!verifyPKCE(codeVerifier, entry.appCodeChallenge)) return undefined;
	}
	return entry.userId;
}

export async function ensureMobileClient() {
	const db = getDB();
	const existing = await db.query.oauthClients.findFirst({
		where: eq(oauthClients.clientId, MOBILE_CLIENT_ID)
	});
	if (existing) return;
	await db.insert(oauthClients).values({
		clientId: MOBILE_CLIENT_ID,
		clientName: 'Bissbilanz Mobile',
		tokenEndpointAuthMethod: 'none',
		allowedRedirectUris: []
	});
}
