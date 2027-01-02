import {
	startAuthentication,
	startRegistration,
	type PublicKeyCredentialCreationOptionsJSON,
	type PublicKeyCredentialRequestOptionsJSON
} from '@simplewebauthn/browser';
import * as Sentry from '@sentry/sveltekit';
import type { AuthErrorCode } from '$lib/auth-rules';

/** `cancelled` is the person's own doing (they closed a dialog), so it has no message. */
export type AuthFailure = AuthErrorCode | 'offline' | 'failed' | 'cancelled';
export type AuthResult<T> = { ok: true; data: T } | { ok: false; failure: AuthFailure };

export type SignInResult = { location: string; external: boolean };

/** What the sign-in pages may offer (`GET /api/auth/sign-in`). */
export type SignInOptions = {
	/** The app that opened the page waited too long. */
	appExpired: boolean;
	providers: string[];
	localAccounts: { enabled: boolean; signup: boolean };
	passkeys: boolean;
	/** A sign-in in this browser still owes its second factor. */
	secondFactor: boolean;
};

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

const refused = (failure: AuthFailure): { ok: false; failure: AuthFailure } => ({
	ok: false,
	failure
});

/** Calls a route of `/api/auth`; its refusals come back as codes, never as exceptions. */
export async function authRequest<T>(
	method: Method,
	path: string,
	body?: unknown
): Promise<AuthResult<T>> {
	try {
		const response = await fetch(`/api/auth/${path}`, {
			method,
			headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
			body: body === undefined ? undefined : JSON.stringify(body)
		});
		// A proxy in front of a stopped server answers with a page of its own.
		const isJson = response.headers.get('content-type')?.includes('json');
		const data = isJson ? await response.json() : null;
		if (response.ok) return { ok: true, data: data as T };
		return refused(data?.code ?? (response.status === 429 ? 'rate_limited' : 'failed'));
	} catch (err) {
		if (!navigator.onLine) return refused('offline');
		Sentry.captureException(err, { level: 'warning', extra: { context: `auth.${path}` } });
		return refused('failed');
	}
}

/** Runs a passkey dialog of the browser. */
async function passkeyDialog<T>(open: () => Promise<T>): Promise<AuthResult<T>> {
	try {
		return { ok: true, data: await open() };
	} catch (err) {
		const name = err instanceof Error ? err.name : '';
		// Browsers don't tell a closed dialog from a timeout or a missing passkey.
		if (name === 'NotAllowedError' || name === 'AbortError') return refused('cancelled');
		if (name === 'InvalidStateError') return refused('passkey_exists');
		Sentry.captureException(err, { level: 'warning', extra: { context: 'auth.passkey' } });
		return refused('passkey_failed');
	}
}

const usePasskey = async (optionsPath: string) => {
	const options = await authRequest<PublicKeyCredentialRequestOptionsJSON>('POST', optionsPath);
	if (!options.ok) return options;
	return passkeyDialog(() => startAuthentication({ optionsJSON: options.data }));
};

/** Where the sign-in page was opened from, as its address says. */
export type SignInOrigin = { app?: string; redirect?: string };

export async function signInWithPasskey(
	origin: SignInOrigin = {}
): Promise<AuthResult<SignInResult>> {
	const passkey = await usePasskey('passkey/options');
	if (!passkey.ok) return passkey;
	return authRequest('POST', 'passkey/login', { passkey: passkey.data, ...origin });
}

export async function confirmWithPasskey(): Promise<AuthResult<unknown>> {
	const passkey = await usePasskey('security/confirm/options');
	if (!passkey.ok) return passkey;
	return authRequest('POST', 'security/confirm', { passkey: passkey.data });
}

/** Makes a passkey on this device from the options the server gave. */
export async function createPasskey<T>(
	options: PublicKeyCredentialCreationOptionsJSON
): Promise<AuthResult<T>> {
	const passkey = await passkeyDialog(() => startRegistration({ optionsJSON: options }));
	if (!passkey.ok) return passkey;
	return authRequest('POST', 'security/passkeys', { passkey: passkey.data });
}
