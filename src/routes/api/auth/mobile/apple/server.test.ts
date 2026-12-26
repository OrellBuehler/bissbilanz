import { describe, it, expect, vi } from 'vitest';
import { createHash } from 'node:crypto';

const apple = vi.hoisted(() => ({ bundleId: 'com.bissbilanz.ios' as string | undefined }));
vi.mock('$lib/server/env', () => ({
	config: { apple, app: { url: 'https://food.example.com' } }
}));
// A self-hosted server verifies native tokens without the web flow's Services ID and key.
vi.mock('$lib/server/apple-secret', () => ({ appleConfig: () => null }));
vi.mock('$lib/server/rate-limit', () => ({ rateLimit: vi.fn() }));
vi.mock('$lib/server/client-ip', () => ({ getRequestIp: () => '127.0.0.1' }));
const findOrCreateUserByIdentity = vi.hoisted(() =>
	vi.fn(async () => ({ id: 'u1', locale: 'de' }))
);
vi.mock('$lib/server/auth-account', async () => {
	class SignupClosedError extends Error {}
	return { findOrCreateUserByIdentity, SignupClosedError };
});
vi.mock('$lib/server/oauth', () => ({
	createAccessToken: vi.fn(async () => ({ accessToken: 'at', refreshToken: 'rt' })),
	FIRST_PARTY_SCOPES: ['mcp:access', 'account:manage'],
	ACCESS_TOKEN_LIFETIME_MS: 3_600_000
}));
const isSecondFactorEnabled = vi.hoisted(() => vi.fn(async () => false));
vi.mock('$lib/server/local-auth/second-factor', () => ({ isSecondFactorEnabled }));
const holdForSecondFactor = vi.hoisted(() => vi.fn(() => 'ticket-1'));
vi.mock('$lib/server/local-auth/sign-in', () => ({ holdForSecondFactor }));

const verifyIdToken = vi.fn();
vi.mock('$lib/server/oidc-jwt', () => ({
	verifyIdToken: (...args: unknown[]) => verifyIdToken(...args)
}));

import { POST } from './+server';
import { SignupClosedError } from '$lib/server/auth-account';
import { boundAppleNonce } from '$lib/server/apple-nonce';
import { expectResponseContract } from '../../../../../../tests/helpers/contract';

const call = (body: unknown) =>
	POST({
		request: new Request('http://localhost/api/auth/mobile/apple', {
			method: 'POST',
			body: JSON.stringify(body)
		})
	} as unknown as Parameters<typeof POST>[0]);

