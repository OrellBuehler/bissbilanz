import type { Cookies } from '@sveltejs/kit';
import { randomBytes } from 'node:crypto';
import { baseLocale, isLocale, localizeHref } from '$lib/paraglide/runtime';
import { returnAddress } from '$lib/auth-rules';
import { createTtlStore } from '../auth-transactions';
import type { User } from '../db';
import { config } from '../env';
import { appCallbackUrl, createOneTimeCode, createPageOneTimeCode } from '../mobile-auth';
import { rateLimit } from '../rate-limit';
import { createSession } from '../session';
import { AuthError } from './errors';
import { isSecondFactorEnabled, verifySecondFactor } from './second-factor';

const SIGN_IN_TTL_MS = 10 * 60 * 1000;
const MAX_CODE_ATTEMPTS = 5;
const SECOND_FACTOR_COOKIE = 'signin_2fa';

/**
 * Where a sign-in ends: a cookie in this browser, which then goes to `returnTo` or Today, or
 * a one-time code for the app.
 */
export type SignInDestination =
	{ kind: 'web'; returnTo?: string } | { kind: 'app'; state: string; codeChallenge?: string };

type AppSignIn = { state: string; codeChallenge: string };

type PendingSignIn = {
	userId: string;
	locale: string | null;
	refreshToken?: string;
	destination: SignInDestination;
	attempts: number;
};

/** `external` marks the app's deep link, which SvelteKit must not treat as a path. */
export type SignInResult = { location: string; external: boolean };

const appSignIns = createTtlStore<AppSignIn>(SIGN_IN_TTL_MS);
const pendingSignIns = createTtlStore<PendingSignIn>(SIGN_IN_TTL_MS);

const newId = () => randomBytes(32).toString('base64url');

const pathFor = (path: string, locale: string | null | undefined) =>
	localizeHref(path, { locale: isLocale(locale) ? locale : baseLocale });

/** Starts a sign-in the app opened on our own page; the id travels in that page's URL. */
export function startAppSignIn(input: AppSignIn): string {
	const id = newId();
	appSignIns.set(id, input);
	return id;
}

export const isAppSignInOpen = (id: string): boolean => appSignIns.peek(id) !== undefined;

/**
 * The destination a request from the sign-in page names, `app` being the id above and
 * `redirect` the one in the page's address.
 */
export function destinationFor({
	app,
	redirect
}: {
	app?: string;
	redirect?: string;
}): SignInDestination {
	if (app === undefined) return { kind: 'web', returnTo: returnAddress(redirect) };
	const signIn = appSignIns.peek(app);
	if (!signIn) throw new AuthError('expired');
	return { kind: 'app', ...signIn };
}

export async function startSession(input: {
	userId: string;
	locale: string | null;
	refreshToken?: string;
	cookies: Cookies;
}) {
	const session = await createSession(input.userId, input.refreshToken);

	input.cookies.set('session', session.token, {
		path: '/',
		httpOnly: true,
		secure: config.app.secureCookies,
		sameSite: 'lax',
		maxAge: 60 * 60 * 24 * 7 // 7 days
	});

	// Restore language preference via Paraglide locale cookie
	input.cookies.set('PARAGLIDE_LOCALE', input.locale || 'en', {
		path: '/',
		maxAge: 34560000, // ~400 days, matches Paraglide's cookieMaxAge
		httpOnly: false, // Paraglide reads this client-side
		secure: config.app.secureCookies,
		sameSite: 'lax'
	});
}

async function finish(input: {
	userId: string;
	locale: string | null;
	refreshToken?: string;
	destination: SignInDestination;
	/** Whether the browser is on our own page now, not in a provider's redirect. */
	onPage: boolean;
	cookies: Cookies;
}): Promise<SignInResult> {
	const { destination } = input;
	if (destination.kind === 'app') {
		const createCode = input.onPage ? createPageOneTimeCode : createOneTimeCode;
		const code = createCode(input.userId, destination.codeChallenge);
		return { location: appCallbackUrl(destination.state, { code }), external: true };
	}
	await startSession(input);
	return { location: destination.returnTo ?? pathFor('/home', input.locale), external: false };
}

/** Remembers a sign-in that still owes its second factor and returns its ticket. */
export function holdForSecondFactor(input: Omit<PendingSignIn, 'attempts'>): string {
	const ticket = newId();
	pendingSignIns.set(ticket, { ...input, attempts: 0 });
	return ticket;
}

export function setSecondFactorCookie(cookies: Cookies, ticket: string) {
	cookies.set(SECOND_FACTOR_COOKIE, ticket, {
		path: '/',
		httpOnly: true,
		secure: config.app.secureCookies,
		sameSite: 'lax',
		maxAge: SIGN_IN_TTL_MS / 1000
	});
}

/** The sign-in waiting for its code in this browser, if there is one. */
export function pendingSecondFactor(cookies: Cookies): PendingSignIn | undefined {
	const ticket = cookies.get(SECOND_FACTOR_COOKIE);
	return ticket ? pendingSignIns.peek(ticket) : undefined;
}

/**
 * Every sign-in ends here once the first factor is right. Accounts with two-factor
 * sign-in get the page that asks for the code, however they came (provider included),
 * unless they used a passkey, which already is two factors.
 */
export async function completeSignIn(input: {
	user: Pick<User, 'id' | 'locale'>;
	method: 'provider' | 'password' | 'passkey';
	destination: SignInDestination;
	refreshToken?: string;
	cookies: Cookies;
}): Promise<SignInResult> {
	const { user, destination, refreshToken, cookies } = input;
	const signIn = { userId: user.id, locale: user.locale, refreshToken, destination };
	if (input.method !== 'passkey' && (await isSecondFactorEnabled(user.id))) {
		setSecondFactorCookie(cookies, holdForSecondFactor(signIn));
		return { location: pathFor('/login/verify', user.locale), external: false };
	}
	return finish({ ...signIn, onPage: input.method !== 'provider', cookies });
}

export async function completeSecondFactor(cookies: Cookies, code: string): Promise<SignInResult> {
	const ticket = cookies.get(SECOND_FACTOR_COOKIE);
	const pending = ticket ? pendingSignIns.peek(ticket) : undefined;
	if (!ticket || !pending) throw new AuthError('expired');
	pending.attempts += 1;
	if (pending.attempts > MAX_CODE_ATTEMPTS) throw new AuthError('expired');
	// Someone who has the password could start over again and again.
	rateLimit(`auth:2fa:user:${pending.userId}`, 15, 60 * 60_000);
	if (!(await verifySecondFactor(pending.userId, code))) {
		if (pending.attempts < MAX_CODE_ATTEMPTS) throw new AuthError('invalid_code');
		pendingSignIns.consume(ticket);
		cookies.delete(SECOND_FACTOR_COOKIE, { path: '/' });
		throw new AuthError('expired');
	}
	// Two requests with two valid codes: only the first gets the session.
	if (!pendingSignIns.consume(ticket)) throw new AuthError('expired');
	cookies.delete(SECOND_FACTOR_COOKIE, { path: '/' });
	return finish({ ...pending, onPage: true, cookies });
}
