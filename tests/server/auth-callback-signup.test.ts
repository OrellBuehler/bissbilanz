import { beforeEach, describe, expect, test, vi } from 'vitest';

vi.mock('@sentry/sveltekit', () => ({ captureException: vi.fn(), captureMessage: vi.fn() }));
vi.mock('$lib/server/env', () => ({ config: {} }));
vi.mock('$lib/server/rate-limit', () => ({ rateLimit: vi.fn() }));
vi.mock('$lib/server/errors', () => ({ noteRateLimited: vi.fn() }));
vi.mock('$lib/server/oidc-validate', () => ({ assertState: vi.fn() }));
vi.mock('$lib/server/session', () => ({ createSession: vi.fn() }));
vi.mock('$lib/server/oidc', () => ({
	exchangeCodeForTokens: vi.fn(async () => ({ id_token: 'id', access_token: 'at' })),
	fetchUserInfo: vi.fn(async () => ({}))
}));
vi.mock('$lib/server/oidc-jwt', () => ({ verifyIdToken: vi.fn(async () => ({ sub: 's' })) }));

const provider = vi.hoisted(() => ({
	id: 'google',
	issuer: 'https://issuer',
	clientId: 'client',
	redirectUri: 'https://app/api/auth/callback/google',
	mobileRedirectUri: 'https://app/api/auth/mobile/callback/google',
	responseMode: 'form_post',
	mapClaims: () => ({ sub: 'sub-1', email: 'new@example.com', emailVerified: true })
}));
vi.mock('$lib/server/auth-providers', () => ({ getProvider: () => provider }));

const findOrCreateUserByIdentity = vi.hoisted(() => vi.fn());
vi.mock('$lib/server/auth-account', () => {
	class SignupClosedError extends Error {}
	class IdentityConflictError extends Error {}
	return {
		findOrCreateUserByIdentity,
		linkIdentity: vi.fn(),
		SignupClosedError,
		IdentityConflictError
	};
});
vi.mock('$lib/server/local-auth/sign-in', () => ({ completeSignIn: vi.fn() }));
vi.mock('$lib/server/mobile-auth', async (importOriginal) => ({
	appCallbackUrl: (await importOriginal<typeof import('$lib/server/mobile-auth')>()).appCallbackUrl,
	consumePendingState: () => ({
		provider: 'google',
		codeVerifier: 'v',
		nonce: 'n',
		appCodeChallenge: 'c'
	})
}));
vi.mock('$lib/server/db', () => ({}));
vi.mock('$lib/server/auth-transactions', async (importOriginal) => ({
	...(await importOriginal<typeof import('$lib/server/auth-transactions')>()),
	consumeWebTransaction: () => ({ flow: 'login', provider: 'google', nonce: 'n' })
}));

const { handleWebCallback, handleFormPostCallback, handleMobileCallback } =
	await import('../../src/lib/server/auth-callback');
const { SignupClosedError } = await import('$lib/server/auth-account');

const cookies = { get: vi.fn(() => 'x'), delete: vi.fn(), set: vi.fn() };
const request = new Request('https://app/api/auth/callback/google', {
	headers: { 'accept-language': 'de' }
});
const web = { providerId: 'google', code: 'c', state: 's', cookies, request, clientAddress: '1' };

describe('a sign-in the sign-up allowlist refuses', () => {
	beforeEach(() => {
		findOrCreateUserByIdentity.mockReset();
		findOrCreateUserByIdentity.mockRejectedValue(new SignupClosedError());
	});

	test('the web callback sends the browser back to the login page with signup_closed', async () => {
		await expect(handleWebCallback(web as never)).rejects.toMatchObject({
			status: 303,
			location: expect.stringMatching(/\/login\?error=signup_closed$/)
		});
	});

	test('the form-post callback does the same', async () => {
		await expect(
			handleFormPostCallback({ ...web, appleUserField: null } as never)
		).rejects.toMatchObject({
			status: 303,
			location: expect.stringMatching(/\/login\?error=signup_closed$/)
		});
	});

	test('the mobile callback hands signup_closed and the state back to the app', async () => {
		await expect(
			handleMobileCallback({ code: 'c', state: 'st 1', clientAddress: '1' } as never)
		).rejects.toMatchObject({
			status: 302,
			location: 'bissbilanz://oauth/callback?error=signup_closed&state=st%201'
		});
	});
});

describe('other failures are not turned into signup_closed', () => {
	const boom = new Error('db down');
	beforeEach(() => {
		findOrCreateUserByIdentity.mockReset();
		findOrCreateUserByIdentity.mockRejectedValue(boom);
	});

	test('web', async () => {
		await expect(handleWebCallback(web as never)).rejects.toBe(boom);
	});

	test('mobile', async () => {
		await expect(
			handleMobileCallback({ code: 'c', state: 's', clientAddress: '1' } as never)
		).rejects.toBe(boom);
	});
});