describe('POST /api/auth/mobile/apple', () => {
	// Apple signs the SHA-256 the app put in the request into the token's nonce
	// claim; the app sends the raw nonce. Comparing them verbatim rejected every
	// native sign-in with 401 (reported on v1.45.1, 2026-09-20).
	it('verifies the token against the SHA-256 of the raw nonce', async () => {
		verifyIdToken.mockResolvedValueOnce({ sub: 'apple-sub', email: 'a@b.c' });
		const raw = 'raw-nonce-value';

		const res = await call({ identity_token: 'jwt', nonce: raw });

		expect(res.status).toBe(200);
		expect(verifyIdToken).toHaveBeenCalledWith('jwt', {
			issuer: 'https://appleid.apple.com',
			audience: 'com.bissbilanz.ios',
			nonce: createHash('sha256').update(raw).digest('hex')
		});
		expect(await res.json()).toMatchObject({ access_token: 'at', refresh_token: 'rt' });
	});

	// Every server accepts tokens for the same bundle id. A token the app got for one
	// server must not sign anyone in at another, so the app binds it to the address.
	describe('with server_origin', () => {
		const raw = '0f1e2d3c4b5a69788796a5b4c3d2e1f00f1e2d3c4b5a69788796a5b4c3d2e1f0';

		it('expects the nonce bound to this server', async () => {
			verifyIdToken.mockClear();
			verifyIdToken.mockResolvedValueOnce({ sub: 'apple-sub' });

			const res = await call({
				identity_token: 'jwt',
				nonce: raw,
				server_origin: 'https://food.example.com'
			});

			expect(res.status).toBe(200);
			expect(verifyIdToken).toHaveBeenCalledWith('jwt', {
				issuer: 'https://appleid.apple.com',
				audience: 'com.bissbilanz.ios',
				nonce: boundAppleNonce(raw, 'https://food.example.com')
			});
			expect(boundAppleNonce(raw, 'https://food.example.com')).not.toBe(
				createHash('sha256').update(raw).digest('hex')
			);
		});

		it('hashes the address as the app wrote it', async () => {
			verifyIdToken.mockClear();
			verifyIdToken.mockResolvedValueOnce({ sub: 'apple-sub' });

			await call({
				identity_token: 'jwt',
				nonce: raw,
				server_origin: 'https://FOOD.example.com:443'
			});

			expect(verifyIdToken).toHaveBeenCalledWith(
				'jwt',
				expect.objectContaining({ nonce: boundAppleNonce(raw, 'https://FOOD.example.com:443') })
			);
		});

		it.each([
			['another server', 'https://evil.example'],
			['another port', 'https://food.example.com:8443'],
			['plain http', 'http://food.example.com'],
			['no address at all', 'food'],
			['an address that only starts like this one', 'https://food.example.com.evil.example']
		])('refuses a sign-in made for %s before looking at the token', async (_label, origin) => {
			verifyIdToken.mockClear();
			findOrCreateUserByIdentity.mockClear();

			await expect(
				call({ identity_token: 'jwt', nonce: raw, server_origin: origin })
			).rejects.toMatchObject({ status: 401 });

			expect(verifyIdToken).not.toHaveBeenCalled();
			expect(findOrCreateUserByIdentity).not.toHaveBeenCalled();
		});

		// What a server that was handed a token and its raw nonce can try here: the
		// token carries the nonce bound to that server, so neither check accepts it.
		it('never expects the value a token bound to another server carries', async () => {
			const stolen = boundAppleNonce(raw, 'https://evil.example');

			verifyIdToken.mockClear();
			verifyIdToken.mockResolvedValueOnce({ sub: 'apple-sub' });
			await call({ identity_token: 'jwt', nonce: raw });
			verifyIdToken.mockResolvedValueOnce({ sub: 'apple-sub' });
			await call({ identity_token: 'jwt', nonce: raw, server_origin: 'https://food.example.com' });

			const expected = verifyIdToken.mock.calls.map(([, options]) => options.nonce);
			expect(expected).toHaveLength(2);
			expect(expected).not.toContain(stolen);
		});
	});

	it('needs only APPLE_BUNDLE_ID, not the web Services ID and key', async () => {
		verifyIdToken.mockResolvedValueOnce({ sub: 'apple-sub' });
		const res = await call({ identity_token: 'jwt', nonce: 'n' });
		expect(res.status).toBe(200);
	});

	it('is not found without APPLE_BUNDLE_ID', async () => {
		apple.bundleId = undefined;
		try {
			await expect(call({ identity_token: 'jwt', nonce: 'n' })).rejects.toMatchObject({
				status: 404
			});
		} finally {
			apple.bundleId = 'com.bissbilanz.ios';
		}
	});

	it('answers 403 signup_closed when the allowlist refuses a new account', async () => {
		verifyIdToken.mockResolvedValueOnce({ sub: 'apple-sub', email: 'x@y.z' });
		findOrCreateUserByIdentity.mockRejectedValueOnce(new SignupClosedError());
		const res = await call({ identity_token: 'jwt', nonce: 'n' });
		expect(res.status).toBe(403);
		expect(await res.json()).toMatchObject({ code: 'signup_closed' });
	});

	it('lets other failures through', async () => {
		verifyIdToken.mockResolvedValueOnce({ sub: 'apple-sub' });
		const boom = new Error('db down');
		findOrCreateUserByIdentity.mockRejectedValueOnce(boom);
		await expect(call({ identity_token: 'jwt', nonce: 'n' })).rejects.toBe(boom);
	});

	describe('for an account with two-factor sign-in', () => {
		const challenge = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';

		it('sends the app on to the page that asks for the code instead of minting tokens', async () => {
			isSecondFactorEnabled.mockResolvedValueOnce(true);
			verifyIdToken.mockResolvedValueOnce({ sub: 'apple-sub' });

			const res = await call({
				identity_token: 'jwt',
				nonce: 'n',
				state: 's1',
				code_challenge: challenge
			});

			expect(res.status).toBe(409);
			await expectResponseContract('POST', '/api/auth/mobile/apple', res);
			expect(await res.json()).toEqual({
				error: 'This account asks for a second factor',
				code: 'two_factor_required',
				continue_path: '/login/verify?ticket=ticket-1'
			});
			expect(holdForSecondFactor).toHaveBeenCalledWith({
				userId: 'u1',
				locale: 'de',
				destination: { kind: 'app', state: 's1', codeChallenge: challenge }
			});
		});

		it('refuses a build that cannot go on', async () => {
			isSecondFactorEnabled.mockResolvedValueOnce(true);
			verifyIdToken.mockResolvedValueOnce({ sub: 'apple-sub' });

			const res = await call({ identity_token: 'jwt', nonce: 'n' });

			expect(res.status).toBe(409);
			const body = await res.json();
			expect(body.code).toBe('two_factor_required');
			expect(body).not.toHaveProperty('continue_path');
			expect(body).not.toHaveProperty('access_token');
		});
	});
});
